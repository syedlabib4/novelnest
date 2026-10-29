import { explainContext } from "../hosting-worker/index.js";

// This Next.js app is statically exported; native Vercel functions provide its
// server routes without putting provider credentials in the offline frontend.
export default {
  fetch(request: Request) {
    return explainContext(request, { GEMINI_API_KEY: process.env.GEMINI_API_KEY, GEMINI_MODEL: process.env.GEMINI_MODEL, GROQ_API_KEY: process.env.GROQ_API_KEY, GROQ_MODEL: process.env.GROQ_MODEL, OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY, OPENROUTER_MODEL: process.env.OPENROUTER_MODEL });
  },
};
