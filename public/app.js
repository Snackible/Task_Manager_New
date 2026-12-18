// no_status leads the list — a row with no status text at all hasn't even
// been categorized yet, which reads as a more basic gap than "pending" (see
// statusUtils.js: blank used to silently become "pending," which hid that
// gap entirely).
const STATUS_ORDER = ["completed", "standing", "in_progress", "awaiting_approval", "pending", "overdue", "no_status"];
// 24x24 stroke glyphs for each status card's icon chip.
const STATUS_ICON = {
  completed: '<path d="M20 6 9 17l-5-5"/>',
  // A loop/cycle glyph — "Standing" covers Recurring/Revisions, statuses a
  // team sets once and never updates because the work just keeps repeating.
  standing: '<path d="M17 2.1 21 6l-4 3.9"/><path d="M3 11V9a6 6 0 0 1 6-6h12"/><path d="M7 21.9 3 18l4-3.9"/><path d="M21 13v2a6 6 0 0 1-6 6H3"/>',
  in_progress: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  awaiting_approval: '<path d="M7 3h10v4l-5 5 5 5v4H7v-4l5-5-5-5z"/>',
  pending: '<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>',
  overdue: '<path d="M12 3 2.5 20h19L12 3z"/><path d="M12 10v4M12 17.4v.1"/>',
  no_status: '<circle cx="12" cy="12" r="9" stroke-dasharray="3 3"/><path d="M9 12h6"/>',
};
const STATUS_COLOR = {
  no_status: "var(--status-no-status)",
  overdue: "var(--status-overdue)",
  pending: "var(--status-pending)",
  awaiting_approval: "var(--status-awaiting-approval)",
  in_progress: "var(--status-in-progress)",
  standing: "var(--status-standing)",
  completed: "var(--status-completed)",
};
// Resolved (non-variable) colors, needed for SVG fill attrs in some browsers.
const STATUS_COLOR_RESOLVED = {};
// Gradient defs live in the hidden <svg> at the top of index.html — their
// stops reference the CSS vars directly, so they repaint on theme change
// with no JS involvement.
const STATUS_GRADIENT_ID = {
  no_status: "gradNoStatus",
  overdue: "gradOverdue",
  pending: "gradPending",
  awaiting_approval: "gradAwaitingApproval",
  in_progress: "gradInProgress",
  standing: "gradStanding",
  completed: "gradCompleted",
};

// Which marketplace/portal an Ecomm task is about (see lib/ecommPlanner.js —
// no other team's sheet has this field). Matched to each platform's own
// brand colour where there's an obvious one (Zepto purple, Instamart
// orange, Flipkart/FK Mins blue, ...) so the badge reads as "that platform"
// on sight rather than an arbitrary category colour. Slugged (lowercased,
// non-alphanumeric stripped) so "Bigbasket " with its stray trailing space
// still matches "bigbasket".
const PORTAL_SLUG_CLASS = {
  zepto: "portal-zepto",
  blinkit: "portal-blinkit",
  instamart: "portal-instamart",
  amazon: "portal-amazon",
  bigbasket: "portal-bigbasket",
  firstclub: "portal-firstclub",
  fkmins: "portal-fkmins",
  website: "portal-website",
  others: "portal-others",
  all: "portal-all",
};
function portalSlug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}
// A portal name this map hasn't seen yet (Ecomm adds one, or another team
// starts using the same field) still gets a badge — just the neutral
// fallback class instead of a bespoke brand colour — rather than silently
// rendering unstyled text.
// Clicking a marketplace badge filters the task list to that portal (click
// again to clear), same idea as the status badges.
function portalBadgeHTML(portal) {
  if (!portal) return "";
  const cls = PORTAL_SLUG_CLASS[portalSlug(portal)] || "portal-other";
  const active = taskPortalFilter === portal;
  const title = active ? "Clear this filter" : `Show only ${portal} tasks`;
  return `<button type="button" class="portal-badge ${cls}${active ? " active" : ""}" data-portal="${escapeHTML(portal)}" title="${escapeHTML(title)}">${escapeHTML(portal)}</button>`;
}

function resolveColors() {
  const style = getComputedStyle(document.documentElement);
  for (const status of STATUS_ORDER) {
    STATUS_COLOR_RESOLVED[status] = style.getPropertyValue(`--status-${status.replace("_", "-")}`).trim();
  }
}

let currentData = null;
let currentScope = "total"; // "total" or a sheet key (data.perSheet key)
let currentGranularity = "weekly"; // "weekly" or "daily" — which series feeds the chart/tiles
let currentReportMode = "summary"; // "summary" (retrospective) or "plan" (WIP + Not Started)
let currentReportDateLabel = null; // e.g. "Week of Aug 11–17, 2026" — the data the current report covers, not when it was generated

// Generated reports persist server-side (see lib/reportStore.js) across page
// reloads, the manual Refresh button, and different devices/browsers — a
// report should only disappear when the user explicitly clicks Regenerate,
// switches team/mode, or picks a different week. Keyed by exactly what the
// report was generated for, so switching back to a scope/mode/week combo
// someone already generated restores it instead of showing empty.
function reportExtraParam() {
  if (currentReportMode === "plan") return "";
  if (currentReportMode === "eod") return document.getElementById("reportDaySelect").value || "";
  return document.getElementById("reportWeekSelect").value || "";
}
async function loadReportFromStorage(scope, mode, extra) {
  try {
    let url = `/api/report?scope=${encodeURIComponent(scope)}&type=${encodeURIComponent(mode)}`;
    if (extra) url += mode === "eod" ? `&day=${encodeURIComponent(extra)}` : `&week=${encodeURIComponent(extra)}`;
    const res = await fetch(url, { method: "GET" });
    if (!res.ok) return null;
    const json = await res.json();
    return json.report ? json : null;
  } catch {
    return null; // offline / network hiccup — just show the empty state
  }
}

/** Paints a generated report (freshly fetched or restored from storage)
 * into the panel — the shared final step for both paths so they can't
 * silently drift apart. */
function renderReportPanel(reportText, dateLabel) {
  const body = document.getElementById("reportBody");
  body.innerHTML = renderMarkdownLite(reportText);
  currentReportDateLabel = dateLabel || null;
  document.getElementById("reportTitle").textContent = currentReportDateLabel
    ? `AI Report — ${currentReportDateLabel}`
    : "AI Report";
  replayFadeIn(body);
  document.getElementById("reportLabel").textContent = REPORT_MODE_META[currentReportMode].regenerateLabel;
  document.getElementById("reportCopyBtn").hidden = false;
  document.getElementById("reportPdfBtn").hidden = false;
}

