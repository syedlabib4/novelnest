import { handleProgress } from "../server/progress.mjs";
export default { fetch: (request: Request) => handleProgress(request) };
