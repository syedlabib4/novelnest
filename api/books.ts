import { handleBooks } from "../server/books.mjs";
export default { fetch: (request: Request) => handleBooks(request) };