async function loadData() {
  const res = await fetch("/api/tasks");
  if (res.status === 401) {
    window.location.replace("/login.html?next=" + encodeURIComponent(window.location.pathname));
    throw new Error("Not authenticated");
  }
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

function render(data) {
  currentData = data;
  resolveColors();

  if (!(currentScope === "total" || currentScope in data.perSheet)) {
    currentScope = "total"; // scope disappeared (config changed) -> fall back
  }

  renderTabs(data);
  // Week/day pickers must be populated BEFORE renderScopedView(), which
  // restores the saved report keyed by the picker's current value — on first
  // load they were still empty, so the restore looked up "no week" and the
  // saved report only appeared after clicking around.
  populateWeekSelect(data);
  populateDaySelect(data);
  renderScopedView(data);
  renderFooter(data);
  loadTaskList(currentScope);

  showUpdatedAt(data.generatedAt);
}

/** Silent refresh for the 30s auto-poll: updates counts/chart/task list but
 * deliberately does NOT touch the report panel — a background refresh
 * shouldn't wipe out a report the user already generated and is reading. */
function silentRefresh(data) {
  currentData = data;
  resolveColors();
  renderTabs(data);
  renderScopedContent(data);
  renderFooter(data);
  populateWeekSelect(data);
  populateDaySelect(data);
  loadTaskList(currentScope);

  showUpdatedAt(data.generatedAt);
}

function showUpdatedAt(iso) {
  const dt = new Date(iso);
  const el = document.getElementById("updatedAt");
  el.textContent = `Updated ${dt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  el.title = dt.toLocaleString();
}

function isoWeekStartClient(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (day === 0 ? -6 : 1 - day));
  return d;
}

// Same pattern as the server's todayIST() (lib/dateUtils.js) — reading the
// calendar date in Asia/Kolkata explicitly, not off the viewer's own device
// clock. Previously used the browser's local timezone (via `new
// Date().getFullYear()` etc.), which happened to agree with IST for anyone
// actually sitting in India but silently didn't for a traveling team member
// or a misconfigured device clock — "This week"/"Today" rolling over at
// THEIR midnight instead of IST's. Every "today"-based client UI (the week
// and day pickers, the Today/This week Period filter, the relative task-date
// labels) reads this, so it's all the same IST "today" the dashboard's own
// data and the server's overdue logic already use, every time.
const IST_PARTS_FORMAT_CLIENT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function localToday() {
  const parts = IST_PARTS_FORMAT_CLIENT.formatToParts(new Date());
  const get = (type) => +parts.find((p) => p.type === type).value;
  return new Date(Date.UTC(get("year"), get("month") - 1, get("day")));
}

function populateWeekSelect(data) {
  const select = document.getElementById("reportWeekSelect");
  const thisWeekStart = isoWeekStartClient(localToday()).toISOString().slice(0, 10);
  const weeksMap = new Map();
  for (const w of data.weekly || []) weeksMap.set(w.periodStart, w.label);
  if (!weeksMap.has(thisWeekStart)) weeksMap.set(thisWeekStart, "no data yet");

  const entries = Array.from(weeksMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  const prevValue = select.value;
  select.innerHTML = entries
    .map(([periodStart, label]) => {
      const text = periodStart === thisWeekStart ? `This week (${label})` : label;
      return `<option value="${periodStart}">${text}</option>`;
    })
    .join("");
  select.value = entries.some(([p]) => p === prevValue) ? prevValue : thisWeekStart;
}

/** Same idea as populateWeekSelect, for the EOD report's day picker — lets
 * you generate the recap for yesterday (or any past day with data) instead
 * of always whatever day the server auto-detects as "most recent". Days
 * after today are excluded — a future Deadline can still create a daily
 * bucket for that day (see lib/aiReport.js's latestDailyPeriod), and
 * picking one wouldn't mean anything for an end-of-day recap. */
function populateDaySelect(data) {
  const select = document.getElementById("reportDaySelect");
  const todayISO = localToday().toISOString().slice(0, 10);
  const yesterday = new Date(localToday());
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const yesterdayISO = yesterday.toISOString().slice(0, 10);

  const daysMap = new Map();
  for (const d of data.daily || []) {
    if (d.periodStart <= todayISO) daysMap.set(d.periodStart, d.label);
  }
  if (!daysMap.has(todayISO)) daysMap.set(todayISO, "no data yet");

  const entries = Array.from(daysMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  const prevValue = select.value;
  select.innerHTML = entries
    .map(([periodStart, label]) => {
      const text =
        periodStart === todayISO ? `Today (${label})` : periodStart === yesterdayISO ? `Yesterday (${label})` : label;
      return `<option value="${periodStart}">${text}</option>`;
    })
    .join("");
  select.value = entries.some(([p]) => p === prevValue) ? prevValue : todayISO;
}

function fmt(n) {
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
}

const MONTH_NAMES_SHORT = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// "2026-08-20" -> "20 August" — leading with the year read backwards to
// scan; day-then-month-in-words is how these get read out loud.
/** Task-list date: "Today" / "Yesterday" / "Tomorrow" when it's that close,
 * otherwise the short date — the full weekday + date sits in the tooltip. */
function formatTaskDate(isoStr) {
  const d = new Date(`${isoStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return escapeHTML(isoStr);
  const diff = Math.round((d.getTime() - localToday().getTime()) / 86400000);
  const rel = diff === 0 ? "Today" : diff === -1 ? "Yesterday" : diff === 1 ? "Tomorrow" : null;
  const full = d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return `<span class="task-date${rel ? " is-near" : ""}" title="${full}">${rel || formatDisplayDate(isoStr)}</span>`;
}

function formatDisplayDate(isoStr) {
  if (!isoStr) return "";
  const parts = isoStr.split("-");
  if (parts.length !== 3) return isoStr;
  const [, month, day] = parts;
  const monthName = MONTH_NAMES_SHORT[Number(month) - 1];
  if (!monthName) return isoStr;
  return `${Number(day)} ${monthName}`;
}

function badgeHTML(source) {
  if (source === "live") return '<span class="badge live">Live</span>';
  if (source === "demo") return '<span class="badge demo">Demo data</span>';
  return '<span class="badge empty">No data</span>';
}

let currentDateRange = "week"; // "all" | "today" | "week" | "month" | "7d" | "30d" — shared filter across stat tiles, chart, and the task table

/** UTC {start, end} Date bounds for a date-range filter value, or null for "all". */
function dateRangeBounds(range) {
  if (range === "all" || !range) return null;
  const today = localToday();
  if (range === "today") {
    return { start: today, end: today };
  }
  if (range === "week") {
    const start = isoWeekStartClient(today);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    return { start, end };
  }
  if (range === "lastweek") {
    const thisWeekStart = isoWeekStartClient(today);
    const start = new Date(thisWeekStart);
    start.setUTCDate(start.getUTCDate() - 7);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    return { start, end };
  }
  if (range === "custom") {
    const startVal = document.getElementById("customRangeStart").value;
    const endVal = document.getElementById("customRangeEnd").value;
    if (!startVal || !endVal) return null; // incomplete — behave like "All time" until both are picked
    const start = new Date(`${startVal}T00:00:00Z`);
    const end = new Date(`${endVal}T00:00:00Z`);
    // A start picked after the end would otherwise silently return an
    // inverted (always-empty) range — swap rather than leave the user
    // staring at zero results with no indication why.
    return start.getTime() <= end.getTime() ? { start, end } : { start: end, end: start };
  }
  if (range === "month") {
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
    return { start, end };
  }
  if (range === "7d") {
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - 6);
    return { start, end: today };
  }
  if (range === "30d") {
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - 29);
    return { start, end: today };
  }
  return null;
}

function isWithinRange(isoDateStr, range) {
  if (!range) return true;
  if (!isoDateStr) return false;
  const d = new Date(`${isoDateStr}T00:00:00Z`);
  return d.getTime() >= range.start.getTime() && d.getTime() <= range.end.getTime();
}

/** Whether a chart PERIOD (not a single-day task date) overlaps a date
 * range — a weekly period's periodStart is always its Monday, spanning 7
 * days from there, so checking that single point against a narrow range
 * (e.g. "Today") almost never matches even when today genuinely falls
 * inside that week. This checks for any overlap between the period's own
 * span and the range, instead of treating periodStart as a point in time. */
function periodOverlapsRange(periodStart, range, granularity) {
  if (!range) return true;
  if (!periodStart) return false;
  const start = new Date(`${periodStart}T00:00:00Z`);
  const periodDays = granularity === "daily" ? 1 : 7;
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + periodDays - 1);
  return start.getTime() <= range.end.getTime() && end.getTime() >= range.start.getTime();
}

/** Sum a weekly/daily series' per-period status counts into one totals object. */
function sumSeriesTotals(series) {
  const totals = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0]));
  for (const period of series) {
    for (const status of STATUS_ORDER) totals[status] += period[status] || 0;
  }
  return totals;
}

/** Resolve the currently selected scope + granularity + date range into a
 * {label, totals, series, taskCount, source} view. When a date range is
 * active, totals are recomputed from the (now range-filtered) series
 * instead of the lifetime totals — those totals are literally "how many
 * dated tasks fall in this range, by current status," which is what a
 * date-range filter should mean. */
function scopedView(data) {
  // "Today" needs day-level precision no matter which chart granularity the
  // user has chosen — a weekly bucket spans 7 days, so even with overlap
  // detection (see periodOverlapsRange) it would report the whole week's
  // totals for a single-day filter, which isn't what "Today" means.
  const effectiveGranularity = currentDateRange === "today" ? "daily" : currentGranularity;
  const seriesKey = effectiveGranularity === "daily" ? "daily" : "weekly";
  const perSheetSeriesKey = effectiveGranularity === "daily" ? "perSheetDaily" : "perSheetWeekly";

  let label, totals, series, taskCount, source;
  if (currentScope === "total") {
    label = "Total";
    totals = data.totals;
    series = data[seriesKey] || [];
    taskCount = data.taskCount;
    source = null;
  } else {
    const sheet = data.perSheet[currentScope];
    label = sheet.name;
    totals = Object.fromEntries(STATUS_ORDER.map((s) => [s, sheet[s] || 0]));
    series = (data[perSheetSeriesKey] && data[perSheetSeriesKey][currentScope]) || [];
    taskCount = sheet.total;
    source = data.sources[currentScope];
  }

  const range = dateRangeBounds(currentDateRange);
  if (range) {
    series = series.filter((p) => periodOverlapsRange(p.periodStart, range, effectiveGranularity));
    totals = sumSeriesTotals(series);
    taskCount = STATUS_ORDER.reduce((sum, s) => sum + (totals[s] || 0), 0);
  }

  return { label, totals, series, taskCount, source };
}

/** Per-department status totals for the active Period filter, computed the
 * same way scopedView() does so a tile's number always equals the sum of
 * its hover breakdown. */
function teamTotalsForView(data) {
  const effectiveGranularity = currentDateRange === "today" ? "daily" : currentGranularity;
  const seriesKey = effectiveGranularity === "daily" ? "perSheetDaily" : "perSheetWeekly";
  const range = dateRangeBounds(currentDateRange);
  return Object.entries(data.perSheet).map(([key, sheet]) => {
    let totals;
    if (range) {
      const series = ((data[seriesKey] || {})[key] || []).filter((p) =>
        periodOverlapsRange(p.periodStart, range, effectiveGranularity)
      );
      totals = sumSeriesTotals(series);
    } else {
      totals = Object.fromEntries(STATUS_ORDER.map((s) => [s, sheet[s] || 0]));
    }
    return { key, name: sheet.name, totals, total: STATUS_ORDER.reduce((sum, s) => sum + totals[s], 0) };
  });
}

/** Warning strip listing departments with zero tasks logged in the current
 * week (Period = This week) or today (Period = Today). Other periods are
 * too broad for "hasn't filled anything in" to mean much. Teams that aren't
 * on live data are skipped — a failed fetch isn't the team's fault. */
function renderMissingNotice(data) {
  const el = document.getElementById("periodNotice");
  if (currentDateRange !== "week" && currentDateRange !== "today") {
    el.hidden = true;
    return;
  }
  const missing = teamTotalsForView(data).filter(
    (t) => t.total === 0 && data.sources[t.key] === "live" && (currentScope === "total" || currentScope === t.key)
  );
  if (!missing.length) {
    el.hidden = true;
    return;
  }
  const when = currentDateRange === "today" ? "today" : "this week";
  el.innerHTML = `
    <span class="notice-icon" aria-hidden="true">&#9888;</span>
    <span class="notice-text"><strong>No tasks logged ${when}</strong></span>
    <span class="notice-chips">${missing.map((t) => `<span class="notice-chip">${t.name}</span>`).join("")}</span>
  `;
  el.hidden = false;
}

// Last number shown per slot, so a count that changes (new tab, new period,
// refresh) rolls from the old value to the new one instead of snapping.
const lastShownCount = {};
function rollNumber(el, key, to, format = (n) => String(n)) {
  const from = lastShownCount[key] ?? 0;
  lastShownCount[key] = to;
  if (from === to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    el.textContent = format(to);
    return;
  }
  const start = performance.now();
  const duration = 750;
  const tick = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = format(Math.round(from + (to - from) * eased));
    if (t < 1 && el.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Below this, one square IS one real task — exact, no fabricated precision
// for a team with a handful of items (the old version always drew 100
// squares regardless of total, so a 14-task week rendered as if it were a
// ~0.14-task-per-square percentage bar wearing a waffle costume). Above the
// cap, 100 squares is the only way to stay legible for a large total, so
// cells go proportional there instead — and say so, rather than looking
// exact when it isn't.
const WAFFLE_EXACT_CAP = 100;

/** Completion waffle: one square per task up to WAFFLE_EXACT_CAP tasks,
 * filled in status order (completed first) in the same colours as the cards
 * beside it; a proportional 100-square grid above the cap. */
function renderHero(view) {
  const el = document.getElementById("heroCard");
  const total = STATUS_ORDER.reduce((sum, s) => sum + (view.totals[s] || 0), 0);
  const done = view.totals.completed || 0;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const isExact = total > 0 && total <= WAFFLE_EXACT_CAP;
  const cellCount = isExact ? total : 100;
  // Columns stay fixed at <=10 so cells wrap into rows the way CSS grid
  // actually wraps (implicit rows under a fixed column count, not items
  // overflowing one explicit row) — a 14-cell exact grid is 10+4, not one
  // 14-wide row spilling out of the card.
  const cols = Math.min(cellCount || 10, 10);

  const cells = [];
  if (isExact) {
    // One cell per real task — nothing to round, nothing to approximate.
    for (const s of STATUS_ORDER) {
      const n = view.totals[s] || 0;
      for (let i = 0; i < n; i++) cells.push(s);
    }
  } else if (total) {
    // Largest-remainder rounding so the 100 squares always add up exactly.
    const raw = STATUS_ORDER.map((s) => ({ s, exact: ((view.totals[s] || 0) / total) * 100 }));
    raw.forEach((r) => (r.n = Math.floor(r.exact)));
    let left = 100 - raw.reduce((sum, r) => sum + r.n, 0);
    [...raw].sort((a, b) => b.exact - b.n - (a.exact - a.n)).forEach((r) => {
      if (left > 0 && r.exact > 0) { r.n++; left--; }
    });
    raw.forEach((r) => { for (let i = 0; i < r.n; i++) cells.push(r.s); });
  }
  const perSquare = total / cellCount || 0;
  const squares = Array.from({ length: cellCount }, (_, i) => {
    const s = cells[i];
    const label = !s ? "No tasks" : isExact ? `1 task — ${currentData.statusLabels[s]}` : `~${perSquare.toFixed(1)} tasks — ${currentData.statusLabels[s]}`;
    return `<i class="waffle-cell${s ? "" : " is-empty"}" style="--i:${i}${s ? `;background:${STATUS_COLOR[s]}` : ""}" title="${escapeHTML(label)}"></i>`;
  }).join("");
  const scaleNote = total && !isExact ? ` (1 square ≈ ${perSquare.toFixed(1)} tasks)` : "";

  const rangeSelect = document.getElementById("dateRangeSelect");
  const rangeText = rangeSelect && rangeSelect.selectedOptions[0] ? rangeSelect.selectedOptions[0].textContent : "";
  el.innerHTML = `
    <div class="hero-top">
      <span class="hero-pct"><span class="hero-pct-num">${total ? pct : "—"}</span>${total ? "<small>%</small>" : ""}</span>
      <span class="hero-pct-label">complete</span>
    </div>
    <div class="waffle" style="--waffle-cols:${cols}" role="img" aria-label="${pct}% of ${total} tasks complete${scaleNote}">${squares}</div>
    <div class="hero-meta">
      <span class="hero-kicker">${escapeHTML(view.label)} · ${escapeHTML(rangeText)}</span>
      <span class="hero-count"><b>${fmt(done)}</b> of ${fmt(total)} tasks done</span>
    </div>`;
  if (total) rollNumber(el.querySelector(".hero-pct-num"), "hero-pct", pct);
}

function showTileTooltip(evt, status) {
  const tip = document.getElementById("tileTooltip");
  const teams = teamTotalsForView(currentData).sort((a, b) => b.totals[status] - a.totals[status]);
  const sum = teams.reduce((s, t) => s + t.totals[status], 0);
  tip.innerHTML = `
    <div class="tt-title">${currentData.statusLabels[status]} by department</div>
    ${teams
      .map(
        (t) => `
      <div class="tt-row${t.totals[status] === 0 ? " is-zero" : ""}">
        <span class="k">${t.name}</span>
        <span class="v">${t.totals[status]}</span>
      </div>`
      )
      .join("")}
    <div class="tt-row tt-sum"><span class="k">Total</span><span class="v">${sum}</span></div>
  `;
  tip.hidden = false;
  const pad = 12;
  const rect = tip.getBoundingClientRect();
  let left = evt.clientX + pad;
  let top = evt.clientY + pad;
  if (left + rect.width > window.innerWidth - 8) left = evt.clientX - rect.width - pad;
  if (top + rect.height > window.innerHeight - 8) top = window.innerHeight - rect.height - 8;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, top)}px`;
}

function hideTileTooltip() {
  document.getElementById("tileTooltip").hidden = true;
}

function renderTabs(data) {
  const bar = document.getElementById("tabBar");
  const tabs = [{ key: "total", label: "Total", source: null }].concat(
    Object.entries(data.perSheet).map(([key, s]) => ({ key, label: s.name, source: data.sources[key] }))
  );
  // Remove only the old buttons — the indicator div stays in place (same DOM
  // node) so its left/width transition has a real "from" value to animate.
  bar.querySelectorAll(".tab-btn").forEach((b) => b.remove());

  let activeBtn = null;
  for (const tab of tabs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab-btn" + (tab.key === currentScope ? " active" : "");
    // Only a team whose sheet ISN'T loading live gets a dot — a dot on every
    // tab said nothing. "Total" spans every source, so it never gets one.
    const dot =
      tab.source === "live"
        ? ""
        : tab.source
          ? '<span class="tab-availability-dot is-offline" title="Demo or no live data"></span>'
          : "";
    btn.innerHTML = `${dot}${tab.label}`;
    btn.addEventListener("click", () => {
      if (currentScope === tab.key) return;
      currentScope = tab.key;
      renderTabs(currentData);
      renderScopedView(currentData);
      loadTaskList(currentScope);
    });
    bar.appendChild(btn);
    if (tab.key === currentScope) activeBtn = btn;
  }

  moveTabIndicator(activeBtn);
}

function moveTabIndicator(activeBtn) {
  const indicator = document.getElementById("tabIndicator");
  if (!indicator || !activeBtn) return;
  indicator.style.left = `${activeBtn.offsetLeft}px`;
  indicator.style.width = `${activeBtn.offsetWidth}px`;
}

function replayFadeIn(el) {
  el.classList.remove("fade-in");
  void el.offsetWidth; // force reflow so the animation restarts
  el.classList.add("fade-in");
}

function renderScopedContent(data) {
  const view = scopedView(data);

  renderMissingNotice(data);
  renderHero(view);
  renderStatTiles(view);
  renderLegend(data);
  renderSeriesChart(view.series);
  renderSeriesTable(view.series);
  replayFadeIn(document.getElementById("statRow"));
  replayFadeIn(document.getElementById("chartWrap"));

  const grLabel = currentGranularity === "daily" ? "Daily" : "Weekly";
  const chartTitle = document.getElementById("chartTitle");
  chartTitle.innerHTML =
    currentScope === "total"
      ? `${grLabel} breakdown`
      : `${grLabel} breakdown &mdash; ${view.label} ${badgeHTML(view.source)}`;

  const teamPanel = document.getElementById("teamPanel");
  if (currentScope === "total") {
    teamPanel.hidden = false;
    renderTeamTable(data);
  } else {
    teamPanel.hidden = true;
  }

  // A "remind" is inherently team-scoped (one WhatsApp contact per team) —
  // there's no single number to send an "all teams" reminder to, so the
  // panel only makes sense once a specific team is selected.
  document.getElementById("reminderPanel").hidden = currentScope === "total";

  // Same reasoning as Reminders: a flat list of every team's tasks at once
  // isn't a useful read (550+ rows), and the "By team" table above already
  // covers the Total view's purpose. Individual-task browsing only makes
  // sense once a specific team is selected.
  document.getElementById("tasksPanel").hidden = currentScope === "total";

  document.getElementById("tasksTitle").textContent =
    currentScope === "total" ? "Tasks" : `Tasks — ${view.label}`;

  syncSectionNav();
}

/** Bookmark bar: hides the link for any section that isn't on screen in the
 * current scope (Tasks/Reminders are team-only, By team is Total-only). */
function syncSectionNav() {
  document.querySelectorAll("#sectionNav a[data-target]").forEach((a) => {
    const target = document.getElementById(a.dataset.target);
    a.hidden = !target || target.hidden;
  });
  updateActiveSection();
}

/** Highlights the rail icon of the section currently in view — the last
 * visible section whose top has passed ~40% of the viewport height. */
function updateActiveSection() {
  const links = Array.from(document.querySelectorAll("#sectionNav a[data-target]")).filter((a) => !a.hidden);
  let current = null;
  for (const a of links) {
    const el = document.getElementById(a.dataset.target);
    if (el && el.getBoundingClientRect().top <= window.innerHeight * 0.4) current = a;
  }
  links.forEach((a) => a.classList.toggle("active", a === current));
}
let sectionScrollQueued = false;
window.addEventListener("scroll", () => {
  if (sectionScrollQueued) return;
  sectionScrollQueued = true;
  requestAnimationFrame(() => {
    sectionScrollQueued = false;
    updateActiveSection();
  });
}, { passive: true });

document.getElementById("sectionNav").addEventListener("click", (e) => {
  const a = e.target.closest("a[data-target]");
  if (!a) return;
  e.preventDefault();
  const target = document.getElementById(a.dataset.target);
  if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
});

/** Full scope render, used whenever the scope/tab actually changes — resets
 * the report panel, since a report generated for the previous tab/team no
 * longer applies. Granularity changes (Weekly/Daily) don't affect which
 * team/week the report covers, so they use renderScopedContent() directly
 * and leave an already-generated report in place. */
function renderScopedView(data) {
  renderScopedContent(data);
  resetReportPanel(scopedView(data).label);
}

const REPORT_EMPTY_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/></svg>`;

// One place to add a new report mode: button/loading/error copy + the empty-state blurb.
const REPORT_MODE_META = {
  summary: {
    buttonLabel: "Generate Report",
    regenerateLabel: "Regenerate",
    generatingLabel: "Generating…",
    errorNoun: "report",
    emptyText: (scopeText) =>
      `Get an AI-written summary of ${scopeText} weekly data — highlights, risks, and a recommendation.`,
  },
  plan: {
    buttonLabel: "Generate Plan",
    regenerateLabel: "Regenerate Plan",
    generatingLabel: "Planning…",
    errorNoun: "plan",
    emptyText: (scopeText) =>
      `Get a Monday-morning plan for ${scopeText} open work — what's WIP, what hasn't started, and what to focus on first.`,
  },
  eow: {
    buttonLabel: "Generate EOW Report",
    regenerateLabel: "Regenerate",
    generatingLabel: "Compiling…",
    errorNoun: "EOW report",
    emptyText: (scopeText) =>
      `Get an accountability-focused end-of-week report for ${scopeText} — what's done, what's carried over (and for how long), and this week's priorities.`,
  },
  eod: {
    buttonLabel: "Generate EOD Summary",
    regenerateLabel: "Regenerate",
    generatingLabel: "Wrapping up…",
    errorNoun: "EOD summary",
    emptyText: (scopeText) =>
      `Get an end-of-day recap of ${scopeText} activity today — what got done, what's still open, and tomorrow's priority.`,
  },
};

function showReportEmptyState(scopeLabel) {
  document.getElementById("reportTitle").textContent = "AI Report";
  currentReportDateLabel = null;
  document.getElementById("reportCopyBtn").hidden = true;
  document.getElementById("reportPdfBtn").hidden = true;
  const meta = REPORT_MODE_META[currentReportMode];
  const scopeText = scopeLabel === "Total" ? "all teams'" : scopeLabel + "'s";
  document.getElementById("reportLabel").textContent = meta.buttonLabel;
  document.getElementById("reportBody").innerHTML = `
    <div class="report-empty">
      <div class="report-empty-icon">${REPORT_EMPTY_ICON_SVG}</div>
      <div class="report-empty-text">
        <strong>No ${meta.errorNoun} yet</strong>
        <p>${meta.emptyText(scopeText)}</p>
      </div>
    </div>`;
}

// Guards against a slow restore fetch resolving after the user has already
// moved on to a different scope/mode — without this, an old response could
// land late and overwrite whatever they're looking at now.
let reportPanelRequestId = 0;

/** Called whenever the scope/mode changes (including a full re-render on
 * page load or manual Refresh) — restores a previously generated report for
 * the new scope/mode/week-day combo from the server if one exists, so a
 * report only ever disappears when the user explicitly regenerates it.
 * Shows the empty-state prompt immediately (so the panel isn't left
 * displaying the PREVIOUS combo's report while this checks), then swaps in
 * the restored report if the lookup finds one. */
async function resetReportPanel(scopeLabel) {
  const btn = document.getElementById("reportBtn");
  btn.disabled = false;
  document.getElementById("reportIcon").classList.remove("spin");

  const scope = currentScope;
  const mode = currentReportMode;
  const extra = reportExtraParam();
  showReportEmptyState(scopeLabel);

  const requestId = ++reportPanelRequestId;
  const stored = await loadReportFromStorage(scope, mode, extra);
  if (requestId !== reportPanelRequestId) return; // superseded by a newer selection
  if (stored && stored.report) {
    renderReportPanel(stored.report, stored.dateLabel);
  }
}

/** Opens a clean, printable copy of the current report in a new tab and
 * triggers the browser's print dialog — "Save as PDF" is a standard print
 * destination in every modern browser, so this needs no PDF library. */
function saveReportAsPdf() {
  const scopeLabel = currentScope === "total" ? "Total" : (currentData.perSheet[currentScope] || {}).name || currentScope;
  const modeLabel = { summary: "Summary", plan: "Weekly Plan", eow: "End of Week", eod: "End of Day" }[currentReportMode] || "Report";
  // Prefer the actual date(s) the report's data covers over when it happened
  // to be generated — a report can be regenerated well after the week/day it
  // describes, so "generated at" is misleading as the headline date.
  const dateLabel = currentReportDateLabel || new Date().toLocaleDateString();
  // Full string (incl. date) is the document <title> — Chrome/Edge use it as
  // the suggested filename when saving the print dialog as a PDF. The on-page
  // <h1> stays shorter since the date gets its own badge right below it.
  const title = `${scopeLabel} — ${modeLabel} — ${dateLabel}`;
  const heading = `${scopeLabel} — ${modeLabel}`;
  const bodyHTML = document.getElementById("reportBody").innerHTML;

  const win = window.open("", "_blank");
  if (!win) {
    alert("Your browser blocked the print popup — allow popups for this site and try again.");
    return;
  }
  // This is a standalone document (no access to styles.css or its CSS custom
  // properties), so the report-card / status-pill styling from the live panel
  // is mirrored here with literal light-theme colors instead of var(...).
  //
  // print-color-adjust / -webkit-print-color-adjust are the load-bearing
  // rule here: without them, Chrome/Edge/Firefox silently drop every
  // background-color and gradient when printing/saving as PDF unless the
  // user manually ticks "Background graphics" in the print dialog — which
  // is why the status pills and callout box were rendering colorless.
  // Spelled out as an explicit "Data considered:" line rather than a bare
  // date, so it reads unambiguously as the window of data behind the report
  // — not a generation timestamp — even to someone skimming the PDF.
  const metaLine = currentReportDateLabel
    ? `Data considered: ${currentReportDateLabel}`
    : "Generated " + new Date().toLocaleString();
  win.document.write(`<!doctype html>
<html><head><meta charset="utf-8"><title>${title}</title>
<style>
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; color-adjust: exact; }
  html { background: #f3f2ef; }
  body {
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    max-width: 760px;
    margin: 40px auto;
    padding: 0 24px 56px;
    color: #111;
    line-height: 1.6;
  }

  .doc-masthead { display: flex; align-items: center; gap: 10px; margin-bottom: 22px; }
  .doc-brandmark { display: flex; align-items: flex-end; gap: 3px; width: 26px; height: 26px; padding: 4px; border-radius: 7px; background: #fcfcfb; border: 1px solid #e1e0d9; }
  .doc-brandmark span { width: 4px; border-radius: 1.5px; display: block; }
  .doc-brandmark span:nth-child(1) { height: 40%; background: #2a78d6; }
  .doc-brandmark span:nth-child(2) { height: 70%; background: #fab219; }
  .doc-brandmark span:nth-child(3) { height: 100%; background: #0ca30c; }
  .doc-brandname { font-size: 12.5px; font-weight: 700; letter-spacing: 0.03em; text-transform: uppercase; color: #898781; }

  .doc-card { background: #ffffff; border: 1px solid #e1e0d9; border-radius: 16px; padding: 32px 36px 36px; }

  h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.01em; margin: 0 0 12px; color: #0b0b0b; }
  .meta {
    display: inline-block;
    background: linear-gradient(135deg, rgba(42,120,214,0.12), rgba(74,58,167,0.12));
    border: 1px solid #e1e0d9;
    color: #4a3aa7;
    font-size: 12.5px;
    font-weight: 600;
    padding: 4px 12px;
    border-radius: 999px;
    margin-bottom: 26px;
  }
  ul { padding-left: 20px; margin: 0 0 12px; }
  li { margin-bottom: 6px; }
  p { margin: 0 0 12px; }
  strong { color: #000; }

  /* One neutral rule rather than six order-assigned status hues — same
     reasoning as the on-screen panel (see .report-team in styles.css). */
  .report-team { padding-left: 16px; border-left: 2px solid #d8dbdf; }
  .report-team + .report-team { margin-top: 24px; padding-top: 20px; border-top: 1px solid #e6e8eb; }
  .report-team h2 { font-size: 15px; font-weight: 700; letter-spacing: 0; color: #0b0d10; margin: 0 0 10px; }

  .status-word { display: inline-block; padding: 1px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; line-height: 1.6; white-space: nowrap; }
  .status-word-pending { background: rgba(42,120,214,0.16); color: #2a78d6; }
  .status-word-in-progress { background: rgba(250,178,25,0.30); color: #8a5c00; }
  .status-word-completed { background: rgba(12,163,12,0.16); color: #0ca30c; }
  .status-word-hold { background: #f3f2ef; color: #52514e; border: 1px solid #e1e0d9; }

  li.report-overall { margin-top: 10px; padding-top: 10px; border-top: 1px dashed #e1e0d9; font-style: italic; color: #52514e; }

  .report-callout { margin: 20px 0 0 !important; padding: 12px 14px; border-radius: 10px; background: linear-gradient(135deg, rgba(42,120,214,0.14), rgba(74,58,167,0.14)); border: 1px solid #e1e0d9; }
  .report-callout strong { color: #4a3aa7; }

  .report-not-updated { color: #898781; font-style: italic; }

  a { color: #2a78d6; text-decoration: none; }
  a:hover { text-decoration: underline; }

  /* table-layout: fixed + word-wrap is load-bearing: without it, the
     "Top flag" / "Blocker" columns' long AI-written sentences push the
     table wider than the page, and the overflow gets silently clipped at
     the page edge instead of wrapping (this is what produced a report
     that looked cut off on the right in testing). Fixed layout forces
     every column to share the page width and wrap instead. */
  table.report-table { width: 100%; table-layout: fixed; border-collapse: collapse; margin: 14px 0 20px; font-size: 12.5px; }
  table.report-table th, table.report-table td { border: 1px solid #e1e0d9; padding: 7px 10px; text-align: left; vertical-align: top; word-wrap: break-word; overflow-wrap: break-word; }
  table.report-table th { background: #f3f2ef; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.02em; color: #52514e; }
  table.report-table tr:nth-child(even) td { background: #fafaf8; }
  /* Count columns are tagged .num by renderMarkdownLite so digits line up
     down the column in print too, not just on screen. */
  table.report-table th.num, table.report-table td.num { text-align: right; }
  table.report-table td.num { font-variant-numeric: tabular-nums; white-space: nowrap; }

  .report-ranked-item { margin: 0 0 6px; padding-left: 4px; }
  .report-aside { color: #898781; font-style: italic; margin: 8px 0 0; }

  @media print {
    html, body { background: #fff; margin: 0; }
    .doc-card { border-radius: 0; border: none; padding: 0; }
    .report-team { page-break-before: auto; }
    .report-team h2 { page-break-after: avoid; }
    table.report-table thead { display: table-header-group; }
    table.report-table tr { page-break-inside: avoid; break-inside: avoid; }
  }
</style>
</head><body>
<div class="doc-masthead">
  <div class="doc-brandmark"><span></span><span></span><span></span></div>
  <div class="doc-brandname">Task Tracker Dashboard</div>
</div>
<div class="doc-card">
<h1>${heading}</h1>
<div class="meta">${metaLine}</div>
${bodyHTML}
</div>
</body></html>`);
  win.document.close();
  win.focus();
  win.print();
}

async function copyReportToClipboard() {
  const body = document.getElementById("reportBody");
  const text = body.innerText;
  try {
    await navigator.clipboard.writeText(text);
    const btn = document.getElementById("reportCopyBtn");
    const originalTitle = btn.title;
    btn.title = "Copied!";
    setTimeout(() => { btn.title = originalTitle; }, 2000);
  } catch (err) {
    alert("Failed to copy report: " + err.message);
  }
}

// The four status words the model is instructed to weave into report prose
// (see STYLE_RULES in lib/aiReport.js) — highlighted as colored pills so the
// report reads at a glance, using the same status palette as the rest of
// the dashboard (stat tiles, chart, badges).
const STATUS_WORD_CLASS = {
  "Not Started": "pending",
  "On Hold": "hold",
  "Awaiting Approval": "awaiting-approval",
  WIP: "in-progress",
  Done: "completed",
};
const STATUS_WORD_RE = /\b(Not Started|On Hold|Awaiting Approval|WIP|Done)\b/g;
const REPORT_CALLOUT_PREFIXES = ["**Focus this week:**", "**Tomorrow's priority:**"];

function highlightStatusWords(html) {
  return html.replace(STATUS_WORD_RE, (m) => `<span class="status-word status-word-${STATUS_WORD_CLASS[m]}">${m}</span>`);
}

/** Minimal markdown -> HTML: "## " team headings (each becomes a report-team
 * card), bold (**x**), and "- " bullet lists. No deps. Also flags a few
 * report-specific line shapes for prettier styling: the per-team "Overall"
 * wrap-up bullet, the closing "Focus this week:" / "Tomorrow's priority:"
 * callout, and a bare "Not updated" line for teams with no source data. */
// GFM-pipe-style row: | cell | cell |. \| inside a cell escapes the
// delimiter — the only special character eowReport.js's mdTable() escapes
// when building these, so this is the only case that needs unescaping back.
function parseTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}
// The "| --- | --- |" divider row between a table's header and body —
// content-free, never rendered, just marks where the header ends.
function isTableSeparatorRow(line) {
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(line.trim());
}

function renderMarkdownLite(text) {
  const lines = text.split("\n");
  let html = "";
  let inList = false;
  let inTeam = false;
  let tableRows = []; // rows collected for a table currently being read, header first

  const closeList = () => {
    if (inList) {
      html += "</ul>";
      inList = false;
    }
  };
  const closeTeam = () => {
    if (inTeam) {
      html += "</div>";
      inTeam = false;
    }
  };
  // [text](#anchor) — currently only used for department names (see
  // deptLink() in eowReport.js) so a click jumps to that department's own
  // "## NAME: {#dept-key}" heading further down the same report, in both
  // the on-page panel and the exported PDF (same HTML, copied verbatim).
  const inline = (s) =>
    highlightStatusWords(
      s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>').replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    );
  // A cell is "numeric" if every body row under that column is a bare count,
  // an em-dash placeholder, or a weeks-pending reading like "13 (2026-06-15
  // → 2026-09-20)". Those columns get right-aligned tabular figures so the
  // counts can actually be compared down the column; prose columns don't.
  const isNumericCell = (c) => /^(—|-|\d[\d,]*%?(\s*\(.*\))?)$/.test(c.trim());
  const flushTable = () => {
    if (tableRows.length === 0) return;
    const [headerRow, ...bodyRows] = tableRows;
    const numericCols = headerRow.map(
      (_, i) => bodyRows.length > 0 && bodyRows.every((r) => r[i] === undefined || isNumericCell(r[i]))
    );
    const cls = (i) => (numericCols[i] ? ' class="num"' : "");
    // Wrapped so a 6-column table scrolls sideways on a phone instead of
    // squeezing prose columns down to one word per line.
    html += `<div class="table-scroll"><table class="data-table report-table"><thead><tr>${headerRow
      .map((h, i) => `<th${cls(i)}>${inline(h)}</th>`)
      .join("")}</tr></thead><tbody>${bodyRows
      .map((row) => `<tr>${row.map((c, i) => `<td${cls(i)}>${inline(c)}</td>`).join("")}</tr>`)
      .join("")}</tbody></table></div>`;
    tableRows = [];
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      closeList();
      flushTable();
      continue;
    }
    if (line.startsWith("|")) {
      if (!isTableSeparatorRow(line)) tableRows.push(parseTableRow(line));
      continue;
    }
    flushTable();
    if (line.startsWith("## ")) {
      closeList();
      closeTeam();
      // Trailing "{#anchor}" (kramdown-style heading-id syntax) becomes the
      // div's id, so [text](#anchor) links elsewhere in the report can jump
      // straight to it — see deptLink()/`{#dept-<key>}` in eowReport.js.
      const heading = line.slice(3);
      const anchorMatch = heading.match(/\s*\{#([a-zA-Z0-9_-]+)\}\s*$/);
      const idAttr = anchorMatch ? ` id="${anchorMatch[1]}"` : "";
      const headingText = anchorMatch ? heading.slice(0, anchorMatch.index) : heading;
      html += `<div class="report-team"${idAttr}><h2>${inline(headingText)}</h2>`;
      inTeam = true;
    } else if (line.startsWith("- ") || line.startsWith("* ")) {
      if (!inList) {
        html += "<ul>";
        inList = true;
      }
      const itemText = line.slice(2).trim();
      const cls = /^overall\b/i.test(itemText) ? ' class="report-overall"' : "";
      html += `<li${cls}>${inline(itemText)}</li>`;
    } else if (/^\d+\.\s/.test(line)) {
      // Ranked list ("1. ", "2. ", ...) — used by the EOW report's
      // priorities list, kept visually distinct from the "- " bullets.
      closeList();
      const itemText = line.replace(/^\d+\.\s*/, "");
      html += `<p class="report-ranked-item">${inline(itemText)}</p>`;
    } else if (REPORT_CALLOUT_PREFIXES.some((p) => line.startsWith(p))) {
      closeList();
      closeTeam(); // the closing callout sits below every team's section, not inside one
      html += `<p class="report-callout">${inline(line)}</p>`;
    } else if (/^not updated\.?$/i.test(line)) {
      closeList();
      html += `<p class="report-not-updated">${inline(line)}</p>`;
    } else if (/^_.*_$/.test(line)) {
      // _italic aside_ — used by the EOW report for "nothing to show" notes
      // in place of an empty table.
      closeList();
      html += `<p class="report-aside">${inline(line.slice(1, -1))}</p>`;
    } else {
      closeList();
      html += `<p>${inline(line)}</p>`;
    }
  }
  closeList();
  flushTable();
  closeTeam();
  return html;
}

async function generateReport() {
  const btn = document.getElementById("reportBtn");
  const label = document.getElementById("reportLabel");
  const icon = document.getElementById("reportIcon");
  const body = document.getElementById("reportBody");
  const meta = REPORT_MODE_META[currentReportMode];
  reportPanelRequestId++; // supersede any in-flight restore-from-storage fetch
  btn.disabled = true;
  label.textContent = meta.generatingLabel;
  icon.classList.add("spin");
  body.innerHTML = `<p class="report-loading">Asking Gemini to put together the ${meta.errorNoun}…</p>`;
  try {
    let url = `/api/report?scope=${encodeURIComponent(currentScope)}&type=${encodeURIComponent(currentReportMode)}`;
    if (currentReportMode === "summary" || currentReportMode === "eow") {
      const week = document.getElementById("reportWeekSelect").value;
      if (week) url += `&week=${encodeURIComponent(week)}`;
    }
    if (currentReportMode === "eod") {
      const day = document.getElementById("reportDaySelect").value;
      if (day) url += `&day=${encodeURIComponent(day)}`;
    }
    const res = await fetch(url, { method: "POST" });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || `Report request failed (${res.status})`);
    // Server persists this report too (see lib/reportStore.js) — no
    // separate client-side save call needed for it to survive a reload.
    renderReportPanel(json.report, json.dateLabel);
  } catch (err) {
    body.innerHTML = `<p class="report-error"><span class="err-icon">&#9888;</span> Couldn't generate ${meta.errorNoun}: ${err.message}</p>`;
    currentReportDateLabel = null;
    label.textContent = meta.buttonLabel;
    document.getElementById("reportCopyBtn").hidden = true;
    document.getElementById("reportPdfBtn").hidden = true;
  } finally {
    btn.disabled = false;
    icon.classList.remove("spin");
  }
}

// Does a rising count mean things are getting better or worse, per status?
const DELTA_UP_IS_GOOD = { overdue: false, pending: false, in_progress: null, standing: null, completed: true };

function renderStatTiles(view) {
  const row = document.getElementById("statRow");
  row.innerHTML = "";
  for (const status of STATUS_ORDER) {
    const total = view.totals[status] || 0;
    const label = currentData.statusLabels[status];
    const isActive = taskStatusFilter === status;
    const tile = document.createElement("div");
    tile.className = "stat-tile" + (isActive ? " active-filter" : "");
    tile.style.setProperty("--tile-accent", STATUS_COLOR[status]);
    // Drives the width of the tile's accent rule (see .stat-tile::before), so
    // the five rules together read as a stacked bar of the whole portfolio.
    // Floored at 2% so a status that exists but is tiny still shows a mark.
    const share = view.taskCount ? (total / view.taskCount) * 100 : 0;
    tile.style.setProperty("--share", total === 0 ? "0%" : `${Math.max(share, 2)}%`);
    tile.setAttribute("role", "button");
    tile.tabIndex = 0;
    tile.setAttribute("aria-pressed", String(isActive));
    // In the Total view the custom hover breakdown replaces the native
    // tooltip (two stacked tooltips would fight each other).
    if (currentScope !== "total") {
      tile.title = isActive ? `Click to clear the ${label} filter` : `Click to filter tasks by ${label}`;
    } else {
      tile.addEventListener("mousemove", (e) => showTileTooltip(e, status));
      tile.addEventListener("mouseleave", hideTileTooltip);
      tile.addEventListener("focus", () => {
        const r = tile.getBoundingClientRect();
        showTileTooltip({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }, status);
      });
      tile.addEventListener("blur", hideTileTooltip);
    }
    tile.innerHTML = `
      <div class="label">
        <span class="tile-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${STATUS_ICON[status]}</svg></span>
        <span class="label-text">${label}</span>
      </div>
      <div class="value-row">
        <div class="value">${fmt(total)}</div>
        ${sparklineSVG(view.series, status)}
      </div>
      <div class="sub">${deltaSub(view, status)}</div>
    `;
    rollNumber(tile.querySelector(".value"), "tile-" + status, total, fmt);
    tile.addEventListener("click", () => toggleStatTileFilter(status));
    tile.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggleStatTileFilter(status);
      }
    });
    row.appendChild(tile);
  }
}

