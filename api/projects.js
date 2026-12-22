import { loadProjectBoard, saveProject, removeProject } from "../lib/projectBoard.js";
import { requireSession } from "../lib/session.js";

// Reading the board stays unauthenticated, same reasoning as api/tasks.js —
// it's just another view of the same task data. Creating/editing/deleting a
// project also rewrites the Project dropdown in the teams' sheets, so that
// part stays session-gated, same as api/report.js's POST.
export default async function handler(req, res) {
  if (req.method === "GET") {
    try {
      res.status(200).json(await loadProjectBoard());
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
      res.status(200).json(await saveProject({ name, owner: req.body.owner, target: req.body.target, teams: req.body.teams }));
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
      res.status(200).json(await removeProject(key));
    } catch (err) {
      console.error("[projects] delete failed:", err);
      res.status(500).json({ error: err.message });
    }
    return;
  }

  res.status(405).json({ error: "Method not allowed" });
}
