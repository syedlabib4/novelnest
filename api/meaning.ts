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
      MISTRAL_API_KEY: process.env.MISTRAL_API_KEY, MISTRAL_MODEL: process.env.MISTRAL_MODEL, MISTRAL_ENABLED: process.env.MISTRAL_ENABLED,
      CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN, CLOUDFLARE_MODEL: process.env.CLOUDFLARE_MODEL, CLOUDFLARE_ENABLED: process.env.CLOUDFLARE_ENABLED,
    });
  },
};