// Clicking a stat tile is a shortcut for the status dropdown below — same
// filter state, just reachable from the summary numbers too. Clicking the
// already-active tile clears the filter instead of doing nothing.
function toggleStatusFilter(status) {
  taskStatusFilter = taskStatusFilter === status ? "" : status;
  const select = document.getElementById("taskStatusSelect");
  if (select) select.value = taskStatusFilter;
  renderStatTiles(scopedView(currentData));
  renderTaskListTable();
}

function toggleStatTileFilter(status) {
  hideTileTooltip();
  toggleStatusFilter(status);
  document.getElementById("tasksTitle").scrollIntoView({ behavior: "smooth", block: "start" });
}

function deltaSub(view, status) {
  const series = view.series;
  const periodWord = currentGranularity === "daily" ? "day" : "week";
  // With only one period there's no prior to compare against, so show this
  // status's share of the total instead — the old fallback printed the same
  // "N tasks total" on all five tiles, which told you nothing per-tile.
  if (series.length < 2) {
    const total = view.totals[status] || 0;
    if (!view.taskCount) return "no tasks";
    return `${Math.round((total / view.taskCount) * 100)}% of ${view.taskCount}`;
  }
  const last = series[series.length - 1][status] || 0;
  const prev = series[series.length - 2][status] || 0;
  if (prev === 0 && last === 0) return `no change this ${periodWord}`;
  const delta = last - prev;
  const arrow = delta > 0 ? "▲" : delta < 0 ? "▼" : "—";
  const upIsGood = DELTA_UP_IS_GOOD[status];
  let mood = "neutral";
  if (delta !== 0 && upIsGood !== null) {
    const isImprovement = (delta > 0) === upIsGood;
    mood = isImprovement ? "good" : "bad";
  }
  // Color lives on the arrow glyph only — the number and text stay normal ink
  // (a status hue on small text fails contrast; the arrow is a "mark", the
  // adjacent plain-ink text is its relief label).
  return `<span class="delta-arrow ${mood}">${arrow}</span> ${Math.abs(delta)} vs prior ${periodWord}`;
}

