# NovelNest

A quiet, mobile-first PDF novel reader. Keep multiple PDF novels, bookmark pages, highlight passages, and tap any word to see its definition beside the text, and save discoveries in a personal vocabulary notebook. PDF files, progress, custom meanings, and vocabulary stay in the browser. Lookup starts with **local dictionaries → cached online meanings**. If missing, a **Search online** button requests **Free Dictionary API → Gemini**, while keeping the reader open and showing the result in the same popup. No online lookup happens until a lookup button is pressed. Even when an offline definition exists, **Ask from Gemini** requests very easy English with an example, and **Explain in Roman Urdu** requests a Roman Urdu meaning. These actions share a cached bilingual AI result to avoid repeated requests; saved results can be reopened offline. Word lookups send only the selected word. Contextual explanation buttons send only the displayed sentence, paragraph, or selected lines after an explicit action; the entire PDF is never uploaded. Online access and the Gemini fallback have separate switches in Settings.

## Run it

Use Node.js **22.13+** (Node 24 LTS recommended) and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Development prepares the local PDF.js worker and resources automatically. The dictionary assets are already included; no API key or dictionary download command is required for offline reading. `npm run dev` previews the frontend; use the production preview below to run the Gemini endpoint locally.

To test the actual offline PWA, use a production build:

```sh
npm run build
npm start
```

`out/` is the static frontend. `dist/` packages it with a small server Worker for the Gemini endpoint. `npm start` runs both using a local Node preview server. `next start` is intentionally not used. Serve over HTTPS in production; service workers also work on `localhost`. Opening `index.html` with a `file://` URL will not work.

Gemini is optional. For a full local preview, copy `.env.example` to `.env.local` and set `GEMINI_API_KEY` there. Hosted credentials are configured as Sites runtime secrets, never in browser code, source files, or the deployment manifest. The hosted Site remains private; its access policy protects the shared Gemini key. Any future public deployment needs equivalent authentication and a distributed quota. The Worker also has a best-effort limit of 12 AI requests per minute per identity/IP per isolate; provider quotas still apply.

## Use it

1. Open NovelNest with an internet connection. Wait for **Ready for offline**. The app shell and 199,817 dictionary entries download separately; a progress indicator shows the dictionary installation. An older installed dictionary upgrades without removing your novel, bookmark, vocabulary, or custom meanings.
2. Choose a PDF, or try the included three-page opening excerpt from Jane Austen’s *Pride and Prejudice*. The sample is an actual PDF, processed through the same import path.
3. Tap a word in the reader. Its English meaning appears above the word where space permits; the card moves below when needed and stays inside the screen. If unavailable offline, choose **Search online** to retrieve a meaning in that same card, without navigation or a new tab. The button is disabled with an explanation when offline or when online access is disabled in Settings. Tap outside or press Escape to dismiss the card. A typed lookup is available for keyboard users.
4. Save a word, or add your own English/Roman Urdu meaning and note. Custom entries override dictionary entries. Roman Urdu comes from a few original examples, your custom meanings, and Gemini’s final fallback; it is not a full offline translation dataset. AI explanations are labeled and can be wrong. Successful online meanings are cached locally for future offline use, with dictionary attribution links retained.
5. Visit Vocabulary to search, edit, remove, or export **all** saved entries as JSON or CSV. Removing a notebook word preserves its custom dictionary meaning. CSV exports escape spreadsheet formula prefixes.
6. Adjust theme (Warm paper, Baby pink and white, or Nightfall), text size (16–30 px), line spacing, and typeface in Settings. Warm paper is the default, including for an old Daylight preference. The reader restores the page and scroll position when reopened. PDF bookmarks appear in the page navigation dialog when available. Tap a word for its meaning. Hold a word to select it, copy it, or extend the selection with browser handles. Both the original PDF and reflowed text preserve native selection, scrolling, and pinch zoom.

Each import adds a book to **All your stories** without replacing existing books. Each novel keeps its own PDF, extracted pages, page and scroll position, bookmarks, and highlights. Failed or cancelled imports leave the library untouched; the new book is saved in one IndexedDB transaction. Imports can be cancelled until the final save starts. Removing a book asks for confirmation, deletes only that book and its annotations, and preserves other books and the shared vocabulary.

