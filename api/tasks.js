import { getDashboardData } from "../lib/dashboardData.js";
import { requireSession } from "../lib/session.js";

export default async function handler(req, res) {
  if (!requireSession(req, res)) return;
  try {
    const { payload } = await getDashboardData();
    res.status(200).json(payload);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
}