/** 12-point-max inline trend sparkline for one status across the visible periods. */
function sparklineSVG(series, status) {
  if (series.length < 2) return "";
  const points = series.slice(-12).map((p) => p[status] || 0);
  const w = 56;
  const h = 24;
  const pad = 2;
  const max = Math.max(1, ...points);
  const stepX = points.length > 1 ? (w - pad * 2) / (points.length - 1) : 0;
  const coords = points.map((v, i) => {
    const x = pad + i * stepX;
    const y = h - pad - (v / max) * (h - pad * 2);
    return [x, y];
  });
  const path = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [lastX, lastY] = coords[coords.length - 1];
  const color = STATUS_COLOR_RESOLVED[status];
  return `
    <svg class="sparkline" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
      <path d="${path}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" opacity="0.55" />
      <circle cx="${lastX}" cy="${lastY}" r="2.5" fill="${color}" />
    </svg>`;
}

function renderLegend(data) {
  const el = document.getElementById("chartLegend");
  el.innerHTML = STATUS_ORDER.map(
    (s) =>
      `<span class="item"><span class="dot" style="background:${STATUS_COLOR[s]}"></span>${data.statusLabels[s]}</span>`
  ).join("");
}

/** One period has no trend to show — the only question it can answer is what
 * that period is made of. So it gets a slim segmented track plus a plain
 * readout per status, instead of a lone bar marooned in a wide plot. */
