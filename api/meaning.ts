import { defineWord } from "../hosting-worker/index.js";

// Vercel's Node.js Web handler. Credentials are read only at runtime and never
// imported into the reader's client bundle.
export default {
  fetch(request: Request) {
    return defineWord(request, {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      GEMINI_MODEL: process.env.GEMINI_MODEL,
      GROQ_API_KEY: process.env.GROQ_API_KEY,
      GROQ_MODEL: process.env.GROQ_MODEL,
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
      OPENROUTER_MODEL: process.env.OPENROUTER_MODEL,
    });
  },
};