Use **Bookmark page** to save or remove a page bookmark. Choose **Highlight passage**, tap the first word and then the last word on that page, select yellow/pink/green, and choose **Save highlight**. Reversed endpoints, multiple paragraphs, and overlapping highlights are supported. Tap **Cancel** or press Escape to leave highlighting without saving. Ordinary word taps open definitions; holds select native text for copying or extending a sentence. **Saved places** lists bookmarks and highlights for the current book; each entry jumps to its saved place and can be removed. All these features work offline.

IndexedDB version 2 atomically moves an existing single-book installation into the multi-book library, preserving the PDF, page text, reading position, dictionary, custom meanings, and vocabulary. This upgrade does not require re-uploading the book.

## Offline and installation

- `scripts/build-offline.mjs` inspects the exact production output and generates `out/sw.js`, including a content-hashed cache version. It preloads all three document routes, their JavaScript/CSS, PDF.js worker, CMaps, fonts/WASM, icons, and sample PDF. A failed installation deletes its partial cache. Activation removes old NovelNest shell caches.
- Navigations use ordinary document links so unvisited routes work offline without depending on a previously fetched React Server Component payload. Navigations prefer the network while connected (so app upgrades become available on reload), falling back to the installed shell when offline. Static assets are served from the versioned shell cache.
- **The dictionary is excluded from Cache Storage.** It has 26 letter shards plus a small irregular-forms asset, integrity-checked using SHA-256, downloaded sequentially, and saved in IndexedDB. Interrupted downloads resume from completed shards. Only three letter shards are retained in memory. A bundled manifest version triggers automatic upgrades, and reconnecting retries an incomplete upgrade. Offline lookups never call a server.
- Novels, extracted pages, bookmarks, highlights, vocabulary, cached Gemini help, and custom meanings are also stored in IndexedDB. Small reading preferences use localStorage. Storage persistence is requested after import; the browser may refuse it.
- On Android Chrome, use the browser menu → **Add to home screen / Install app**, or the in-app install button when Chrome offers it. On iPhone/iPad, use Safari → Share → **Add to Home Screen**. The browser decides when to offer installation; desktop/mobile browser capabilities differ.
- **Install does not equal offline-ready.** Wait for both the app shell and dictionary to finish. The PDF must also be saved on that device. First use requires connectivity.
- Clearing browser data, private browsing, low-storage eviction, or uninstalling can remove local data. Storage is separate for each browser and website origin; there is no cross-device sync. Export the notebook as a backup. Original PDFs remain wherever you selected them from; NovelNest does not modify them.
- Clear all data removes every novel, page text, progress, bookmarks, highlights, dictionary shards, vocabulary, cached AI results, custom meanings, and preferences. The app shell remains installed so the empty app can still open offline. Dictionary auto-download is disabled until you explicitly retry it. Clear your browser’s site data to remove the installed shell as well.
- A private Sites deployment may require hosting-level access checks when first opened. To share with your friend or install on her phone, host the static `out/` folder on an HTTPS origin she can access. Offline capability still depends on her browser permitting service workers for that origin.

## Dictionary source and license