function ensureCompWrap(svg) {
  let comp = document.getElementById("compWrap");
  if (!comp) {
    comp = document.createElement("div");
    comp.id = "compWrap";
    svg.parentElement.insertBefore(comp, svg);
  }
  return comp;
}

function renderCompositionBlock(comp, svg, period) {
  svg.style.display = "none";
  comp.hidden = false;
  const total = STATUS_ORDER.reduce((sum, s) => sum + (period[s] || 0), 0);
  if (total === 0) {
    comp.innerHTML = `<p class="empty-note">No dated tasks in this period</p>`;
    return;
  }
  const present = STATUS_ORDER.filter((s) => (period[s] || 0) > 0);
  const segs = present
    .map(
      (s, i) =>
        `<span data-status="${s}" style="flex:${period[s]};--c:${STATUS_COLOR[s]};--i:${i}" title="${escapeHTML(currentData.statusLabels[s])}: ${period[s]}"></span>`
    )
    .join("");
  const cols = STATUS_ORDER.map((s) => {
    const n = period[s] || 0;
    return `<div class="comp-col${n ? "" : " is-zero"}" style="--c:${STATUS_COLOR[s]}">
      <span class="name"><i class="dot"></i>${escapeHTML(currentData.statusLabels[s])}</span>
      <span class="num">${fmt(n)}</span>
      <span class="pct">${Math.round((n / total) * 100)}%</span>
    </div>`;
  }).join("");
  comp.innerHTML = `
    <div class="comp-head"><span class="comp-total">${fmt(total)}</span><span class="comp-sub">tasks · ${escapeHTML(period.label)}</span></div>
    <div class="comp-track">${segs}</div>
    <div class="comp-cols">${cols}</div>`;
  comp.querySelectorAll(".comp-track span").forEach((seg) => {
    seg.addEventListener("mousemove", (e) => showTooltip(e, period));
    seg.addEventListener("mouseleave", hideTooltip);
  });
}

function renderSeriesChart(series) {
  const svg = document.getElementById("weeklyChart");
  const comp = ensureCompWrap(svg);
  comp.hidden = true;
  svg.style.display = "";
  // The single-period breakdown carries its own per-status readout, so the
  // legend chips would just repeat it.
  document.getElementById("chartLegend").hidden = series.length === 1;
  const width = svg.parentElement.clientWidth || 800;
  // A wall-to-wall 280px chart around one lonely bar reads as broken, not
  // minimal — scale the canvas down when there's little to show.
  const height = series.length === 0 ? 160 : series.length <= 1 ? 140 : series.length <= 3 ? 230 : 280;
  const marginLeft = 40;
  const marginBottom = 28;
  const marginTop = 28;
  const marginRight = 8;

  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.style.height = `${height}px`;
  svg.innerHTML = "";

  if (series.length === 0) {
    const text = svgEl("text", {
      x: width / 2,
      y: height / 2,
      "text-anchor": "middle",
      class: "axis-label",
    });
    text.textContent = "No dated tasks yet";
    svg.appendChild(text);
    return;
  }

  if (series.length === 1) {
    renderCompositionBlock(comp, svg, series[0]);
    return;
  }

  const fullPlotW = width - marginLeft - marginRight;
  const plotH = height - marginTop - marginBottom;
  // A handful of bars stretched across the full container width reads as
  // broken, not minimal — each bar ends up marooned in its own acre of
  // whitespace. Cap how wide a band is allowed to get, and center the
  // resulting (narrower) cluster of bars in the available space instead.
  const maxBandW = series.length <= 3 ? 170 : 110;
  const plotW = Math.min(fullPlotW, series.length * maxBandW);
  const plotOffsetX = marginLeft + (fullPlotW - plotW) / 2;

  // Must match every status actually drawn below (STATUS_ORDER includes
  // "overdue") — leaving it out here previously undercounted the true
  // stacked height whenever overdue was non-trivial, pushing bar segments
  // above the plot area (negative y) since the SVG allows overflow.
  const maxTotal = Math.max(
    1,
    ...series.map((p) => STATUS_ORDER.reduce((sum, s) => sum + (p[s] || 0), 0))
  );
  const niceMax = niceCeil(maxTotal);

  // gridlines + y ticks (0, mid, max). These span the full plot area, not
  // just the (possibly much narrower) centered bar cluster — a week-view
  // with one bar was drawing 110px of gridline marooned in the middle of a
  // 1000px panel, which read as a broken chart rather than a sparse one.
  // The bars stay clustered and centered; only the axis runs the full width.
  const ticks = [0, niceMax / 2, niceMax];
  for (const t of ticks) {
    const y = marginTop + plotH - (t / niceMax) * plotH;
    svg.appendChild(
      svgEl("line", {
        x1: marginLeft,
        x2: width - marginRight,
        y1: y,
        y2: y,
        class: t === 0 ? "baseline" : "gridline",
      })
    );
    const label = svgEl("text", {
      x: marginLeft - 8,
      y: y + 4,
      "text-anchor": "end",
      class: "axis-label",
    });
    label.textContent = Math.round(t).toLocaleString();
    svg.appendChild(label);
  }

  const bandW = plotW / series.length;
  // Sparse series get chunkier bars — a 32px bar under a full-width axis
  // looks like a stray tick rather than the subject of the chart.
  const barW = Math.min(series.length <= 3 ? 68 : 32, bandW * 0.5);
  const gap = 3;
  // With many bars (dense daily views), a label on every one overlaps its
  // neighbors — thin them out so only every Nth bar is labeled, based on how
  // much horizontal room a label like "Aug 10" actually needs (~6 chars).
  const estLabelW = 6 * 6.5 + 6;
  const labelStride = Math.max(1, Math.ceil(estLabelW / bandW));

  series.forEach((period, i) => {
    const cx = plotOffsetX + bandW * i + bandW / 2;
    const col = svgEl("g", { class: "bar-col" });
    svg.appendChild(col);

    // Full-height invisible hit area so a column is easy to hover, and so the
    // whole band can light up.
    const hit = svgEl("rect", {
      x: cx - bandW / 2,
      y: marginTop - 16,
      width: bandW,
      height: plotH + 22,
      rx: 12,
      class: "bar-hit",
    });
    hit.addEventListener("mousemove", (e) => showTooltip(e, period));
    hit.addEventListener("mouseleave", hideTooltip);
    col.appendChild(hit);

    let yCursor = marginTop + plotH; // bottom, we stack upward
    const total = STATUS_ORDER.reduce((sum, s) => sum + (period[s] || 0), 0);

    STATUS_ORDER.forEach((status) => {
      const val = period[status] || 0;
      if (val <= 0) return;
      const segH = (val / niceMax) * plotH;
      const h = Math.max(2, segH - gap);

      const rect = svgEl("rect", {
        x: cx - barW / 2,
        y: yCursor - segH + gap / 2,
        width: barW,
        height: h,
        fill: `url(#${STATUS_GRADIENT_ID[status]})`,
        rx: Math.min(6, h / 2),
        class: "bar-seg",
      });
      rect.style.animationDelay = `${i * 35}ms`;
      rect.dataset.period = period.periodStart;
      rect.dataset.status = status;
      rect.addEventListener("mousemove", (e) => showTooltip(e, period));
      rect.addEventListener("mouseleave", hideTooltip);
      col.appendChild(rect);

      yCursor -= segH;
    });

    // Columns get their value on the cap — plain ink, never the segment
    // colour, and skipped if it would clip past the top edge.
    if (total > 0) {
      const valueY = yCursor - 8;
      if (valueY > 10) {
        const valueLabel = svgEl("text", { x: cx, y: valueY, "text-anchor": "middle", class: "bar-value-label" });
        valueLabel.textContent = fmt(total);
        valueLabel.style.animationDelay = `${i * 35 + 200}ms`;
        col.appendChild(valueLabel);
      }
    }

    const isLastBar = i === series.length - 1;
    if (i % labelStride === 0 || isLastBar) {
      const label = svgEl("text", {
        x: cx,
        y: height - 6,
        "text-anchor": "middle",
        class: "axis-label" + (isLastBar ? " is-current" : ""),
      });
      label.textContent = shortAxisLabel(period.label);
      col.appendChild(label);
    }
  });
}

function shortAxisLabel(label) {
  // "Aug 10–16, 2026" -> "Aug 10"; "Mon, Aug 10, 2026" -> "Aug 10"
  const m = label.match(/[A-Za-z]{3,9} \d{1,2}/);
  return m ? m[0] : label;
}

function niceCeil(n) {
  if (n <= 5) return 5;
  const pow = Math.pow(10, Math.floor(Math.log10(n)));
  // Finer steps than [1, 2, 2.5, 5, 10]: that jumped 119 straight to 200, so
  // the tallest bar in the chart only ever reached 60% of the plot height
  // and every column looked stunted. 119 now tops out at 120.
  const steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  for (const s of steps) {
    if (n <= s * pow) return s * pow;
  }
  return Math.ceil(n / pow) * pow;
}

function svgEl(tag, attrs) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function showTooltip(evt, period) {
  const tooltip = document.getElementById("tooltip");
  const wrap = document.getElementById("chartWrap");
  const wrapRect = wrap.getBoundingClientRect();

  tooltip.innerHTML = `
    <div class="tt-title">${period.label}</div>
    ${STATUS_ORDER.map(
      (s) => `
      <div class="tt-row">
        <span class="k"><span class="dot" style="background:${STATUS_COLOR[s]}"></span>${currentData.statusLabels[s]}</span>
        <span class="v">${period[s] || 0}</span>
      </div>`
    ).join("")}
  `;
  tooltip.hidden = false;
  let left = evt.clientX - wrapRect.left + 12;
  let top = evt.clientY - wrapRect.top + 12;
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

function hideTooltip() {
  document.getElementById("tooltip").hidden = true;
}

function renderSeriesTable(series) {
  const wrap = document.getElementById("weeklyTableWrap");
  const periodHeader = currentGranularity === "daily" ? "Day" : "Week";
  const rows = series
    .map(
      (p) => `
      <tr>
        <td>${p.label}</td>
        <td class="num">${p.pending}</td>
        <td class="num">${p.in_progress}</td>
        <td class="num">${p.completed}</td>
        <td class="num">${p.pending + p.in_progress + p.completed}</td>
      </tr>`
    )
    .join("");
  wrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr><th>${periodHeader}</th><th class="num">Pending</th><th class="num">In Progress</th><th class="num">Completed</th><th class="num">Total</th></tr>
      </thead>
      <tbody>${rows || `<tr><td colspan="5">No dated tasks yet</td></tr>`}</tbody>
    </table>`;
}

// Sum of every status bucket in a team's CURRENT calendar week — independent
// of the page's own Period filter (which only scopes the stat tiles/chart),
// since every other column in this table is already a lifetime total, not
// period-filtered. Anchored to perSheetWeekly, the same weekly buckets the
// chart itself uses, so this always agrees with what "This week" means
// elsewhere on the page. 0 (not blank) when a team has no dated activity
// yet this week — that's a real, worth-seeing count, not missing data.
function tasksThisWeekCount(data, teamKey) {
  const thisWeekStart = isoWeekStartClient(localToday()).toISOString().slice(0, 10);
  const weekEntry = (data.perSheetWeekly[teamKey] || []).find((w) => w.periodStart === thisWeekStart);
  if (!weekEntry) return 0;
  return STATUS_ORDER.reduce((sum, s) => sum + (weekEntry[s] || 0), 0);
}

function renderTeamTable(data) {
  const wrap = document.getElementById("teamTableWrap");
  const rows = Object.entries(data.perSheet)
    .map(([key, s]) => {
      const num = (v) => `<td class="num${v === 0 ? " is-zero" : ""}">${fmt(v)}</td>`;
      const source =
        data.sources[key] === "live" ? '<span class="source-live">Live</span>' : badgeHTML(data.sources[key]);
      return `
      <tr data-team-key="${key}" tabindex="0" role="button" aria-label="View ${s.name}">
        <td class="team-name">${s.name}</td>
        ${num(s.pending)}
        ${num(s.in_progress)}
        ${num(s.completed)}
        ${num(s.total)}
        ${num(tasksThisWeekCount(data, key))}
        <td>${source}</td>
        <td class="row-go" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></td>
      </tr>`;
    })
    .join("");
  wrap.innerHTML = `
    <table class="data-table clickable-rows">
      <thead>
        <tr><th>Team</th><th class="num">Pending</th><th class="num">In progress</th><th class="num">Completed</th><th class="num">Total</th><th class="num">This week</th><th>Source</th><th aria-hidden="true"></th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;

  const goToTeam = (key) => {
    if (currentScope === key || !currentData) return;
    currentScope = key;
    renderTabs(currentData);
    renderScopedView(currentData);
    loadTaskList(currentScope);
    document.getElementById("tabBar").scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  wrap.querySelectorAll("tr[data-team-key]").forEach((tr) => {
    tr.addEventListener("click", () => goToTeam(tr.dataset.teamKey));
    tr.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        goToTeam(tr.dataset.teamKey);
      }
    });
  });
}

