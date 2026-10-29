import { MongoClient } from "mongodb";

let connection;
export async function database(env = process.env) {
  if (!env.MONGODB_URI) throw new Error("Database is not configured.");
  if (!connection) {
    const client = new MongoClient(env.MONGODB_URI, { maxPoolSize: 5, serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000 });
    connection = client.connect().then(async () => {
      const db = client.db(env.MONGODB_DB || "novelnest");
      await Promise.all([
        db.collection("book_slots").createIndex({ bookId: 1 }, { unique: true, sparse: true }),
        db.collection("book_parts").createIndex({ bookId: 1, number: 1 }, { unique: true }),
        db.collection("book_pages").createIndex({ bookId: 1, number: 1 }, { unique: true }),
        db.collection("book_pages").createIndex({ bookId: 1, terms: 1, number: 1 }),
      ]);
      return db;
    }).catch(async error => { connection = undefined; await client.close(); throw error; });
  }
  return connection;
}
