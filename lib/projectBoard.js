// Reads a dedicated "Projects" tab from each team's own spreadsheet (same
// row shape as their daily tracker — Task/Assigned to/Deadline/Status/Notes
// — plus one more required column, "Project") and rolls it up into a
// cross-department view: which departments have logged work against a given
// project, and where each of them currently stands.
//
// Deliberately separate from the daily tracker's own tab/rows — a project
// is occasional cross-team work, not part of the day-to-day queue, so it
// gets a tab of its own instead of a flag column mixed into the regular
// list. A team that hasn't created a "Projects" tab yet just contributes no
// rows; nothing breaks, the project simply shows as not-yet-started for
// that department.

import { SHEETS } from "../config/sheets.js";
import { fetchSheetTabRows, syncProjectPillsToTab } from "./sheetsClient.js";
import { fieldGetter } from "./fieldGetter.js";
import { classifyWithOverdue, emptyStatusCounts } from "./statusUtils.js";
import { parseSheetDate, toISODate, todayIST } from "./dateUtils.js";
import { loadAllProjectMeta, saveProjectMeta, deleteProjectMeta } from "./projectMetaStore.js";

export const PROJECTS_TAB_NAME = "Projects";

// b2b and ecomm read their daily tracker through a custom fetcher (see
// lib/b2bPlanner.js / lib/ecommPlanner.js) instead of a plain `sheetId` in
// config/sheets.js, so there's no sheetId to reuse for their Projects tab.
// Their Projects tab lives in the same spreadsheet regardless of how the
// daily tab is parsed, so this just copies the literal sheet IDs out of
// those two files' own export URLs — keep in sync if either team's sheet is
// ever swapped for a different one.
const FALLBACK_SHEET_IDS = {
  b2b: "1fSUA6m6z36YAyKlGk1zhAP7SeJ7arPa9n2d0xR3CQxE",
  ecomm: "1W2S-smCzfRFUk6MqbHxhEQ4I_xvAUYJr04NtfAmwURs",
};

function resolveSheetId(cfg) {
  return cfg.sheetId || FALLBACK_SHEET_IDS[cfg.key] || null;
}

async function fetchTeamProjectRows(cfg) {
  const sheetId = resolveSheetId(cfg);
  if (!sheetId) return [];
  try {
    const rows = await fetchSheetTabRows(sheetId, PROJECTS_TAB_NAME);
    return rows || [];
  } catch (err) {
    console.error(`[projects] ${cfg.name}: ${err.message}`);
    return [];
  }
}

export function normalizeProjectKey(name) {
  return name.trim().toLowerCase();
}

/**
 * @param {Array<{key: string, name: string, rows: object[]}>} teamRows
 * @returns {Array<{ key: string, name: string, departments: object[] }>}
 */
export function buildProjectBoard(teamRows) {
  const today = todayIST();
  const projects = new Map(); // normalized key -> { name, departments: Map(teamKey -> dept) }

  for (const { key: teamKey, name: teamName, rows } of teamRows) {
    for (const row of rows) {
      const get = fieldGetter(row);
      const projectName = get("project", "project name", "client project").toString().trim();
      const task = get("task", "tasks", "column 1").toString().trim();
      if (!projectName || !task) continue; // blank rows, or rows not tagged to any project

      const pKey = normalizeProjectKey(projectName);
      if (!projects.has(pKey)) projects.set(pKey, { name: projectName, departments: new Map() });
      const project = projects.get(pKey);

      if (!project.departments.has(teamKey)) {
        project.departments.set(teamKey, {
          team: teamKey,
          teamName,
          statusCounts: emptyStatusCounts(),
          stuck: false,
          taskCount: 0,
          notes: [],
          lastUpdated: null,
        });
      }
      const dept = project.departments.get(teamKey);

      const deadline = parseSheetDate(get("deadline"));
      const dateReceived =
        parseSheetDate(get("date received", "date recieved")) ||
        parseSheetDate(get("date", "timeline", "timeline /date", "timeline/date"));
      const status = classifyWithOverdue(get("status"), deadline, today);
      const assignedTo = get("assigned to", "aligned to (mkt)", "poc", "concerned", "owner").toString().trim();
      const notes = get("notes", "remarks", "remarks ").toString().trim();

      dept.statusCounts[status] = (dept.statusCounts[status] || 0) + 1;
      dept.taskCount += 1;
      if (status === "overdue") dept.stuck = true;
      if (notes) dept.notes.push({ task, assignedTo: assignedTo || null, status, notes });

      const rowDate = deadline || dateReceived;
      if (rowDate) {
        const iso = toISODate(rowDate);
        if (!dept.lastUpdated || iso > dept.lastUpdated) dept.lastUpdated = iso;
      }
    }
  }

  return Array.from(projects.entries()).map(([key, p]) => ({
    key,
    name: p.name,
    departments: Array.from(p.departments.values()),
  }));
}

const CACHE_MS = 60_000; // same cadence as the main dashboard cache
let cache = { at: 0, projects: null };

/** Fetches every team's Projects tab (in parallel) and rolls it up — cached
 * for the same reason the main dashboard data is: a page full of visitors
 * shouldn't mean a fresh Sheets API round-trip per team per request. */
export async function getProjectBoardFromSheets() {
  const now = Date.now();
  if (cache.projects && now - cache.at < CACHE_MS) return cache.projects;

  const teamRows = await Promise.all(
    SHEETS.map(async (cfg) => ({ key: cfg.key, name: cfg.name, rows: await fetchTeamProjectRows(cfg) }))
  );
  const projects = buildProjectBoard(teamRows);
  cache = { at: now, projects };
  return projects;
}