// ---- Task list (search + owner + status filter) ----
let taskListData = [];
let taskSearchText = "";
// A set, not a single string — an assignee cell often lists several people
// ("Aditi, Chinmay"), and clicking more than one name badge should stack
// (show tasks matching ANY selected name), not replace one selection with
// another.
let taskOwnerFilters = new Set();
let taskStatusFilter = "";
let taskPortalFilter = "";
// Which sheet tab to show, for a team whose tasks span more than one (e.g.
// Finance's "Daily" and "Weekly" tabs) — "" means show every sub-tab
// together. Reset whenever loadTaskList() runs, since sub-tabs are specific
// to whichever team is currently in view.
let currentSubTab = "";
let taskListLoading = false;
const TASK_LIST_DISPLAY_CAP = 150;

// Guards against out-of-order responses: switching tabs quickly fires a new
// loadTaskList() before the previous one's fetch has resolved, and network
// timing doesn't guarantee responses arrive in request order. Without this,
// a slow-but-stale response can land last and silently overwrite the
// current (correct) scope's data with the wrong — or empty, on a failed
// fetch — one. Each call gets a sequence number; a response is only
// applied if it's still the most recent request by the time it resolves.
let taskListRequestSeq = 0;

async function loadTaskList(scope) {
  // The Tasks panel is hidden entirely on Total (see renderScopedContent) —
  // no point fetching every team's full task list (550+ rows) just to not
  // show it.
  if (scope === "total") return;
  currentSubTab = "";
  taskPortalFilter = "";
  const requestId = ++taskListRequestSeq;
  taskListLoading = true;
  renderTaskListTable();
  let data;
  try {
    const res = await fetch(`/api/tasklist?scope=${encodeURIComponent(scope)}`);
    if (!res.ok) throw new Error(`API error ${res.status}`);
    const json = await res.json();
    data = json.tasks;
  } catch (err) {
    if (requestId !== taskListRequestSeq) return; // superseded — don't clobber newer (possibly successful) data with this failure
    console.error("Failed to load task list:", err);
    data = [];
  }
  if (requestId !== taskListRequestSeq) return; // a newer request already landed; this one is stale
  taskListData = data;
  taskListLoading = false;
  populateOwnerSelect();
  renderSubTabRow();
  renderTaskListTable();
}

// Only shown when the loaded team's tasks actually span more than one
// tagged sheet tab (see config/sheets.js's csvUrl `{url, subTab}` form) —
// most teams have none, so this stays hidden for them.
function renderSubTabRow() {
  const row = document.getElementById("subTabRow");
  if (!row) return;
  const subTabs = Array.from(new Set(taskListData.map((t) => t.subTab).filter(Boolean)));
  if (subTabs.length < 2) {
    row.hidden = true;
    row.innerHTML = "";
    return;
  }
  row.hidden = false;
  row.className = "sub-tab-row seg-toggle";
  const tabs = [{ key: "", label: "All" }, ...subTabs.map((s) => ({ key: s, label: s }))];
  row.innerHTML = tabs
    .map(
      (t) =>
        `<button type="button" class="seg-btn${currentSubTab === t.key ? " active" : ""}" data-sub-tab="${escapeHTML(t.key)}">${escapeHTML(t.label)}</button>`
    )
    .join("");
  row.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentSubTab = btn.dataset.subTab;
      renderSubTabRow();
      renderTaskListTable();
    });
  });
}

// Individual names, not raw assignee-cell strings — "Krishna, Manya, Purthi"
// should offer Krishna/Manya/Purthi as three separate choices, matching how
// the badge filters below work on individual names too.
function allOwnerNames() {
  const names = new Set();
  for (const t of taskListData) {
    if (!t.assignedTo) continue;
    for (const name of splitOwners(t.assignedTo)) names.add(name);
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

// Each name in an assignee cell ("Aditi, Chinmay") gets its own clickable
// badge — a <button> so it's keyboard-focusable/clickable for free, unlike
// a plain span. `stopPropagation` on the click listener (wired up after
// render, alongside the note-toggle listeners) keeps this from also
// triggering the row's own click-to-expand-notes handler.
// "Bhargavi & Hiral", "A, B", "A / B" and "A and B" all mean several people —
// each gets their own chip (and their own owner-filter entry) instead of one
// wide pill that wraps onto two lines.
function splitOwners(raw) {
  return String(raw || "")
    .split(/\s*(?:,|&|\/|\band\b)\s*/i)
    .map((n) => n.trim())
    .filter(Boolean);
}

function ownerBadgesHTML(assignedTo) {
  if (!assignedTo) return '<span class="text-muted-cell">—</span>';
  const names = splitOwners(assignedTo);
  return names
    .map((name) => {
      const active = taskOwnerFilters.has(name);
      return `<button type="button" class="owner-badge${active ? " active" : ""}" data-owner-name="${escapeHTML(name)}">${escapeHTML(name)}</button>`;
    })
    .join("");
}

function populateOwnerSelect() {
  const select = document.getElementById("taskOwnerSelect");
  const owners = allOwnerNames();
  const prevValue = select.value;
  select.innerHTML =
    `<option value="">All owners</option>` + owners.map((o) => `<option value="${o}">${o}</option>`).join("");
  select.value = owners.includes(prevValue) ? prevValue : "";
}

function filteredTaskList() {
  const q = taskSearchText.trim().toLowerCase();
  const range = dateRangeBounds(currentDateRange);
  const filtered = taskListData.filter((t) => {
    if (currentSubTab && t.subTab !== currentSubTab) return false;
    if (taskStatusFilter && t.status !== taskStatusFilter) return false;
    if (taskPortalFilter && t.portal !== taskPortalFilter) return false;
    if (taskOwnerFilters.size > 0) {
      const names = splitOwners(t.assignedTo);
      if (!names.some((n) => taskOwnerFilters.has(n))) return false;
    }
    if (q && !t.task.toLowerCase().includes(q)) return false;
    // A task matches the range if EITHER date lands in it, not just
    // whichever one wins a fallback priority. Deadline-only fallback broke
    // exactly the tasks it was meant to rescue: a task added this week but
    // due in a later one (e.g. Date Received 18 Aug, Deadline 28 Aug) was
    // getting excluded from "This week" because its deadline didn't match,
    // even though it genuinely was added this week. Checking both and
    // requiring only one to match covers "added this week" and "due this
    // week" simultaneously. A task with neither date at all has no way to
    // confirm it belongs to the range, so it's kept rather than guessed away.
    if (range && (t.deadline || t.dateReceived)) {
      const deadlineMatches = t.deadline && isWithinRange(t.deadline, range);
      const receivedMatches = t.dateReceived && isWithinRange(t.dateReceived, range);
      if (!deadlineMatches && !receivedMatches) return false;
    }
    return true;
  });
  // Newest received first — ISO date strings sort correctly with plain
  // string comparison. Tasks with no Date Received sink to the end rather
  // than interleaving arbitrarily among dated ones.
  return filtered.sort((a, b) => {
    if (!a.dateReceived && !b.dateReceived) return 0;
    if (!a.dateReceived) return 1;
    if (!b.dateReceived) return -1;
    return b.dateReceived.localeCompare(a.dateReceived);
  });
}

function renderTaskListTable() {
  const wrap = document.getElementById("taskListWrap");
  const countEl = document.getElementById("taskListCount");
  renderOwnerFilterChips();

  if (taskListLoading) {
    const skeletonRow = `<div class="skeleton-row"><span class="sk sk-title"></span><span class="sk sk-owner"></span><span class="sk sk-badge"></span><span class="sk sk-date"></span></div>`;
    wrap.innerHTML = `<div class="skeleton-list" role="status" aria-label="Loading tasks">${skeletonRow.repeat(6)}</div>`;
    countEl.textContent = "";
    return;
  }

  const filtered = filteredTaskList();
  const showTeamColumn = currentScope === "total";

  if (taskListData.length === 0) {
    wrap.innerHTML = `<p class="empty-note">No tasks to show for this view.</p>`;
    countEl.textContent = "";
    return;
  }
  if (filtered.length === 0) {
    wrap.innerHTML = `<p class="empty-note">No tasks match your filters.</p>`;
    countEl.textContent = `0 of ${taskListData.length} tasks`;
    return;
  }

  const shown = filtered.slice(0, TASK_LIST_DISPLAY_CAP);
  const rows = shown
    .map((t) => {
      const teamCell = showTeamColumn ? `<td>${t.teamName}</td>` : "";
      return `
      <tr>
        <td>${portalBadgeHTML(t.portal)}<span class="task-title">${escapeHTML(t.task)}</span>${t.notes ? `<div class="task-note">${escapeHTML(t.notes)}</div>` : ""}</td>
        ${teamCell}
        <td>${ownerBadgesHTML(t.assignedTo)}</td>
        <td><button type="button" class="badge badge-btn ${t.status}${taskStatusFilter === t.status ? " active" : ""}" data-status="${t.status}" title="${taskStatusFilter === t.status ? "Clear this filter" : `Show only ${currentData.statusLabels[t.status]} tasks`}">${currentData.statusLabels[t.status]}</button></td>
        <td>${t.dateReceived ? formatTaskDate(t.dateReceived) : '<span class="text-muted-cell">—</span>'}</td>
        <td>${t.deadline ? formatTaskDate(t.deadline) : '<span class="text-muted-cell">—</span>'}</td>
      </tr>`;
    })
    .join("");

  wrap.innerHTML = `
    <table class="data-table task-list-table">
      <thead>
        <tr>
          <th>Task</th>
          ${showTeamColumn ? "<th>Team</th>" : ""}
          <th>Assigned to</th>
          <th>Status</th>
          <th>Received</th>
          <th>Deadline</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;

  wrap.querySelectorAll(".portal-badge[data-portal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      taskPortalFilter = taskPortalFilter === btn.dataset.portal ? "" : btn.dataset.portal;
      renderTaskListTable();
    });
  });

  wrap.querySelectorAll(".badge-btn").forEach((btn) => {
    btn.addEventListener("click", () => toggleStatusFilter(btn.dataset.status));
  });

  wrap.querySelectorAll(".owner-badge").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleOwnerFilter(btn.dataset.ownerName);
    });
  });

  const countBits = [`${filtered.length} of ${taskListData.length} tasks`];
  if (filtered.length > TASK_LIST_DISPLAY_CAP) countBits.push(`showing first ${TASK_LIST_DISPLAY_CAP}`);
  countEl.textContent = countBits.join(" · ");
}

function escapeHTML(s) {
  const div = document.createElement("div");
  div.textContent = s;
  return div.innerHTML;
}

function renderFooter(data) {
  const el = document.getElementById("footer");
  const sheetCount = Object.keys(data.perSheet).length;
  const bits = [`${data.taskCount} tasks across ${sheetCount} sheets`];
  if (data.undated > 0) {
    bits.push(`${data.undated} without a date (hidden)`);
  }
  el.textContent = bits.join(" · ");
}

async function refresh() {
  const btn = document.getElementById("refreshBtn");
  const label = document.getElementById("refreshLabel");
  const icon = document.getElementById("refreshIcon");
  btn.disabled = true;
  label.textContent = "Refreshing…";
  icon.classList.add("spin");
  try {
    await fetch("/api/refresh", { method: "POST" });
    const data = await loadData();
    render(data);
  } catch (err) {
    console.error(err);
    alert("Couldn't refresh: " + err.message);
  } finally {
    btn.disabled = false;
    label.textContent = "Refresh";
    icon.classList.remove("spin");
  }
}

document.getElementById("refreshBtn").addEventListener("click", refresh);
document.getElementById("reportBtn").addEventListener("click", generateReport);
document.getElementById("reportCopyBtn").addEventListener("click", copyReportToClipboard);
document.getElementById("reportPdfBtn").addEventListener("click", saveReportAsPdf);
document.getElementById("toggleTableBtn").addEventListener("click", () => {
  const chart = document.getElementById("chartWrap");
  const table = document.getElementById("weeklyTableWrap");
  const btn = document.getElementById("toggleTableBtn");
  const showingTable = !table.hidden;
  table.hidden = showingTable;
  chart.hidden = !showingTable;
  btn.textContent = showingTable ? "View as table" : "View as chart";
});

document.querySelectorAll("#granularityToggle .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const g = btn.dataset.granularity;
    if (g === currentGranularity || !currentData) return;
    currentGranularity = g;
    document.querySelectorAll("#granularityToggle .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    renderScopedContent(currentData); // not renderScopedView — leave any generated report in place
  });
});

document.getElementById("dateRangeSelect").addEventListener("change", (e) => {
  currentDateRange = e.target.value;
  document.getElementById("customRangeInputs").hidden = currentDateRange !== "custom";
  if (!currentData) return;
  renderScopedContent(currentData); // stat tiles + chart
  renderTaskListTable(); // tasks table — same shared filter, no refetch needed
});

// Re-filter live as either custom-range date is picked, same as any other
// Period option — no separate "Apply" step.
["customRangeStart", "customRangeEnd"].forEach((id) => {
  document.getElementById(id).addEventListener("change", () => {
    if (!currentData || currentDateRange !== "custom") return;
    renderScopedContent(currentData);
    renderTaskListTable();
  });
});

document.querySelectorAll("#reportModeToggle .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const m = btn.dataset.mode;
    if (m === currentReportMode || !currentData) return;
    currentReportMode = m;
    document.querySelectorAll("#reportModeToggle .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    document.getElementById("reportWeekSelect").hidden = m === "plan" || m === "eod";
    document.getElementById("reportDaySelect").hidden = m !== "eod";
    const scopeLabel = currentScope === "total" ? "Total" : currentData.perSheet[currentScope].name;
    resetReportPanel(scopeLabel);
  });
});

// Picking a different week/day restores that period's saved report (or shows
// the empty state) — without this, the picker changed but the panel kept
// showing whatever was there until the mode toggle was clicked.
["reportWeekSelect", "reportDaySelect"].forEach((id) => {
  document.getElementById(id).addEventListener("change", () => {
    if (!currentData) return;
    resetReportPanel(scopedView(currentData).label);
  });
});

// ---- Reminders (WhatsApp deep-link — https://wa.me/<number>?text=<message>,
// opens WhatsApp with the message pre-filled; the person still hits Send
// themselves inside WhatsApp. No account, no API key, no backend. ) ----
const REMINDER_META = {
  eod: {
    heading: "Send EOD Update Reminder",
    message: (scopeName) =>
      `Reminder: please update today's EOD status for *${scopeName}* in the Task Tracker — log what got done today and update task notes.`,
  },
  plan: {
    heading: "Send Weekly Plan Reminder",
    message: (scopeName) =>
      `Reminder: please log this week's plan for *${scopeName}* in the Task Tracker — what's WIP, what hasn't started, and this week's priorities.`,
  },
  weekcheck: {
    heading: "Send Week Cross-check Reminder",
    message: (scopeName) =>
      `Reminder: please cross-check the status and notes of all *${scopeName}* tasks in the Task Tracker for the whole week before it closes out.`,
  },
};
// Keyed by team (scope), not one shared number — a receiver number typed in
// while looking at FO shouldn't show up again when switching to R&D.
// Persisted server-side (see lib/reminderStore.js) so a number saved on one
// device/browser is still there on another, not just the one that typed it
// — localStorage alone doesn't survive a reload on a different phone.
// reminderNumbersCache holds the last-fetched map for synchronous reads
// (the modal needs to populate its field immediately on open, not after an
// await) — refreshed on page load and kept up to date optimistically on
// every save.
let reminderNumbersCache = {};

async function loadReminderNumbersFromServer() {
  try {
    const res = await fetch("/api/reminder-numbers", { method: "GET" });
    if (!res.ok) return;
    const json = await res.json();
    reminderNumbersCache = json.numbers || {};
  } catch {
    // offline / network hiccup — modal just falls back to empty fields
  }
}
function getReminderNumber(scope) {
  return reminderNumbersCache[scope] || "";
}
function saveReminderNumber(scope, n1) {
  reminderNumbersCache[scope] = n1; // optimistic — modal reads feel instant
  fetch("/api/reminder-numbers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope, number: n1 }),
  }).catch(() => {
    // save failed silently (offline etc.) — the number still shows locally
    // this session, it just won't have made it to the server this time
  });
}
function waLink(number, text) {
  const digits = number.replace(/\D/g, ""); // wa.me wants digits only: no +, spaces, dashes, or parens
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

// Which "slot" the open modal is currently saving its phone number against —
// a team scope (persisted server-side, see reminderNumbersCache above) or a
// Project Board department (persisted locally, see projectReminderNumbers
// below). Set by whichever opener ran last; persistReminderNumberFields and
// the Send button both read it instead of assuming team-scope.
let reminderContext = { kind: "team", scope: "total" };

function openReminderModal(type) {
  const meta = REMINDER_META[type];
  if (!meta || !currentData) return;
  const scopeName =
    currentScope === "total" ? "all teams" : (currentData.perSheet[currentScope] || {}).name || currentScope;
  reminderContext = { kind: "team", scope: currentScope };
  document.getElementById("reminderModalHeading").textContent = meta.heading;
  document.getElementById("reminderMessage").value = meta.message(scopeName);
  document.getElementById("reminderNumber1").value = getReminderNumber(currentScope);
  document.getElementById("reminderModalOverlay").hidden = false;
}
function closeReminderModal() {
  document.getElementById("reminderModalOverlay").hidden = true;
}

document.querySelectorAll(".btn-reminder").forEach((btn) => {
  btn.addEventListener("click", () => openReminderModal(btn.dataset.reminder));
});
document.getElementById("reminderCancelBtn").addEventListener("click", closeReminderModal);
document.getElementById("reminderModalOverlay").addEventListener("click", (e) => {
  if (e.target.id === "reminderModalOverlay") closeReminderModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !document.getElementById("reminderModalOverlay").hidden) closeReminderModal();
});
// Persist on every edit (not just on Send) — a number typed in and then
// cancelled out of should still be there next time the modal opens.
function persistReminderNumberFields() {
  const n1 = document.getElementById("reminderNumber1").value.trim();
  if (reminderContext.kind === "project") saveProjectReminderNumber(reminderContext.key, n1);
  else saveReminderNumber(reminderContext.scope, n1);
}
document.getElementById("reminderNumber1").addEventListener("input", persistReminderNumberFields);
document.getElementById("reminderSendBtn").addEventListener("click", () => {
  const n1 = document.getElementById("reminderNumber1").value.trim();
  const message = document.getElementById("reminderMessage").value;
  if (!n1) {
    alert("Enter a phone number.");
    return;
  }
  window.open(waLink(n1, message), "_blank");
  closeReminderModal();
});

