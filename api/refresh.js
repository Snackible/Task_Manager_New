import { clearCache } from "../lib/dashboardData.js";
import { invalidateProjectBoardCache } from "../lib/projectBoard.js";

// Best-effort on Vercel: this only clears the cache of whichever function
// instance happens to handle this request. It does nothing for other warm
// instances that might be serving concurrent requests — there's no shared
// in-memory state across instances on serverless. Harmless either way: the
// 60s cache in dashboardData.js expires on its own regardless.
// Deliberately unauthenticated — see api/tasks.js for why.
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  clearCache();
  invalidateProjectBoardCache();
  res.status(204).end();
}