The primary dictionary is **WordNet 3.1**, downloaded from its [official archive](https://wordnetcode.princeton.edu/wn3.1.dict.tar.gz). It contributes 147,145 unique entries, plus 5,372 usable irregular-form mappings. We retain the complete license embedded in the source data at [`public/dictionary/WORDNET-LICENSE.txt`](public/dictionary/WORDNET-LICENSE.txt). Senses follow the source index order, with parts of speech and multiple definitions preserved.

Supplemental entries come from [adambom/dictionary](https://github.com/adambom/dictionary), a JSON representation of Webster’s Unabridged Dictionary. The JSON derivative is licensed under **MIT**; the original plain text has separate Project Gutenberg terms. The complete source license, including Adam Savitzky’s copyright notice, is at [`public/dictionary/LICENSE.md`](public/dictionary/LICENSE.md). Both licenses are linked in How it works. Entries from each source are labeled separately. WordNet/base forms take priority over the historical supplement.

The combined dataset has **199,817 entries**, including phrases, technical vocabulary, and historical terms. No dictionary contains every word. There are still omissions, ambiguous senses, dated language, and source transcription errors. Lookup normalizes punctuation, case, typographic hyphens, apostrophes, and soft hyphens; it uses irregular forms, common endings, and compound variants. Suggested base forms are labeled, since a rule can be ambiguous. Original simplified English and Roman Urdu examples live in `lib/dictionary.ts`.

The optional [Free Dictionary API](https://dictionaryapi.dev) is called directly from the browser with no credentials or referrer. Only a missing selected word is transmitted. Successful results retain entry-specific source/license links, including in JSON/CSV exports. A 3.5-second timeout, 404s, network errors, and service limits fall through to Gemini when enabled. The API can be unavailable (a live check returned an upstream 522 during development); it is not a guarantee of complete coverage or uptime. It provides English definitions, not Roman Urdu.

The final fallback calls same-origin `POST /api/meaning`. The server keeps `GEMINI_API_KEY` secret, sends only the validated word to Gemini, requests structured English/Roman Urdu JSON, and rejects incomplete output. It uses the verified `gemini-3.5-flash-lite` model by default, configurable via `GEMINI_MODEL`. Quotas, timeout, invalid-key/model, and unknown-word responses give friendly errors and preserve the custom-meaning option. Provider errors and secrets are never relayed verbatim. There is no AI call when a local or cached entry exists. Both online sources can miss words; AI can invent or misunderstand meanings, so the app does not promise universal accuracy.

To obtain/update the dictionary assets at development time:

```sh
npm run dictionary:download-wordnet
npm run dictionary:import
# Or use an already downloaded WordNet archive and Webster JSON:
npm run dictionary:download-wordnet -- /absolute/path/to/wn3.1.dict.tar.gz
npm run dictionary:import -- /absolute/path/to/dictionary.json
```

The WordNet downloader extracts only known data/index/exception files and the embedded license into ignored `.dictionary-source/wordnet/`. The importer merges sources, preserves sense ranking, and emits shards, irregular forms, licenses, source archive checksums, and a content-derived version in `public/dictionary/manifest.json`. It needs network access for the supplemental license. Commit generated assets and review licensing before distributing changed data. Runtime dictionary installation uses only the app’s origin, never the source download sites. Existing installations detect a new bundled version and update changed shards in place; clearing personal data is unnecessary.

The sample excerpt is from *Pride and Prejudice* (1813), by Jane Austen, a public-domain work; the development script typesets the opening passage into a PDF. PDF.js is Apache-2.0; its copied resource license files are distributed with those resources. Other dependencies retain their own licenses.

## Architecture

| Area | Responsibility |
| --- | --- |
| `app/` | Next.js App Router routes, metadata, and responsive Tailwind/CSS styling |
| `components/AppProvider.tsx` | Local app state, import workflow, preferences, install and offline status |
| `components/Reader.tsx` | Reflowed page text, selection, navigation, keyboard lookup, scroll persistence |
| `components/Bookshelf.tsx`, `components/SavedPassages.tsx`, `components/ReadingText.tsx` | Multi-book shelf, per-book saved places, overlapping passage rendering |
| `components/WordAiHelp.tsx` | Explicit simple-English/Roman Urdu actions and shared offline AI cache |
| `components/WordDefinitionPopup.tsx` | Clamped floating definitions, saving words, custom meaning entry |
| `components/VocabularyNotebook.tsx` | Search, editing, deletion, JSON/CSV exports |
| `lib/pdf.ts` | Lazy-loaded PDF.js, validation, worker lifecycle, cancellable sequential text extraction |
| `lib/storage.ts` | Versioned IndexedDB schema, legacy-book migration, independent books/pages/annotations, atomic imports and book deletion |
| `lib/dictionary.ts`, `lib/words.ts` | Resumable dictionary initialization, normalization, local lookup |
| `scripts/prepare-assets.mjs` | Matching PDF.js worker/resources, icons, and sample generation |
| `scripts/build-offline.mjs` | Production shell precache and service worker |

Only the current PDF page is rendered. Paragraphs contain normal text with mark elements at saved highlight boundaries; word detection uses paragraph-relative offsets, browser caret APIs, and temporary Ranges. The original PDF is always rendered to a canvas with a selectable native text layer. The optional Reading text & highlights section preserves reflowed text, tap lookup, and native text selection. Native selection stays enabled on the original PDF text layer. Uploaded PDF JavaScript/actions are never executed; the app requests text and bookmarks and renders strings through React. Online dictionary requests contain only the selected word. Contextual AI requests contain only the explicitly requested sentence, paragraph, or selected short passage; never the entire PDF or reading history. `hosting-worker/index.js` implements the server-only Gemini endpoint and serves the built frontend through the platform’s `ASSETS` binding; `scripts/build-hosting.mjs` packages both.

## Contextual sentence and passage explanations

The definition card shows **Word Meaning** first, followed by exactly three word actions: **Ask from Gemini**, **Explain in Roman Urdu**, and **Save word**. **Meaning in This Sentence** is an optional disclosure below. A separate **Copy** button in the title bar copies the tapped word without selecting text or closing the card. The phone layout is a bottom sheet; desktop uses a positioned card. A fixed title and one scrollable body replace the earlier nested scroll areas. Dictionary, AI, English and Roman Urdu content use bordered cards. Long dictionary entries have a Read full definition action. Tap **Explain this sentence** to get a beginner-friendly English explanation, the selected word’s specific sense, and a natural Roman Urdu translation of that sentence. No AI call runs just because a word was tapped. The existing generic word explanation/translation buttons remain available in Word Meaning.

Tap and selection gestures share an explicit interaction state. A short tap owns the definition even if Android reports a delayed native selection; those incidental ranges cannot dismiss the card or open the selection toolbar. Deliberate holds, mouse drags, keyboard selection and native context menus remain available. A regression test reproduces the delayed selection that previously made the definition blink and disappear.

Touch holds also show two reader-controlled selection grips, independent of Android’s optional native handles. Drag either grip to extend the real DOM selection across lines; the action card hides during dragging and updates immediately on release. Separate outward-facing hit areas keep even short words selectable. Edge dragging scrolls the page vertically and the zoomed PDF horizontally. Copy and Explain use the resulting excerpt; OCR and reflowed text share the same handles. Native mouse/keyboard selection remains available.

**Reading settings → Reading atmosphere** offers theme-matched leaves (Warm paper), petals (Baby pink), or stars (Nightfall), plus Soft rain, Starry sky, and Still. The lightweight CSS decorations stay around the page, ignore all pointer input, pause in hidden tabs, and require no downloads or APIs. Smooth page transitions use an opacity fade, preserving the PDF text layer’s position. Both preferences persist offline; reduced-motion devices hide the atmosphere and disable the transitions automatically.

Native PDF.js text runs map to character offsets, preserving the selected occurrence when a word appears several times. Wrapped lines are joined, larger paragraph gaps retained, and sentence segmentation handles quotations and common titles/initials. Reflowed text uses paragraph-relative offsets. Scanned pages use the locally recognized OCR text and word boxes after **Recognize text on this page**. When a sentence continues across pages, adjacent saved page text is read locally where available. Missing or incomplete page/paragraph context is labelled; OCR and complex PDF reading order can still be imperfect. Typed dictionary searches show a clear no-context message.

**Explain Paragraph** previews the surrounding paragraph and provides a separate explicit explanation button. Hold a word or drag across two or three lines on either reading view. A selection toolbar offers **Copy** and **Explain this sentence**. Pressing Explain this sentence opens the explanation immediately, without a second confirmation. A single selected word expands to its sentence for explanation, while Copy retains exactly the selected text. A multi-word selection sends only those selected lines. On touch devices, **Highlight passage** → tap the first and last word → **Explain selected lines** offers an alternative without dragging or saving a highlight. Paragraph and selection results contain a short simple-English summary and a natural Roman Urdu version. Excerpts over 4,000 characters are rejected, rather than silently uploading or truncating the document.

Successful results are cached in the existing IndexedDB state store under a SHA-256 key incorporating normalized excerpt text, language pair (en+ur-Latn), explanation type, selected word, and cache/prompt version. Different senses and explanation types cannot accidentally reuse another result. Saved results reopen offline and when online AI is disabled; new requests require online lookup and Gemini enabled in Settings. Failed requests are never cached. Clear all data removes this cache. Storage failures leave the explanation readable with a notice.

The same-origin **POST /api/context** route validates JSON, origin, excerpt size, explanation type, language, and selected-word membership. It requests structured bilingual output from Gemini, validates the returned strings, bounds response size, and handles missing configuration (503), provider outages, timeouts, unreadable excerpts, and quotas (429). There is a best-effort per-isolate limit of 12 contextual requests per minute and a client retry pause after 429; this is not a distributed quota. Requests can be cancelled by closing the popup or the Cancel button. Private excerpts, provider errors, and API keys are not logged by application code. The API response is no-store; only the explicit IndexedDB result cache persists successful explanations.

No additional provider account or environment variable is required: **GEMINI_API_KEY** is the existing server-only secret and **GEMINI_MODEL** optionally selects the model (default gemini-3.5-flash-lite). Set local values in ignored .env.local; set hosted values as Vercel runtime environment variables, then redeploy. Never use NEXT_PUBLIC_ for a key. Without a key, the contextual section clearly reports unavailable configuration while ordinary dictionary lookup continues. These routes are native Vercel server functions alongside the statically exported Next.js frontend; an App Router POST route cannot run inside output: export. The shared Worker supports the same endpoints, and npm start previews both locally.

The reader footer has **− / percentage / +** PDF zoom controls, from 75% to 300% in 25% steps. Tap the percentage to reset to fit (100%). Zoom is saved with reading preferences and works offline across pages and reloads. The PDF is rendered at the chosen scale, with horizontal scrolling inside its page viewport; zoom does not enlarge the app controls or replace text with a stretched screenshot.

PDF canvas resolution follows the device pixel ratio instead of the previous 2× cap, with a debounced higher-resolution render after pinch zoom settles. Fractional layout widths are retained to avoid unnecessary scaling. Each displayed page is bounded to approximately 16 million pixels and an 8,192-pixel edge to control memory. OCR input can use that same bounded canvas. Low-resolution scans remain limited by the original image quality.

The contextual tests cover ambiguous bank senses, multi-line sentence extraction, abbreviations, page continuation, paragraph privacy, short selections, real OCR context, mobile bounds, dismissal, offline cache reuse, missing configuration, invalid provider output, safe errors and rate limits. Structured output follows [Google’s Gemini documentation](https://ai.google.dev/gemini-api/docs/structured-output).

## Validation

```sh
npm run typecheck
npm run build
npm test
```

Tests use Playwright with installed Google Chrome (`channel: chrome`) and serve `out/` on port 3000. If Chrome is not installed, install it or configure a Playwright-managed Chromium browser in `playwright.config.ts`.

The suite includes server tests for input validation, provider quotas, structured bilingual output, secret redaction, and asset serving. Browser tests cover PDF extraction; dictionary/shell installation; popup selection and bounds; notebook editing/export; persistence; offline routes; corrupt import rollback; actual image/text page rendering; native PDF selection; explicit scanned-page OCR with cached word boxes; multi-book switching and deletion; legacy database migration; independent bookmarks and overlapping highlights; clear data; mobile layout; dictionary upgrades without losing a book; the reported missing words; online fallback order; attribution; disabling online requests; cached online results offline; and explicit Gemini explanation/translation buttons with quota errors and shared caching. External responses are mocked for reproducible browser tests; Gemini is also smoke-tested live with the hosted configuration. Screenshots go to `artifacts/`, with failure traces retained. Emulation does not replace physical Android/iOS tests; storage exhaustion and very large novels also need device testing.

## Deployment

### GitHub and Vercel

The private source repository is [syedlabib4/novelnest](https://github.com/syedlabib4/novelnest). Import that repository into Vercel. `vercel.json` selects the **Other** preset (`framework: null`), runs `npm ci` and `npm run build`, serves `out/`, and deploys `api/meaning.ts` and `api/context.ts` as native Node.js functions. Use Node **24.x**. The static frontend remains generated with Next.js; the separate function is needed because a pure Next.js static export cannot contain an App Router POST endpoint.

Configure `GEMINI_API_KEY` as a **secret/sensitive** variable in Production and Preview, and `GEMINI_MODEL=gemini-3.5-flash-lite` as a normal configuration variable. These are runtime-only server values. No key belongs in the repository or a `NEXT_PUBLIC_*` variable. Vercel applies environment changes to subsequent deployments. The Gemini handler shares the tested implementation used by the Sites Worker, including input checks, provider timeouts, and safe quota/error responses.

Vercel Git integration deploys pushes to the production branch and creates previews for other branches. Keep deployment protection enabled for the personal app and its shared Gemini credential. The in-memory request limit is best-effort, not a distributed security boundary; public access needs appropriate authentication/quota controls first. The repository itself stays private independently of website access.

The Vercel build skips the Sites artifact-packaging step; `out/` and the native `/api/meaning` and `/api/context` functions are the Vercel outputs. `/sw.js` is explicitly served with revalidation headers so app updates can install. The `.vercelignore` excludes local state, builds, and credentials from CLI uploads. A local `.vercel/` project link is also ignored.

Browser data is scoped to the website origin. A new `vercel.app` URL has its own local shelf: import the original PDF there and export important vocabulary from the old Site before moving. The old Site's stored data is preserved in its browser origin.

### Sites and other hosts

The Sites deployment uses **`dist/server/index.js`** and **`dist/client/`**, with an `ASSETS` binding declared by `dist/server/wrangler.json`. The source hosting manifest preserves the existing Site identity and has no `static` declaration because Gemini requires a server. Configure `GEMINI_API_KEY` as a secret and `GEMINI_MODEL` as an optional runtime variable before deployment. Never put either secret value in a `NEXT_PUBLIC_*` variable.

For an independent static-only deployment, upload `out/` to an HTTPS host with directory index support. Offline and free dictionary features work; Gemini needs the provided Worker endpoints or equivalent secure backends at `/api/meaning` and `/api/context`. Serve `/sw.js` with `Cache-Control: no-cache`, use correct MIME types including `.mjs`, and preserve root-relative paths. Do not return HTML for missing dictionary/JS files.

To redeploy, run `npm ci && npm run build` and publish `dist/` as a Worker deployment. The generated shell cache version changes with the output. Keep the current audience and Site identity; use separate configuration when deploying independently. Provider keys stay in the hosting runtime across builds.

## Practical limits

- Each PDF can contain up to **50 MB**, **10,000 pages**, and **8 million extracted characters**. Multiple books stay in the library, with one book/page displayed at a time. Importing large files still needs working memory; sequential page extraction yields regularly and uses a PDF.js worker, but the original bytes and extracted text must fit the device’s memory. The progress indicator and Cancel button remain available during extraction.
- Mixed and entirely scanned PDFs are accepted. Every page is rendered with PDF.js regardless of extracted text. Image-only pages offer explicit per-page English OCR through local Tesseract.js; PDF images are never uploaded. OCR can misrecognize words, and its first use needs connectivity to download local runtime/language assets. Recognized word boxes are saved with that book page for later offline lookup.
- The original page preserves PDF layout, images, and illustrations. The optional reflowed text section may reconstruct complex columns, headers, or tables imperfectly. OCR is independent of rendering and native text extraction. Some PDFs have no bookmarks.
- Modern browsers with IndexedDB, service workers, Web Crypto, Unicode regular expressions, and browser caret-position APIs are required. The selection handler supports both standard caret positioning and Chromium/WebKit’s range fallback.
- Dictionaries are English. Roman Urdu is manually curated/user-created or produced by the Gemini fallback. There is no cloud backup, vocabulary import, or speech. New AI explanations and translations require internet access; previously cached ones work offline. Online results and AI availability remain subject to third-party service limits.

PDF rendering regression verification included the supplied Thinking in Systems PDF: page 1 (image cover) and page 10 (native text and word lookup), plus a synthetic mixed document and a separate image-only scanned PDF. `tests/pdf-page.spec.ts` performs actual OCR without mocking recognition, checks native selection, and reopens recognized text offline. OCR assets under `/ocr/` are excluded from the initial shell download and cached on demand.

The library’s **Your Reading Progress** card shows reading time for Today, This Week (Monday–Sunday), and This Month, using the device’s local calendar. Time counts only with a loaded book in the visible, focused reader; switching tabs/apps or returning to the library pauses it. Totals persist offline in IndexedDB, with a five-second save interval and a best-effort flush when leaving. An atomic, short-lived tab lease prevents duplicate counting and limits time added after browser/device suspension. Clearing all data also clears these totals. No reading-time data is sent to a server. The counter starts with this update; earlier reading time cannot be reconstructed.
