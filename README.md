# NovelNest

A full-width, vertically scrolling PDF reader for Aisha, with a private 100 MB cloud shelf and a Gemini book companion. The library uses a compact responsive home page: NovelNest branding and Settings, Welcome back, a prominent Continue reading card, a slim three-column timer, then Your books with Add PDF and truthful cloud-sync status. Cached PDFs provide first-page cover thumbnails; cloud-only books use typographic placeholder covers. The tab title is NovelNest — Read Freely, with a matching modern open-book app icon. The PDF starts at the top of the reader window and ends without extra space below the final page. Small corner controls open Settings and book chat; a page indicator remains available, and the chat button simply says Ask. There is no vocabulary notebook, Focus mode, Previous/Next navigation, bookmark/highlight toolbar, promotional how-to section, install/help links, offline dictionary promotion or Roman Urdu controls. Settings offers Warm paper, Baby pink, Nightfall and Jet black themes.

## Run locally

Use Node 24 and npm:

~~~sh
npm ci
npm run build
npm start
~~~

Open http://127.0.0.1:3000. The preview serves the static frontend and native-equivalent API handlers. Next dev serves the frontend only; use the production preview for Atlas and AI calls.

Copy .env.example to ignored .env.local and configure server-only MONGODB_URI, optional MONGODB_DB (defaults to novelnest), GEMINI_API_KEY and optional GEMINI_MODEL. Add the optional server-only GROQ_API_KEY (and GROQ_MODEL, default openai/gpt-oss-120b) for the single-account backup. OPENROUTER_API_KEY enables a third provider; OPENROUTER_MODEL defaults to nvidia/nemotron-3.5-super-vl:free. The existing Gemini model setting is reused. Never use NEXT_PUBLIC_ for credentials. Rotate any database password shared in chat and replace the MONGODB_URI secret on Vercel afterwards.

For a UI-only preview without writing to Atlas:

~~~sh
node scripts/preview.mjs --local-only
~~~

Without a configured Atlas URI, the local preview retains the offline-only library as a development fallback. Production uses the configured cloud shelf. Live Gemini answers require a server-side key; a UI preview alone does not verify provider credentials.

## Upload and delete books

The private cloud shelf allows any number of books within a shared 100 MiB PDF upload allowance. Each PDF can be up to 50 MiB, 10,000 pages and eight million extracted text characters. Import extracts text locally and then uploads the PDF in one-MiB requests plus bounded batches of text pages. This avoids sending a large PDF in a single serverless request. MongoDB collections book_slots, book_parts and book_pages hold metadata, PDF parts and text respectively.

An atomic byte reservation in book_storage enforces the shared allowance for ready books and uploads in progress. Existing book metadata is migrated into the allowance automatically; deleting a book releases its reserved bytes. This cap covers original PDF bytes, not extracted text, indexes or MongoDB overhead. A book is listed only when every expected PDF part and text page has arrived. Incomplete uploads are cancelled/cleaned up, and expired reservations can be recovered. Deleting a cloud book removes its metadata, PDF parts and text; it also removes this browser's cached book, local progress and chat history. Other browsers may retain previously downloaded offline copies until removed there.

Cloud books appear on the library shelf when connected. Opening an uncached book downloads it into IndexedDB for offline reading. Existing local books remain available; using chat with an old local book uploads that book when cloud storage is available. Reading time and newer per-book positions sync through /api/progress to MongoDB for this one shared user. Clearing local data does not delete cloud books; remove those individually from the shelf.

Atlas credentials are used only by server modules. The database user needs read/write and index-creation permissions on the selected database. Atlas Network Access must allow the actual hosting environment to connect. Existing hosting access protection is preserved. This is one private shared shelf, not a multi-account tenancy system.

## Shared progress and offline recovery

All devices use one shared reading history, with Asia/Karachi day/week/month boundaries. Each browser keeps its original local counters; MongoDB merges monotonic device/day contributions with atomic maximum updates, so replaying an upload does not add the same history twice. Online sync runs about every five seconds and on focus/reconnection. Cached totals include unsynced local reading while offline. Reopen the original browser online once to import pre-existing history; closed browsers cannot export their local history remotely. If several devices actively read at the same time, their measured reading time is combined.

