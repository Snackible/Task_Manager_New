import { requireSession } from "../lib/session.js";

export default async function handler(req, res) {
  const session = requireSession(req, res);
  if (!session) return;
  res.status(200).json({
    user: {
      username: session.username,
      role: session.role || "",
      displayName: session.displayName || session.username,
    },
  });
}
