# NovelNest

A quiet, mobile-first PDF novel reader. Upload one text-based novel, tap any word to see its definition beside the text, and save discoveries in a personal vocabulary notebook. PDF files, progress, custom meanings, and vocabulary stay in the browser. There is no application backend, sign-in, analytics, dictionary API, or paid service.

## Run it

Use Node.js **22.13+** (Node 24 LTS recommended) and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Development prepares the local PDF.js worker and resources automatically. The dictionary assets are already included in the repository; no API key or dictionary download command is required to run the project.

To test the actual offline PWA, use a production build:

```sh
npm run build
npm start
```

`out/` is the complete static website. `next start` is intentionally not used because this project uses Next.js static export. Serve the output over HTTPS in production; service workers also work on `localhost` for local testing. Opening `index.html` with a `file://` URL will not work.

## Use it

1. Open NovelNest with an internet connection. Wait for **Ready for offline**. The app shell and 85,948 dictionary entries download separately; a progress indicator shows the dictionary installation.
2. Choose a PDF, or try the included three-page opening excerpt from Jane Austen’s *Pride and Prejudice*. The sample is an actual PDF, processed through the same import path.
3. Tap a word in the reader. Its English meaning appears above the word where space permits; the card moves below when needed and stays inside the screen. Tap outside or press Escape to dismiss it. A typed lookup is available for keyboard users.
4. Save a word, or add your own English/Roman Urdu meaning and note. Custom entries override dictionary entries for that word. A few original Roman Urdu examples are included; there is no full offline Urdu translation dataset.
5. Visit Vocabulary to search, edit, remove, or export **all** saved entries as JSON or CSV. Removing a notebook word preserves its custom dictionary meaning. CSV exports escape spreadsheet formula prefixes.
6. Adjust theme, text size (16–30 px), line spacing, and typeface in Settings. The reader restores the page and scroll position when reopened. PDF bookmarks appear in the page navigation dialog when available.

Replacing a novel requires confirmation. The existing book remains in storage until the new PDF is completely parsed and committed in a single IndexedDB transaction. Vocabulary and custom definitions survive replacement. Imports can be cancelled until the final save starts.

## Offline and installation

- `scripts/build-offline.mjs` inspects the exact production output and generates `out/sw.js`, including a content-hashed cache version. It preloads all three document routes, their JavaScript/CSS, PDF.js worker, CMaps, fonts/WASM, icons, and sample PDF. A failed installation deletes its partial cache. Activation removes old NovelNest shell caches.
- Navigations use ordinary document links so unvisited routes work offline without depending on a previously fetched React Server Component payload. Known document routes and versioned assets are served from the installed shell.
- **The dictionary is excluded from Cache Storage.** It is split into 26 local JSON assets, integrity-checked using SHA-256, downloaded sequentially, and saved in IndexedDB. Interrupted downloads resume from completed shards. Only three letter shards are retained in application memory. Offline lookups never call a server.
- Novels, extracted pages, vocabulary, and custom meanings are also stored in IndexedDB. Small reading preferences use localStorage. Storage persistence is requested after import; the browser may refuse it.
- On Android Chrome, use the browser menu → **Add to home screen / Install app**, or the in-app install button when Chrome offers it. On iPhone/iPad, use Safari → Share → **Add to Home Screen**. The browser decides when to offer installation; desktop/mobile browser capabilities differ.
- **Install does not equal offline-ready.** Wait for both the app shell and dictionary to finish. The PDF must also be saved on that device. First use requires connectivity.
- Clearing browser data, private browsing, low-storage eviction, or uninstalling can remove local data. Storage is separate for each browser and website origin; there is no cross-device sync. Export the notebook as a backup. Original PDFs remain wherever you selected them from; NovelNest does not modify them.
- Clear all data removes the active novel, page text, progress, dictionary shards, vocabulary, custom meanings, and preferences. The app shell remains installed so the empty app can still open offline. Dictionary auto-download is disabled until you explicitly retry it. Clear your browser’s site data to remove the installed shell as well.
- A private Sites deployment may require hosting-level access checks when first opened. To share with your friend or install on her phone, host the static `out/` folder on an HTTPS origin she can access. Offline capability still depends on her browser permitting service workers for that origin.

## Dictionary source and license

