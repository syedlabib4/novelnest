import { handleChat } from "../server/chat.mjs";
export default { fetch: (request: Request) => handleChat(request) };
