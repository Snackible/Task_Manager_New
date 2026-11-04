import { fetchSheetRows } from "../lib/sheetsClient.js";
import { verifyPin } from "../lib/pinVault.js";
import { setSessionCookie } from "../lib/session.js";

const USERS_TAB = "Users";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const usersSheetId = process.env.USERS_SHEET_ID;
  if (!usersSheetId) {
    res.status(500).json({ error: "Login isn't configured (USERS_SHEET_ID missing)" });
    return;
  }
  if (!process.env.SESSION_SECRET) {
    res.status(500).json({ error: "Login isn't configured (SESSION_SECRET missing)" });
    return;
  }

  const { username, password } = req.body || {};
  if (!username || !password) {
    res.status(400).json({ error: "Username and PIN required" });
    return;
  }

  try {
    const rows = await fetchSheetRows({ sheetId: usersSheetId, tab: USERS_TAB });
    if (!rows) {
      res.status(500).json({ error: "Couldn't read the Users sheet" });
      return;
    }

    const typed = String(username).trim().toLowerCase();
    const row = rows.find((r) => String(r.username ?? "").trim().toLowerCase() === typed);
    const ok = row ? await verifyPin(password, row.password) : false;
    if (!ok) {
      res.status(401).json({ error: "Invalid username or PIN" });
      return;
    }

    const user = {
      username: row.username,
      role: row.role || "",
      accountId: row.account_id || "",
      displayName: row.display_name || row.username,
    };
    setSessionCookie(req, res, user);
    res.status(200).json({ ok: true, user });
  } catch (err) {
    console.error("[login] failed:", err);
    res.status(500).json({ error: err.message });
  }
}