Bundled English data: [adambom/dictionary](https://github.com/adambom/dictionary), a JSON representation of Webster’s Unabridged Dictionary. The source repository licenses the JSON derivative under **MIT**; its original plain-text dictionary has separate Project Gutenberg terms. The complete source license (including the copyright notice for Adam Savitzky) is retained verbatim at [`public/dictionary/LICENSE.md`](public/dictionary/LICENSE.md). The app also links to it in How it works.

This is a **historical dictionary**, with dated terms and meanings, transcription defects, and gaps in modern usage. It does not contain every English word. Inflected words use a small, conservative list of possible base forms; the popup labels a suggested base form when used. A definition can contain multiple numbered senses supplied by the source. Missing words show “Meaning not available offline” and can be defined locally. A small set of original simplified English and Roman Urdu examples lives in `lib/dictionary.ts`; it is not presented as a comprehensive translation dictionary.

To obtain/update the dictionary assets at development time:

```sh
npm run dictionary:import
# Or transform an already downloaded source JSON:
npm run dictionary:import -- /absolute/path/to/dictionary.json
```

This script downloads the source JSON (unless supplied locally) and its license from the source repository, normalizes keys, emits letter shards, and writes counts, checksums, provenance, and a content-derived version to `public/dictionary/manifest.json`. It requires network access to retrieve the license. Commit the generated assets and review licensing/coverage before redistributing any replacement dataset. Normal app use downloads only from the app’s own origin, never GitHub. Existing installations keep their downloaded dictionary; to install changed assets, clear local data and retry the dictionary download.

The sample excerpt is from *Pride and Prejudice* (1813), by Jane Austen, a public-domain work; the development script typesets the opening passage into a PDF. PDF.js is Apache-2.0; its copied resource license files are distributed with those resources. Other dependencies retain their own licenses.

## Architecture

| Area | Responsibility |
| --- | --- |
| `app/` | Next.js App Router routes, metadata, and responsive Tailwind/CSS styling |
| `components/AppProvider.tsx` | Local app state, import workflow, preferences, install and offline status |
| `components/Reader.tsx` | Reflowed page text, selection, navigation, keyboard lookup, scroll persistence |
| `components/WordDefinitionPopup.tsx` | Clamped floating definitions, saving words, custom meaning entry |
| `components/VocabularyNotebook.tsx` | Search, editing, deletion, JSON/CSV exports |
| `lib/pdf.ts` | Lazy-loaded PDF.js, validation, worker lifecycle, cancellable sequential text extraction |
| `lib/storage.ts` | IndexedDB schema, atomic novel replacement, safe progress updates |
| `lib/dictionary.ts`, `lib/words.ts` | Resumable dictionary initialization, normalization, local lookup |
| `scripts/prepare-assets.mjs` | Matching PDF.js worker/resources, icons, and sample generation |
| `scripts/build-offline.mjs` | Production shell precache and service worker |

Only the current PDF page is rendered. Paragraphs contain normal selectable text; word detection uses browser caret APIs and a temporary text Range, avoiding thousands of interactive word elements. Uploaded PDF JavaScript/actions are never executed; the app only requests text and bookmark metadata and renders strings through React. The app makes no requests containing PDFs or personal reading data.

## Validation

```sh
npm run typecheck
npm run build
npm test
```

Tests use Playwright with installed Google Chrome (`channel: chrome`) and serve `out/` on port 3000. If Chrome is not installed, install it or configure a Playwright-managed Chromium browser in `playwright.config.ts`.

The browser suite covers real PDF extraction; first-time dictionary/shell installation; tap lookup, punctuation, repeated words, dataset entries; custom Roman Urdu and notebook editing; export; page/theme/font persistence; offline reload and navigation; corrupt/scanned replacement rollback; clear data; and a 390px mobile viewport with popup bounds. Screenshots are written to `artifacts/`, and traces are retained for failures. Device emulation does not replace a physical Android/iOS test. Storage exhaustion and very large novels depend on device resources and should also be tested on the target phone.

## Deployment

Upload **the contents of `out/`** to any static HTTPS host with directory index support. Serve `/sw.js` with `Cache-Control: no-cache` (or equivalent revalidation), JavaScript with appropriate MIME types (`.mjs` included), and preserve the site root paths. Do not use a rewrite that returns HTML for missing dictionary/JS files. The project uses root-relative URLs and is intended to live at the origin root.

To redeploy, run `npm ci && npm run build` and publish the resulting `out/`. The generated cache version changes with the output. The included `.openai/hosting.json` declares a static Sites deployment and carries that Site’s project identity; use your own hosting configuration when deploying independently.

## Practical limits

- One active PDF, up to **50 MB**, **1,500 pages**, and **8 million extracted characters**. Importing large files still needs working memory; sequential page extraction yields regularly and uses a PDF.js worker, but the original bytes and extracted text must fit the device’s memory.
- Text-based PDFs only. Scanned books require OCR in another tool before import. Pages with no text are clearly labeled; an entirely scanned PDF is rejected.
- Text reflows for reading comfort. Complex columns, unusual encodings, tables, illustrations, headers/footers, and paragraph reconstruction may not match the original layout. This is a text reader, not a faithful visual PDF viewer. Some PDFs have no bookmarks.
- Modern browsers with IndexedDB, service workers, Web Crypto, Unicode regular expressions, and browser caret-position APIs are required. The selection handler supports both standard caret positioning and Chromium/WebKit’s range fallback.
- The dictionary is English. Roman Urdu is manually curated and user-created. There is no OCR, cloud backup, vocabulary import, automated translation, speech, or AI integration.