Per-book positions carry timestamps; older offline positions cannot overwrite newer positions. Newly opened cloud books download their latest metadata and PDF into IndexedDB. Library cloud errors are visible with Retry, and saved local books remain accessible. Legacy local-only books are uploaded automatically when the cloud becomes available; Sync local books also provides an explicit retry. Copies previously downloaded from a cloud book that was deleted elsewhere are not automatically reuploaded. New imports during offline operation or a temporary database outage are saved locally, marked pending, and retried on reconnection and periodically. Permanent validation errors and the 100 MiB cloud capacity limit remain explicit errors. A fresh device needs an initial connection to obtain books it has never downloaded. Clearing browser storage can remove unsynced books/history, so keep original PDFs.

## Read vertically

VerticalBook opens one shared PDF.js document. Page placeholders preserve the continuous layout while canvases/text layers are rendered only near the viewport. Scrolling updates the current page and saves a page-relative offset; reopening restores that position. The page indicator can jump to a page or PDF table-of-contents entry. The floating zoom controls have been removed; existing saved magnification is preserved.

The original PDF layout, images and fonts are preserved. Desktop pages extend to the viewport edges. Settings and chat float over the book instead of shrinking its width. Ctrl+F toggles browser fullscreen while reading, replacing Find on the reader page; Escape also exits fullscreen. Browser Back returns to the library.

Settings, Ask and the page counter fade after three seconds of inactivity and return on pointer movement, a tap or keyboard input. Dialogs, chat, active selection, control hover and keyboard focus keep them available. The reading atmosphere and three option checkboxes are hidden; atmosphere is off, while smooth transitions, online lookup and AI assistance are enabled. Settings also provides independent PDF page colours: Original white, Warm ivory and Dark (jet black). Colour filters affect only the displayed PDF (including pictures), preserve text selection and page dimensions, and are saved on this device.

Tap a native PDF word for its offline meaning, or hold to select/copy text and request an explanation. Scans offer optional on-device English OCR; first use needs the recognition assets to download. OCR word positions and text are cached locally. Recognized text on cloud books is sent to the cloud text store when connected so chat can use it. A question also retries synchronization of recognized text on the current page.

Mouse and trackpad selection use native browser dragging without a timed word hold interrupting the range. Touch holds retain draggable selection handles. The selection toolbar appears after a desktop drag ends. Selected paragraphs offer Summarize paragraph or Summarize paragraphs, with readable sections for the plain-English summary, connected key ideas and difficult wording. Paragraph boundaries are preserved, only the selected excerpt is sent, and saved concept summaries are available offline.

## Book chat

A small top-right chat button opens an overlay sidebar. Type questions or use prompts for a summary, key characters/people, themes, arguments or difficult passages. Follow-up questions include recent conversation history. Answers are grounded in the selected book's readable text and request PDF page citations; clicking a citation scrolls to that page. Replies render safe Markdown headings, bold text, lists, quotes and code, with compact clickable page citations including ranges. New replies open at their beginning; saved replies get the same formatting offline.

An optional spoiler switch restricts supplied text to the current page and earlier. Focused questions rank the current/adjacent pages and matching passages, selecting up to eight pages within 18,000 characters. Broad summaries use distributed and relevant excerpts, including the ending, within 60,000 characters. Backups use 10,000 characters. Selected-passage coverage is disclosed; missing scanned text is never silently invented. Recognize scanned pages first if needed.

Chat streams visible text from Gemini or the backup providers as it arrives. Cancelling or interrupting a reply does not save a partial answer or splice in another provider's answer. Replies default to about 150–250 words or fewer; More detail requests a fuller explanation. The primary receives at most six recent messages with per-message bounds, while backups receive four. Successful repeated answers are cached for ten minutes (at most 80 entries) using the book, supplied passages, question/follow-up context and spoiler boundary. Cached answers still require the book to exist on the cloud shelf.

