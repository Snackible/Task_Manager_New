// Persists the part of a project that doesn't live in any sheet — owner and
// target date — keyed by the same normalized project name buildProjectBoard
// groups rows under (see lib/projectBoard.js), so it attaches to whichever
// project that name resolves to regardless of case.
//
// Stored in MongoDB (see mongoClient.js), same pattern as reminderStore.js.
//
// Deleting a project's metadata here does NOT touch the underlying sheet
// rows — if any team still has rows tagged to that project name, it simply
// reappears on the next load with blank owner/target, same as a project
// that was never given metadata in the first place.
import { getDb } from "./mongoClient.js";

const COLLECTION = "projectMeta";

/** The full {key: {name, owner, target, teams, createdAt}} map, or {} if nothing's
 * been saved yet. */
export async function loadAllProjectMeta() {
  const col = (await getDb()).collection(COLLECTION);
  const docs = await col.find({}).toArray();
  const all = {};
  for (const doc of docs) {
    all[doc._id] = { name: doc.name, owner: doc.owner || "", target: doc.target || "", teams: doc.teams || [], createdAt: doc.createdAt || null };
  }
  return all;
}

/** Create/update one project's metadata — each project is its own document,
 * so saving "checkout revamp" can't clobber "ops migration". */
export async function saveProjectMeta(key, { name, owner, target, teams }) {
  const col = (await getDb()).collection(COLLECTION);
  const now = new Date().toISOString();
  await col.updateOne(
    { _id: key },
    { $set: { name, owner: owner || "", target: target || "", teams: teams || [] }, $setOnInsert: { createdAt: now } },
    { upsert: true }
  );
  return loadAllProjectMeta();
}

export async function deleteProjectMeta(key) {
  const col = (await getDb()).collection(COLLECTION);
  await col.deleteOne({ _id: key });
  return loadAllProjectMeta();
}
