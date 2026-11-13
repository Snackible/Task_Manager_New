import { getDashboardData } from "../lib/dashboardData.js";

// Deliberately unauthenticated — see INTEGRATION.md: the CEO dashboard reads
// this server-to-server with no way to add a credential on its end. Login
// still gates the AI report generation (api/report.js POST) and the app's
// own UI experience; this one stays open by design, not by oversight.
export default async function handler(req, res) {
  try {
    const { payload } = await getDashboardData();
    res.status(200).json(payload);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
}