Providers reporting 429 are skipped until Retry-After, or sixty seconds if absent. Answer caches and cooldowns are bounded, process-local optimizations: cold starts and separate server instances may make fresh calls. They do not pool account quotas. Periodic cloud requests pause in hidden tabs and refresh when visible again, while local reading-time recording remains intact. Safe server metrics record provider, first-text milliseconds, total milliseconds, cache hits and failure status; they never log prompts, book text, answers or credentials. These optimizations reduce work and improve perceived speed without guaranteeing provider response times.

Chat calls are explicit and require connectivity and enabled online/Gemini settings. The selected book's text and recent messages are sent to Gemini for those questions. Chat history is saved in this browser and remains readable offline; new answers need a connection. AI can be wrong, and selected-passage coverage is not a complete-book guarantee. The server bounds inputs, sanitizes errors and applies a best-effort per-instance request limit. Free tiers do not guarantee continuous availability. This does not replace hosting authentication or a distributed public-service quota.

## AI backup

Gemini remains primary, followed by Groq, OpenRouter free models, enabled Mistral and enabled Cloudflare Workers AI, for all three AI routes. Word definitions (including simple word help), sentence/paragraph/selection explanations and book chat automatically try one Groq account if Gemini is unavailable, rate limited, times out or produces an invalid response. OpenRouter is tried only if the earlier services cannot answer. Valid not-found results and the app's own request limits do not trigger extra provider calls. Cancelling a request prevents failover. This is a single-account backup, not a multi-account quota pool. OpenRouter accepts only free model IDs and sends a zero-price ceiling for prompt, completion and per-request pricing. No code enables billing or paid inference. Gemini and Groq accounts must remain on their free plans; creating a key alone does not establish the account billing tier.

The shared portable handler uses OpenAI-compatible Groq/OpenRouter endpoints and strict JSON schemas for definitions and excerpts. Its key is read only by server functions. Provider names are returned accurately, and Groq definitions/explanations remain available through the existing offline caches. The reader's AI assistance setting controls both providers.

Book chat uses at most 10,000 characters of relevant/distributed book passages and bounded recent conversation on either backup, preserving PDF page labels and the selected spoiler boundary. Large books are explicitly marked as selected-passage coverage; the backup cannot guarantee complete-book summaries. Mistral requires MISTRAL_ENABLED=true and a confirmed Free-mode account; Cloudflare requires CLOUDFLARE_ENABLED=true and a confirmed Workers Free account. Credentials are server-only, and neither integration changes billing settings. Cloudflare uses the normal Workers AI endpoint and an allowlist of small models supported by its free allocation, without AI Gateway billing. Mistral authenticated successfully but returned 429 during live generation verification; the chain continues to Cloudflare while it is unavailable. All providers still enforce their own request and token limits. If all are unavailable, the UI gives a friendly retry message instead of raw provider/account errors.

## Offline dictionary and privacy

The bundled English dictionary has 199,817 entries from WordNet 3.1 and supplemental Webster data, plus original simplified additions. Twenty-seven shards are SHA-256 checked and stored in IndexedDB separately from the service-worker shell cache. Interrupted installation resumes. Word taps perform local lookup first. Search online requests Free Dictionary API and optionally Gemini only after an explicit action; successful definitions and explanations are cached.

The library/notebook navigation was removed. Historical local vocabulary/custom records are not destructively purged during this UI update; legacy database migration still preserves them. Local reader data, recognized text and chat can be lost through browser storage eviction or clearing. Keep the original PDFs as backups. WordNet and Webster source licenses remain in public/dictionary.

## Build and deployment

The private GitHub source is https://github.com/syedlabib4/novelnest. The Vercel project is novelnest under syedlabib4s-projects, and production is https://novelnest-coral.vercel.app/.

Next.js produces a static export in out/. Native Vercel functions provide:

- /api/progress: shared reading-time counters and per-book positions.
- /api/books: list/start/complete uploads, bounded PDF/text parts, download, OCR-text updates and deletion.
- /api/chat: selected-book Gemini questions with page evidence and spoiler limits.
- /api/meaning and /api/context: existing word and excerpt explanations.

