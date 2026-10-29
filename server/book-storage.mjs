export const STORAGE_BYTES = 100 * 1024 * 1024;
export const MAX_BOOK_BYTES = 50 * 1024 * 1024;
const quotaId = "pdf-storage";

export async function storageQuota(db) {
  const quota = db.collection("book_storage");
  if (!await quota.findOne({ _id: quotaId })) {
    const books = await db.collection("book_slots").find({ status: { $in: ["ready", "uploading", "deleting"] } }).toArray();
    const allocations = books.map(book => ({ bookId: book.bookId, size: book.size, expiresAt: book.expiresAt ?? 0 }));
    try {
      await quota.updateOne({ _id: quotaId }, { $setOnInsert: { usedBytes: allocations.reduce((sum, book) => sum + book.size, 0), allocations } }, { upsert: true });
    } catch (error) { if (error.code !== 11000) throw error; }
  }
  return quota;
}

export async function releaseStorage(db, book) {
  await db.collection("book_storage").updateOne(
    { _id: quotaId, allocations: { $elemMatch: { bookId: book.bookId, size: book.size } } },
    { $inc: { usedBytes: -book.size }, $pull: { allocations: { bookId: book.bookId } } },
  );
}

export async function reserveStorage(db, bookId, size, expiresAt) {
  const quota = await storageQuota(db);
  // Recover reservations left behind if a process stopped before metadata was saved.
  const current = await quota.findOne({ _id: quotaId });
  for (const allocation of current.allocations) {
    if (allocation.expiresAt && allocation.expiresAt < Date.now()) {
      const book = await db.collection("book_slots").findOne({ bookId: allocation.bookId, status: { $in: ["ready", "uploading", "deleting"] } });
      if (!book) await releaseStorage(db, allocation);
    }
  }
  // One atomic document update counts ready PDFs and concurrent uploads together.
  return quota.findOneAndUpdate(
    { _id: quotaId, "allocations.bookId": { $ne: bookId }, usedBytes: { $lte: STORAGE_BYTES - size } },
    { $inc: { usedBytes: size }, $push: { allocations: { bookId, size, expiresAt } } },
    { returnDocument: "after" },
  );
}