/** Clears the cache so the next read re-fetches from the sheets — called
 * after the same manual Refresh the rest of the dashboard uses. */
export function invalidateProjectBoardCache() {
  cache = { at: 0, projects: null };
}

export function listTeams() {
  return SHEETS.map((cfg) => ({ key: cfg.key, name: cfg.name }));
}

/** Keeps only real team keys, de-duplicated — the teams a project was
 * assigned to come straight from a request body. */
export function normalizeTeams(teams) {
  const valid = new Set(SHEETS.map((cfg) => cfg.key));
  return Array.from(new Set((Array.isArray(teams) ? teams : []).filter((t) => valid.has(t))));
}

/**
 * Combines the sheet-derived project list with saved metadata (owner,
 * target date, assigned teams) keyed by the same normalized project name —
 * see lib/projectMetaStore.js. A project with metadata but no sheet rows yet
 * (created on the dashboard before any team has logged anything) still shows
 * up; each team it was assigned to appears as a department with no tasks
 * until it logs some. A project with sheet rows but no metadata yet shows up
 * with blank owner/target.
 */
export function mergeProjectBoard(sheetProjects, metaMap) {
  const byKey = new Map(sheetProjects.map((p) => [p.key, p]));
  for (const [key, meta] of Object.entries(metaMap)) {
    if (!byKey.has(key)) byKey.set(key, { key, name: meta.name || key, departments: [] });
  }

  return Array.from(byKey.values())
    .map((p) => {
      const meta = metaMap[p.key] || {};
      const teams = meta.teams || [];
      const departments = p.departments.slice();
      for (const cfg of SHEETS) {
        if (teams.includes(cfg.key) && !departments.some((d) => d.team === cfg.key)) {
          departments.push({
            team: cfg.key,
            teamName: cfg.name,
            statusCounts: emptyStatusCounts(),
            stuck: false,
            taskCount: 0,
            notes: [],
            lastUpdated: null,
          });
        }
      }
      return {
        key: p.key,
        name: meta.name || p.name,
        owner: meta.owner || "",
        target: meta.target || "",
        teams,
        createdAt: meta.createdAt || null,
        departments,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Pushes the current project names into the Project column dropdown of each
 * given team's Projects tab. A team's list is every project assigned to it
 * plus any name already used in its existing rows, so cells that are already
 * filled in never turn invalid. Per-team failures (no Editor access, no
 * credentials, ...) are reported, not thrown — saving a project on the
 * dashboard shouldn't fail because one team's sheet isn't writable yet.
 *
 * @returns {Promise<Array<{team: string, teamName: string, status: string, detail: string}>>}
 */
export async function syncProjectPills(metaMap, teamKeys) {
  const targets = SHEETS.filter((cfg) => teamKeys.includes(cfg.key));
  return Promise.all(
    targets.map(async (cfg) => {
      const result = { team: cfg.key, teamName: cfg.name };
      try {
        const sheetId = resolveSheetId(cfg);
        if (!sheetId) return { ...result, status: "skipped", detail: "no spreadsheet configured" };

        const assigned = Object.values(metaMap)
          .filter((m) => (m.teams || []).includes(cfg.key))
          .map((m) => m.name);
        const rows = await fetchTeamProjectRows(cfg);
        const used = rows
          .map((row) => fieldGetter(row)("project", "project name", "client project").toString().trim())
          .filter(Boolean);

        const names = [];
        const seen = new Set();
        for (const name of [...assigned, ...used]) {
          const k = normalizeProjectKey(name);
          if (!seen.has(k)) {
            seen.add(k);
            names.push(name);
          }
        }
        names.sort((a, b) => a.localeCompare(b));

        const synced = await syncProjectPillsToTab(sheetId, PROJECTS_TAB_NAME, names, {
          createIfMissing: assigned.length > 0,
        });
        return { ...result, ...synced };
      } catch (err) {
        console.error(`[projects] pill sync failed for ${cfg.name}: ${err.message}`);
        return { ...result, status: "error", detail: err.message };
      }
    })
  );
}

async function boardPayload(meta) {
  const sheetProjects = await getProjectBoardFromSheets();
  return { projects: mergeProjectBoard(sheetProjects, meta), teams: listTeams() };
}

export async function loadProjectBoard() {
  const meta = await loadAllProjectMeta();
  return boardPayload(meta);
}

/** Creates/updates a project on the dashboard and pushes its name into the
 * Project dropdown of every team it's assigned to — plus any team it used to
 * be assigned to, so un-ticking a team takes the pill back out. */
export async function saveProject({ name, owner, target, teams }) {
  const key = normalizeProjectKey(name);
  const before = await loadAllProjectMeta();
  const nextTeams = normalizeTeams(teams);
  const affected = Array.from(new Set([...((before[key] && before[key].teams) || []), ...nextTeams]));
  const meta = await saveProjectMeta(key, { name, owner, target, teams: nextTeams });
  const pillSync = await syncProjectPills(meta, affected);
  invalidateProjectBoardCache();
  return { ...(await boardPayload(meta)), pillSync };
}

/** Removes a project's dashboard entry and its pill from the teams it was
 * assigned to (unless a team's existing rows still use that name — those
 * cells stay valid). Sheet rows themselves are never touched. */
export async function removeProject(key) {
  const before = await loadAllProjectMeta();
  const affected = (before[key] && before[key].teams) || [];
  const meta = await deleteProjectMeta(key);
  const pillSync = await syncProjectPills(meta, affected);
  invalidateProjectBoardCache();
  return { ...(await boardPayload(meta)), pillSync };
}