Vercel uses Node 24, the Other preset, npm ci and npm run build. Set MONGODB_URI, GEMINI_API_KEY, GROQ_API_KEY and OPENROUTER_API_KEY, optional MISTRAL_API_KEY and CLOUDFLARE_API_TOKEN as Production secrets. MONGODB_DB, GEMINI_MODEL, GROQ_MODEL and OPENROUTER_MODEL are non-secret server configuration. New environment values apply to subsequent deployments; no credentials belong in Git or frontend code. Vercel Git integration builds pushes to main.

prepare-assets copies local PDF/OCR resources, generates app icons and creates the sample PDF. build-offline hashes the exported shell and generates sw.js. Navigation is network-first with offline fallback; known runtime assets are cached, dictionary shards live in IndexedDB, and OCR assets cache on demand. The sample PDF contains generated metadata, so rebuilding can change its bytes without source edits.

The alternative Sites Worker artifact still supports the original dictionary/context endpoints; the Atlas shelf and book-chat server modules require the native Node/Vercel deployment or scripts/preview.mjs. Do not publish the static frontend alone and expect cloud APIs to run.

## Verification

Background book work is persisted in IndexedDB (book-jobs-v1): completed binary parts, retry attempts and exponential retry times survive reloads. Web Locks serialize work across tabs, with a renewed IndexedDB lease fallback. Deletion first writes a local marker and broadcasts cancellation; a durable server deletion record rejects stale uploads, and queued deletes retry after connectivity returns. Routine saving stays quiet. Small library labels distinguish Offline ready, Downloading, Download paused and Online only.

Local search builds a reusable, revisioned trigram index in a worker and saves it in IndexedDB. OCR/text updates invalidate its revision. Two worker indexes are retained in memory; very large indexes fall back to worker-based searching of pre-normalized cached text. Recently rendered pages use an LRU canvas cache (three entries, up to 48 MiB per live PDF document). Fast scrolling uses reduced resolution for newly rendered pages, sharpening when scrolling stops. Dictionary installation starts at idle or on an explicit word lookup; individual dictionary shards can load on demand, OCR remains on demand, and off-screen covers wait until near the viewport.

Local performance-v1 records are limited to 100 allowlisted timing/count records: book opening, uploads, scroll frame stalls, search preparation and chat first text/total time. They contain no book IDs, book text, questions, answers, credentials or error messages, and are not sent to an analytics service. The redesigned Reading companion offers This page/Whole book scope and quick actions for page explanation, spoiler protection and characters. Page-only requests exclude other pages and incompatible conversation history. No quiz or Show example action is included.

The reader opens local imports after extracting only the first page. Remaining text is indexed in the background and search/chat wait for indexing when necessary. IndexedDB version 3 adds a lightweight bookSummaries store, migrated atomically from earlier libraries; PDF blobs remain in books. Progress and sync flags are read from summaries. Library/reader navigation uses the client router so ongoing work survives route changes. Routine background-save notices are suppressed; actionable capacity errors remain visible.

One AppProvider coordinator polls progress every ten seconds while visible, sending changed positions and day counters. Unchanged progress polls are skipped for up to thirty seconds; focus/online refresh immediately. Shelf refresh runs separately. Uploads/downloads transfer at most three binary parts concurrently. Authenticated upload-status requests allow retries to skip already stored binary parts; text is refreshed to preserve edits. A cloud-only PDF opens through a private same-origin byte-range endpoint before a complete offline copy is cached. Search waits for its complete cached text. Closing the app may interrupt background work; later visits retry it.

Newly uploaded and OCR-updated pages include indexed search terms. Focused chat queries fetch nearby and matching pages; broad queries combine matching and distributed pages. Existing cloud books are indexed on their first compatible full-boundary query. Spoiler filters apply to every retrieval query. Provider health and successful timing samples influence routing for five minutes within a warm instance; unavailable providers cool down and generation has a forty-second overall budget. These changes do not enable paid models or guarantee a particular latency.

~~~sh
npm run typecheck
npm run build
npm run test:unit
npx playwright test
~~~

Browser tests use installed Google Chrome and a local-only preview, with mocked cloud/provider HTTP responses. Run them against a --local-only preview so tests cannot populate a real shelf. The optional npm run test:cloud integration check uses ignored .env.local, requires an empty shelf, creates temporary sample records, verifies binary download/text/limit behavior, and removes only those temporary records. It never deletes existing user books.