// ---- Project Board ----
// Cross-department view of shared projects — frontend-only for now (no
// backend endpoint yet, per request). Lives entirely in localStorage, so it
// won't survive a different browser/device the way the sheet-backed data
// does. Each department is one of the existing team keys from
// data.perSheet, on purpose: when this later reads from an actual "Project"
// column in the sheets (either an alternate tab or a flag column, per the
// request), every row here maps straight onto that — only the fetch needs
// to change, not the render code below.
const PROJECT_BOARD_STORAGE_KEY = "tt_project_board_v1";
const PROJECT_REMINDER_NUMBERS_KEY = "tt_project_reminder_numbers_v1";

// Mirrors lib/statusUtils.js's STATUS_LABELS — used as a fallback before
// the dashboard's own data (currentData.statusLabels) has loaded, since the
// Project Board can be opened before /api/tasks resolves.
const PROJECT_STATUS_ORDER = ["no_status", "pending", "awaiting_approval", "in_progress", "standing", "completed", "overdue"];
const STATUS_LABELS_FALLBACK = {
  no_status: "No Status",
  pending: "Pending",
  awaiting_approval: "Awaiting Approval",
  in_progress: "In Progress",
  standing: "Standing",
  completed: "Completed",
  overdue: "Overdue",
};
function projectStatusLabel(key) {
  return (currentData && currentData.statusLabels && currentData.statusLabels[key]) || STATUS_LABELS_FALLBACK[key] || key;
}

// Same 8 teams as config/sheets.js, used only until the real team list
// (currentData.perSheet) has loaded — keeps the "New project" department
// picker from opening empty on a cold page load.
const FALLBACK_DEPARTMENTS = [
  { key: "fo", name: "FO" },
  { key: "rnd", name: "R&D" },
  { key: "b2b", name: "B2B" },
  { key: "gtmt", name: "GTMT" },
  { key: "marketing", name: "Marketing" },
  { key: "ecomm", name: "Ecomm" },
  { key: "ops", name: "Ops" },
  { key: "finance", name: "Finance" },
];
function allDepartments() {
  if (currentData && currentData.perSheet) {
    return Object.entries(currentData.perSheet).map(([key, s]) => ({ key, name: s.name }));
  }
  return FALLBACK_DEPARTMENTS;
}
function departmentName(key) {
  const found = allDepartments().find((d) => d.key === key);
  return found ? found.name : key;
}

// One seeded demo project, shown only the very first time the board loads
// (i.e. the storage key has never been written at all) — so a user who
// deletes it doesn't have it reappear on the next reload. Covers a few
// different states at once (in progress, a stuck+commented department, an
// untouched one, a completed one) so the feature reads clearly on first
// look.
function sampleProjectBoard() {
  const today = localToday().toISOString().slice(0, 10);
  return [
    {
      id: "sample-checkout-revamp",
      name: "Checkout Revamp",
      owner: "Aditi",
      target: "2026-12-31",
      createdAt: today,
      departments: [
        { team: "rnd", status: "in_progress", stuck: false, comment: "API contract finalized, building endpoints this week.", updatedAt: today },
        { team: "ecomm", status: "pending", stuck: true, comment: "Waiting on R&D's API before the new flow can be wired up.", updatedAt: today },
        { team: "marketing", status: "no_status", stuck: false, comment: "", updatedAt: "" },
        { team: "ops", status: "completed", stuck: false, comment: "Warehouse-side packaging change is done and live.", updatedAt: today },
      ],
    },
  ];
}

function loadProjectBoard() {
  try {
    const raw = localStorage.getItem(PROJECT_BOARD_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
    if (raw === null) return sampleProjectBoard(); // never initialized — seed the demo project
  } catch {
    // corrupt/blocked storage — start fresh rather than throwing on load
  }
  return [];
}
let projectBoard = loadProjectBoard();
function saveProjectBoard() {
  try {
    localStorage.setItem(PROJECT_BOARD_STORAGE_KEY, JSON.stringify(projectBoard));
  } catch {
    // private mode / quota — board still works for this session, just won't persist
  }
}

let projectReminderNumbers = (() => {
  try {
    return JSON.parse(localStorage.getItem(PROJECT_REMINDER_NUMBERS_KEY) || "{}");
  } catch {
    return {};
  }
})();
function getProjectReminderNumber(key) {
  return projectReminderNumbers[key] || "";
}
function saveProjectReminderNumber(key, number) {
  projectReminderNumbers[key] = number;
  try {
    localStorage.setItem(PROJECT_REMINDER_NUMBERS_KEY, JSON.stringify(projectReminderNumbers));
  } catch {
    // same as above — this session still has it, just won't persist
  }
}

function findProjectDept(projectId, team) {
  const project = projectBoard.find((p) => p.id === projectId);
  if (!project) return null;
  return project.departments.find((d) => d.team === team) || null;
}

function formatBoardDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso + "T00:00:00");
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function renderProjectCard(project) {
  const stuckCount = project.departments.filter((d) => d.stuck).length;
  const total = project.departments.length;
  const doneCount = project.departments.filter((d) => d.status === "completed").length;
  const summaryChip =
    stuckCount > 0
      ? `<span class="badge overdue">${stuckCount} stuck</span>`
      : total > 0 && doneCount === total
        ? `<span class="badge completed">All departments done</span>`
        : `<span class="badge pending">${doneCount}/${total} done</span>`;

  const deptOptions = allDepartments().filter((d) => !project.departments.some((pd) => pd.team === d.key));
  const addRow = deptOptions.length
    ? `<div class="project-add-dept">
        <select class="select-input project-add-dept-select" data-project="${project.id}" aria-label="Add a department to ${escapeHTML(project.name)}">
          ${deptOptions.map((d) => `<option value="${d.key}">${escapeHTML(d.name)}</option>`).join("")}
        </select>
        <button type="button" class="link-btn project-add-dept-btn" data-project="${project.id}">+ Add department</button>
      </div>`
    : "";

  const rows = project.departments
    .map((dept) => {
      const name = escapeHTML(departmentName(dept.team));
      const statusOptions = PROJECT_STATUS_ORDER.map(
        (s) => `<option value="${s}" ${s === dept.status ? "selected" : ""}>${projectStatusLabel(s)}</option>`
      ).join("");
      return `
      <tr class="project-dept-row${dept.stuck ? " is-stuck" : ""}" data-project="${project.id}" data-team="${dept.team}">
        <td class="team-name">${name}</td>
        <td>
          <select class="select-input project-status-select" data-project="${project.id}" data-team="${dept.team}" aria-label="${name} status">
            ${statusOptions}
          </select>
        </td>
        <td>
          <button type="button" class="badge badge-btn project-stuck-toggle ${dept.stuck ? "overdue" : "no_status"}" data-project="${project.id}" data-team="${dept.team}" title="${dept.stuck ? "Clear stuck flag" : "Flag this department as stuck"}">${dept.stuck ? "Stuck" : "Mark stuck"}</button>
        </td>
        <td class="project-comment-cell">
          <textarea class="text-input project-comment-input" rows="1" data-project="${project.id}" data-team="${dept.team}" aria-label="${name} comment" placeholder="What's the hold-up / latest update…">${escapeHTML(dept.comment || "")}</textarea>
        </td>
        <td class="text-muted-cell project-updated-cell">${formatBoardDate(dept.updatedAt)}</td>
        <td class="row-actions">
          <button type="button" class="btn btn-icon-only project-remind-btn" data-project="${project.id}" data-team="${dept.team}" title="Send reminder" aria-label="Send reminder to ${name}">
            <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
          </button>
          <button type="button" class="btn btn-icon-only project-remove-dept-btn" data-project="${project.id}" data-team="${dept.team}" title="Remove department" aria-label="Remove ${name} from this project">
            <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </td>
      </tr>`;
    })
    .join("");

  return `
    <article class="project-card" data-project="${project.id}">
      <div class="project-card-head">
        <div class="project-card-title">
          <h3>${escapeHTML(project.name)}</h3>
          ${summaryChip}
        </div>
        <div class="project-card-meta">
          ${project.owner ? `<span>Owner: ${escapeHTML(project.owner)}</span>` : ""}
          ${project.target ? `<span>Target: ${formatBoardDate(project.target)}</span>` : ""}
          <button type="button" class="btn btn-icon-only project-delete-btn" data-project="${project.id}" title="Delete project" aria-label="Delete ${escapeHTML(project.name)}">
            <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/></svg>
          </button>
        </div>
      </div>
      ${
        project.departments.length
          ? `<table class="data-table project-dept-table">
        <thead>
          <tr><th>Department</th><th>Status</th><th>Flag</th><th>Comment</th><th>Updated</th><th></th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>`
          : `<p class="empty-note">No departments on this project yet — add one below.</p>`
      }
      ${addRow}
    </article>`;
}

