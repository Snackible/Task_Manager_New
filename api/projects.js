import { getProjectBoardFromSheets, mergeProjectBoard, normalizeProjectKey } from "../lib/projectBoard.js";
import { loadAllProjectMeta, saveProjectMeta, deleteProjectMeta } from "../lib/projectMetaStore.js";
import { requireSession } from "../lib/session.js";

// Reading the board stays unauthenticated, same reasoning as api/tasks.js —
// it's just another view of the same task data. Creating/editing/deleting a
// project's metadata (owner/target date) is a real write, so that part
// stays session-gated, same as api/report.js's POST.
export default async function handler(req, res) {
  if (req.method === "GET") {
    try {
      const [sheetProjects, meta] = await Promise.all([getProjectBoardFromSheets(), loadAllProjectMeta()]);
      res.status(200).json({ projects: mergeProjectBoard(sheetProjects, meta) });
    } catch (err) {
      console.error("[projects] load failed:", err);
      res.status(500).json({ error: err.message });
    }
    return;
  }

  if (!requireSession(req, res)) return;

  if (req.method === "POST") {
    try {
      const name = ((req.body && req.body.name) || "").toString().trim();
      if (!name) {
        res.status(400).json({ error: "Body must include name" });
        return;
      }
      const key = normalizeProjectKey(name);
      const meta = await saveProjectMeta(key, {
        name,
        owner: req.body.owner,
        target: req.body.target,
      });
      const sheetProjects = await getProjectBoardFromSheets();
      res.status(200).json({ projects: mergeProjectBoard(sheetProjects, meta) });
    } catch (err) {
      console.error("[projects] save failed:", err);
      res.status(500).json({ error: err.message });
    }
    return;
  }

  if (req.method === "DELETE") {
    try {
      const key = req.query && req.query.key;
      if (!key) {
        res.status(400).json({ error: "Query must include key" });
        return;
      }
      const meta = await deleteProjectMeta(key);
      const sheetProjects = await getProjectBoardFromSheets();
      res.status(200).json({ projects: mergeProjectBoard(sheetProjects, meta) });
    } catch (err) {
      console.error("[projects] delete failed:", err);
      res.status(500).json({ error: err.message });
    }
    return;
  }

  res.status(405).json({ error: "Method not allowed" });
}
