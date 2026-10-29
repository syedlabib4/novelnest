import { database } from "./database.mjs";
import { checkOrigin, bodyJson, HttpError, json } from "./http.mjs";

export async function handleProgress(request, env = process.env, getDatabase = database) {
  try {
    checkOrigin(request);
    if (!env.MONGODB_URI) return json({ configured: false, error: "Cloud progress is not configured." }, 503);
    if (request.method !== "POST") throw new HttpError(405, "Use POST to sync reading progress.");
    const input = await bodyJson(request, 250000);
    if (!input || typeof input.deviceId !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(input.deviceId) || !input.days || typeof input.days !== "object" || Array.isArray(input.days) || Object.keys(input.days).length > 3660 || !Array.isArray(input.positions) || input.positions.length > 2000) throw new HttpError(400, "Invalid reading progress.");
    const entries = Object.entries(input.days);
    for (const [day, value] of entries) if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(value) || value < 0 || value > 86400000) throw new HttpError(400, "Invalid reading time.");
    for (const p of input.positions) if (!p || typeof p.id !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(p.id) || !Number.isInteger(p.page) || p.page < 1 || !Number.isFinite(p.scroll) || p.scroll < 0 || !Number.isFinite(p.updatedAt) || p.updatedAt < 1 || p.updatedAt > Date.now() + 300000) throw new HttpError(400, "Invalid reading position.");
    const db = await getDatabase(env), time = db.collection("reading_time"), books = db.collection("book_slots");
    // Cumulative device/day counters make retries and offline replays idempotent.
    if (entries.length) await time.bulkWrite(entries.map(([day, milliseconds]) => ({ updateOne: { filter: { _id: `${input.deviceId}:${day}` }, update: { $setOnInsert: { day }, $max: { milliseconds } }, upsert: true } })));
    for (const p of input.positions) await books.updateOne({ bookId: p.id, status: "ready", pageCount: { $gte: p.page }, $or: [{ "progress.updatedAt": { $lt: p.updatedAt } }, { progress: { $exists: false } }] }, { $set: { progress: { page: p.page, scroll: p.scroll, updatedAt: p.updatedAt } } });
    const totals = await time.aggregate([{ $group: { _id: "$day", milliseconds: { $sum: "$milliseconds" } } }]).toArray();
    const positions = await books.find({ status: "ready", progress: { $exists: true } }, { projection: { bookId: 1, progress: 1 } }).toArray();
    return json({ days: Object.fromEntries(totals.map(item => [item._id, item.milliseconds])), positions: positions.map(book => ({ id: book.bookId, ...book.progress })) });
  } catch (error) { return json({ error: error instanceof HttpError ? error.message : "Cloud progress could not sync. Your reading is saved on this device; retry when connected." }, error instanceof HttpError ? error.status : 503); }
}
