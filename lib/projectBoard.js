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
import { fetchSheetTabRows } from "./sheetsClient.js";
import { fieldGetter } from "./fieldGetter.js";
import { classifyWithOverdue, emptyStatusCounts } from "./statusUtils.js";
import { parseSheetDate, toISODate, todayIST } from "./dateUtils.js";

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

/**
 * Combines the sheet-derived project list with saved metadata (owner,
 * target date) keyed by the same normalized project name — see
 * lib/projectMetaStore.js. A project with metadata but no sheet rows yet
 * (pre-registered before any team has logged anything) still shows up, with
 * an empty departments list; a project with sheet rows but no metadata yet
 * shows up with blank owner/target.
 */
export function mergeProjectBoard(sheetProjects, metaMap) {
  const byKey = new Map(sheetProjects.map((p) => [p.key, p]));
  for (const [key, meta] of Object.entries(metaMap)) {
    if (!byKey.has(key)) byKey.set(key, { key, name: meta.name || key, departments: [] });
  }

  return Array.from(byKey.values())
    .map((p) => {
      const meta = metaMap[p.key] || {};
      return {
        key: p.key,
        name: meta.name || p.name,
        owner: meta.owner || "",
        target: meta.target || "",
        createdAt: meta.createdAt || null,
        departments: p.departments,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