function updateProjectUpdatedCell(ta) {
  const row = ta.closest(".project-dept-row");
  const cell = row && row.querySelector(".project-updated-cell");
  const dept = findProjectDept(ta.dataset.project, ta.dataset.team);
  if (cell && dept) cell.textContent = formatBoardDate(dept.updatedAt);
}

function touchProjectDept(dept) {
  dept.updatedAt = localToday().toISOString().slice(0, 10);
}

function wireProjectCardEvents(wrap) {
  wrap.querySelectorAll(".project-status-select").forEach((sel) => {
    sel.addEventListener("change", () => {
      const dept = findProjectDept(sel.dataset.project, sel.dataset.team);
      if (!dept) return;
      dept.status = sel.value;
      touchProjectDept(dept);
      saveProjectBoard();
      renderProjectBoard();
    });
  });

  wrap.querySelectorAll(".project-stuck-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const dept = findProjectDept(btn.dataset.project, btn.dataset.team);
      if (!dept) return;
      dept.stuck = !dept.stuck;
      touchProjectDept(dept);
      saveProjectBoard();
      renderProjectBoard();
    });
  });

  // "change" (fires on blur), not "input" — re-rendering on every keystroke
  // would rebuild the textarea out from under the caret mid-type.
  wrap.querySelectorAll(".project-comment-input").forEach((ta) => {
    ta.addEventListener("change", () => {
      const dept = findProjectDept(ta.dataset.project, ta.dataset.team);
      if (!dept) return;
      dept.comment = ta.value;
      touchProjectDept(dept);
      saveProjectBoard();
      updateProjectUpdatedCell(ta);
    });
  });

  wrap.querySelectorAll(".project-remind-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const project = projectBoard.find((p) => p.id === btn.dataset.project);
      const dept = findProjectDept(btn.dataset.project, btn.dataset.team);
      if (!project || !dept) return;
      openProjectReminderModal(project, dept);
    });
  });

  wrap.querySelectorAll(".project-remove-dept-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const project = projectBoard.find((p) => p.id === btn.dataset.project);
      if (!project) return;
      project.departments = project.departments.filter((d) => d.team !== btn.dataset.team);
      saveProjectBoard();
      renderProjectBoard();
    });
  });

  wrap.querySelectorAll(".project-add-dept-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const project = projectBoard.find((p) => p.id === btn.dataset.project);
      const select = wrap.querySelector(`.project-add-dept-select[data-project="${btn.dataset.project}"]`);
      if (!project || !select || !select.value) return;
      project.departments.push({ team: select.value, status: "no_status", stuck: false, comment: "", updatedAt: "" });
      saveProjectBoard();
      renderProjectBoard();
    });
  });

  wrap.querySelectorAll(".project-delete-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const project = projectBoard.find((p) => p.id === btn.dataset.project);
      if (!project) return;
      if (!confirm(`Delete project "${project.name}"? This can't be undone.`)) return;
      projectBoard = projectBoard.filter((p) => p.id !== btn.dataset.project);
      saveProjectBoard();
      renderProjectBoard();
    });
  });
}

function renderProjectBoard() {
  const wrap = document.getElementById("projectBoardList");
  if (projectBoard.length === 0) {
    wrap.innerHTML = `<p class="empty-note">No projects yet — click "New project" to start tracking one across departments.</p>`;
    return;
  }
  wrap.innerHTML = projectBoard.map(renderProjectCard).join("");
  wireProjectCardEvents(wrap);
}

function openProjectModal() {
  document.getElementById("projectNameInput").value = "";
  document.getElementById("projectOwnerInput").value = "";
  document.getElementById("projectTargetInput").value = "";
  const picker = document.getElementById("projectDeptPicker");
  picker.innerHTML = allDepartments()
    .map(
      (d) => `
      <label class="project-dept-check">
        <input type="checkbox" value="${d.key}" checked />
        <span>${escapeHTML(d.name)}</span>
      </label>`
    )
    .join("");
  document.getElementById("projectModalOverlay").hidden = false;
  document.getElementById("projectNameInput").focus();
}
function closeProjectModal() {
  document.getElementById("projectModalOverlay").hidden = true;
}
document.getElementById("addProjectBtn").addEventListener("click", openProjectModal);
document.getElementById("projectCancelBtn").addEventListener("click", closeProjectModal);
document.getElementById("projectModalOverlay").addEventListener("click", (e) => {
  if (e.target.id === "projectModalOverlay") closeProjectModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !document.getElementById("projectModalOverlay").hidden) closeProjectModal();
});
document.getElementById("projectCreateBtn").addEventListener("click", () => {
  const name = document.getElementById("projectNameInput").value.trim();
  if (!name) {
    alert("Give the project a name.");
    return;
  }
  const owner = document.getElementById("projectOwnerInput").value.trim();
  const target = document.getElementById("projectTargetInput").value;
  const teams = Array.from(document.querySelectorAll("#projectDeptPicker input:checked")).map((c) => c.value);
  projectBoard.push({
    id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    owner,
    target,
    createdAt: localToday().toISOString().slice(0, 10),
    departments: teams.map((team) => ({ team, status: "no_status", stuck: false, comment: "", updatedAt: "" })),
  });
  saveProjectBoard();
  closeProjectModal();
  renderProjectBoard();
});

// Shares the team-reminder modal's markup/Send-via-WhatsApp flow (see
// REMINDER_META above), but keyed per project+department and persisted to
// localStorage instead of the server — this board has no backend yet, so
// there's no team-scope key in reminderNumbersCache to piggyback on.
function openProjectReminderModal(project, dept) {
  const key = `${project.id}::${dept.team}`;
  const deptLabel = departmentName(dept.team);
  reminderContext = { kind: "project", key };
  document.getElementById("reminderModalHeading").textContent = `Nudge ${deptLabel}`;
  document.getElementById("reminderMessage").value =
    `Reminder: please update your status/comment for *${deptLabel}* on project *${project.name}* in the Task Tracker.`;
  document.getElementById("reminderNumber1").value = getProjectReminderNumber(key);
  document.getElementById("reminderModalOverlay").hidden = false;
}

// ---- View switch (Dashboard / Project Board) ----
let currentView = "dashboard"; // "dashboard" | "projects"
document.querySelectorAll("#viewSwitch .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const view = btn.dataset.view;
    if (view === currentView) return;
    currentView = view;
    document.querySelectorAll("#viewSwitch .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    document.getElementById("dashboardView").hidden = view !== "dashboard";
    document.getElementById("projectBoardPanel").hidden = view !== "projects";
    if (view === "projects") renderProjectBoard();
  });
});

// ---- Task list filters ----
document.getElementById("taskSearch").addEventListener("input", (e) => {
  taskSearchText = e.target.value;
  renderTaskListTable();
});
document.getElementById("taskOwnerSelect").addEventListener("change", (e) => {
  // Adds to the active set rather than replacing it — picking "Chinmay"
  // then "Aditi" stacks both. Once a filter narrows the table, every other
  // person's row (and their in-row badge) drops out of view, so the
  // dropdown is the only way left to add a second name — it has to keep
  // offering every name, not just ones still visible in the filtered list.
  // Resets to the placeholder immediately after so it's ready for the next
  // pick instead of visually "sticking" on one name while representing a
  // multi-name set.
  if (e.target.value) {
    taskOwnerFilters.add(e.target.value);
    e.target.value = "";
    renderTaskListTable();
  }
});
// Toggle one name in/out of the active owner filter set — used by both the
// clickable name badges in the Assigned To column and the removable chips
// above the table. Module-scope (not just used inline) so both call it.
function toggleOwnerFilter(name) {
  if (taskOwnerFilters.has(name)) taskOwnerFilters.delete(name);
  else taskOwnerFilters.add(name);
  renderTaskListTable();
}

// A persistent record of the active owner filters, shown above the table so
// it survives the list narrowing down to rows that no longer include every
// selected person's own badge — without this, there'd be no visible way to
// remove (or even see) a filter for someone whose rows got filtered out by
// a different active filter.
function renderOwnerFilterChips() {
  const el = document.getElementById("ownerFilterChips");
  if (!el) return;
  if (taskOwnerFilters.size === 0) {
    el.hidden = true;
    el.innerHTML = "";
    return;
  }
  el.hidden = false;
  el.innerHTML =
    `<span class="owner-filter-chips-label">Filtered by:</span>` +
    [...taskOwnerFilters]
      .map(
        (name) =>
          `<button type="button" class="owner-badge active" data-owner-name="${escapeHTML(name)}">${escapeHTML(name)} ×</button>`
      )
      .join("") +
    `<button type="button" class="link-btn" id="clearOwnerFiltersBtn">Clear</button>`;
  el.querySelectorAll(".owner-badge").forEach((btn) => {
    btn.addEventListener("click", () => toggleOwnerFilter(btn.dataset.ownerName));
  });
  const clearBtn = document.getElementById("clearOwnerFiltersBtn");
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      taskOwnerFilters.clear();
      renderTaskListTable();
    });
  }
}
document.getElementById("taskStatusSelect").addEventListener("change", (e) => {
  taskStatusFilter = e.target.value;
  renderTaskListTable();
});

// ---- Auto-refresh ----
let liveEnabled = true;
let livePollId = null;

const LIVE_POLL_MS = 10 * 60 * 1000; // was 5 min, then 30s before that — each drop was to ease load on the Apps Script sources, which rate-limit under concurrent/frequent requests and intermittently return empty data when tripped

function startLivePolling() {
  if (livePollId) return;
  livePollId = setInterval(() => {
    loadData().then(silentRefresh).catch((err) => console.error("Auto-refresh failed:", err));
  }, LIVE_POLL_MS);
}
function stopLivePolling() {
  clearInterval(livePollId);
  livePollId = null;
}

document.getElementById("liveToggle").addEventListener("click", () => {
  liveEnabled = !liveEnabled;
  const toggle = document.getElementById("liveToggle");
  toggle.classList.toggle("active", liveEnabled);
  document.getElementById("liveLabel").textContent = liveEnabled ? "Live" : "Paused";
  toggle.title = liveEnabled ? "Auto-refreshes every 10 min — click to pause" : "Auto-refresh paused — click to resume";
  if (liveEnabled) startLivePolling();
  else stopLivePolling();
});
startLivePolling();

// Theme is a three-state idea stored as two: no saved value means "follow
// the OS" (the initial state, applied by the inline script in index.html),
// and clicking pins an explicit choice from then on. The chart re-renders
// because its fills and label colours are resolved from CSS variables at
// draw time, not live-bound like the DOM is.
function currentTheme() {
  const pinned = document.documentElement.getAttribute("data-theme");
  if (pinned === "light" || pinned === "dark") return pinned;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

document.getElementById("themeToggle").addEventListener("click", () => {
  const next = currentTheme() === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try {
    localStorage.setItem("theme", next);
  } catch (e) {
    // Private mode / blocked storage: the theme still applies for this
    // session, it just won't be remembered on the next load.
  }
  const btn = document.getElementById("themeToggle");
  btn.title = next === "dark" ? "Switch to light theme" : "Switch to dark theme";
  if (currentData) renderSeriesChart(scopedView(currentData).series);
});

window.addEventListener("resize", () => {
  if (currentData) renderSeriesChart(scopedView(currentData).series);
  const activeBtn = document.querySelector(".tab-btn.active");
  if (activeBtn) moveTabIndicator(activeBtn);
});

function hideLoadingOverlay() {
  const el = document.getElementById("loadingOverlay");
  if (!el) return;
  el.classList.add("loading-overlay-hidden");
  setTimeout(() => { el.hidden = true; }, 300);
}

loadData()
  .then((data) => {
    render(data);
    hideLoadingOverlay();
  })
  .catch((err) => {
    document.getElementById("app").innerHTML = `<p style="padding:40px;color:#e34948">Failed to load dashboard: ${err.message}</p>`;
    hideLoadingOverlay();
  });
loadReminderNumbersFromServer(); // independent of the dashboard data load above — reminder numbers aren't part of it

document.getElementById("logoutBtn")?.addEventListener("click", async () => {
  try {
    await fetch("/api/logout", { method: "POST" });
  } catch {
    // ignore — redirecting below either way
  }
  window.location.href = "/login.html";
});

// "Saturday, 10 October · Week 41" under the page title (ISO week number).
function renderHeaderDate() {
  const el = document.getElementById("headerDate");
  if (!el) return;
  const now = new Date();
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const isoDay = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - isoDay);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / 86400000 + 1) / 7);
  el.textContent = `${now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })} · Week ${week}`;
}
renderHeaderDate();

// Scroll reveal: the first time a .panel / .overview crosses into view it
// gets .is-visible (see .scroll-reveal in styles.css), then stops being
// watched. Re-run whenever a full render adds new top-level sections.
let scrollRevealObserver = null;
function initScrollReveal() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!scrollRevealObserver) {
    scrollRevealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-visible");
          scrollRevealObserver.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );
  }
  document.querySelectorAll(".overview, .panel").forEach((el) => {
    if (el.classList.contains("scroll-reveal") || el.classList.contains("is-visible")) return;
    el.classList.add("scroll-reveal");
    scrollRevealObserver.observe(el);
  });
}
document.addEventListener("DOMContentLoaded", initScrollReveal);
if (document.readyState !== "loading") initScrollReveal();
