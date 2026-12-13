# ARCHITECTURE.md — Kyro-Workspace System Map

> **Status:** Current-state audit and planned static architecture
>
> **Audited:** 2026-12-12
>
> **Runtime:** Browser only
>
> **Related documents:** [AGENTS.md](AGENTS.md) · [PROGRESS.md](PROGRESS.md)

## 1. Architectural summary

Kyro-Workspace is a static, local-first study workspace. It has no build step, no application server, no server routes, and no hosted database.

The current product is a small static site with one large application page:

- `index.html` is the public landing page.
- `app.html` is the browser application and currently contains nearly all application HTML, CSS, and JavaScript.
- Browser storage holds notes, chats, settings, consent state, and the user's API key.
- PDF parsing happens locally with pdf.js.
- Standard AI generation uses direct browser `fetch` requests to OpenRouter with a user-provided key. The optional Long document lab runs independently in the tab with an installed browser model or a non-AI source review.
- Third-party browser libraries and fonts are vendored in the repository rather than loaded from runtime CDNs.

The next phase should **extract concerns incrementally** into native ES modules while preserving the working monolith through compatibility adapters.

## 2. Current folder structure

```text
.
├── .nojekyll
├── AGENTS.md                  # Coding and integration rulebook
├── ARCHITECTURE.md            # Current and planned system map
├── PROGRESS.md                # Build log and task status
├── README.md                  # Product overview and local run instructions
├── index.html                 # Landing page
├── app.html                   # Browser application; inline CSS and JS
├── assets/
│   ├── css/
│   │   └── document-lab.css   # Scoped launcher, dialog and block reader
│   └── js/
│       ├── legacy-document-bridge.js # Lazy lab mount, consent, file snapshot and locks
│       ├── legacy-title-bridge.js # Narrow classic-script compatibility API
│       ├── legacy-generation-bridge.js # Generation-feedback compatibility API
│       ├── legacy-extraction-bridge.js # Extraction-feedback compatibility API
│       ├── core/
│       │   ├── document-passages.js # Margins, literal spans, sentence and topic boundaries
│       │   ├── document-definitions.js # File-scoped meanings and checks for their later use
│       │   ├── document-memory.js # Source, evidence and generated records
│       │   ├── document-grounding.js # Vocabulary, roles, conditions and statement coverage
│       │   ├── document-checks.js # Verification, numeric checks and response parsing
│       │   ├── document-engine.js # Context budgeting, job cursor, rechecks and export
│       │   ├── document-chapters.js # Contents rows, folio offsets and section intervals
│       │   ├── document-review.js # Release-gated page/chapter review, warnings, marks
│       │   └── title-generator.js # Pure 4–6 word saved-note title logic
│       ├── services/
│       │   ├── browser-inference.js # Installed on-device LanguageModel adapter
│       │   ├── document-page.js # One on-demand pdf.js page bitmap, no annotation layer
│       │   └── document-reader.js # Sequential pdf.js text-layer inventory
│       └── modules/
│           ├── document-lab.js # Dialog lifecycle, review, pause and download
│           ├── textbook-panel.js # Chapter list, page reference and manual block marks
│           ├── generation-feedback.js # Progress card + first-response skeleton
│           └── extraction-feedback.js # Standalone local PDF progress card
├── privacy.html               # Privacy policy
├── license.html               # License information
├── trademarks.html            # Trademark guidelines
├── legal.css                  # Shared legal-page styles
├── llms.txt                   # LLM-readable project summary
├── robots.txt                 # Crawler guidance
├── sitemap.xml                # Canonical page sitemap
├── Branding/
│   ├── LOGO.png
│   ├── Logo horizontal curved.png
│   ├── Logo horizontal.png
│   ├── favicon.png
│   ├── logo-mark.png
│   ├── launch-button.svg
│   └── fonts/                 # Existing self-hosted brand/UI font files
├── vendor/
│   ├── CREDITS.md
│   ├── dompurify.min.js
│   ├── pdf.min.js
│   ├── pdf.worker.min.js
│   ├── marked.min.js
│   ├── katex.min.js
│   ├── katex.min.css
│   ├── auto-render.min.js
│   ├── cmaps/
│   ├── katex-fonts/
│   └── standard_fonts/
└── tests/
    ├── document-engine.cjs    # Memory, verification, interruptions and synthetic scale
    ├── document-retention.cjs # Cross-window dependencies, attribution and scoring regressions
    ├── document-fidelity.cjs  # False releases, data, recovery, questions and accounting
    ├── retention-study.mjs    # Synthetic field notebook and independent answer key
    ├── document-lab.cjs       # PDF, installed model, bridge and discovery boundaries
    ├── document-margins.cjs   # Paired publisher stamps, edge-only trimming and offsets
    ├── document-review.cjs    # Chapter intervals, warnings, release-gated marks and audit
    ├── textbook-evaluation.cjs # Offset/digest marking, split spans and summary stability
    ├── textbook-key.mjs       # Development claims and chapter starts for three NCERT editions
    ├── textbook-study.mjs     # One local PDF through the real reader and job (dev only)
    ├── evaluate-textbook.mjs  # Offline textbook measurement and optional CPU trial
    ├── gguf-runtime.mjs       # Shared local Qwen GGUF runtime for the optional trials
    ├── local-gguf.mjs         # Optional CPU experiments with local weights (dev only)
    ├── scale-study.mjs        # Synthetic observations and independent wording/figure checks
    ├── long-gguf.mjs          # Optional measured long-input / long-output CPU test
    ├── pages.cjs              # Metadata, landmarks, assets, sitemap, branding
    ├── regression.cjs         # Model pricing, storage fallback, stream abort, generation lifecycle
    ├── title-generator.cjs    # Grounded title output, fallbacks, cancellation, bridge boundary
    ├── generation-feedback.cjs # Progress, Stop, heartbeat, completion/failure behavior
    ├── extraction-feedback.cjs # Accessible page progress, heartbeat, terminal states, teardown
    └── perf.cjs               # Smoothness invariants: encoding, script parse,
                               # DOM-rebuild safety, no layout transitions, lite mode
```

There is currently no root `/src` or `/modules` directory. The small `/assets/js` tree contains the first incremental extractions: the pure saved-note title generator, the dependency-injected generation-feedback controller, and the dependency-injected extraction-feedback controller, each with a narrow legacy bridge. The experimental long-document engine, services and UI are native modules from the start. The rest of the application remains in the static `app.html` monolith.

## 3. Current runtime architecture

### 3.1 Page-level architecture

```text
index.html
   │
   └── Launch Tool ──> app.html
                         │
                         ├── Inline design system and responsive CSS
                         ├── Consent gate
                         ├── Onboarding
                         ├── Header / upload workspace
                         ├── Long document lab (optional, local)
                         ├── Generator tabs and output areas
                         ├── Saved Notes panel
                         ├── Settings panel
                         ├── PDF viewer modal
                         ├── Floating AI assistant
                         └── Inline classic scripts
```

### 3.2 Script loading

`app.html` currently loads:

1. A small inline head script that enables `html.lite` for slow or low-capability devices.
2. Vendored deferred scripts: DOMPurify, Marked, KaTeX, and KaTeX auto-render. pdf.js and its worker load on demand, including when a lab PDF is opened.
3. External ES-module bridges exposing the pure title generator as `window.KyroTitleGenerator` and the generation/extraction feedback controllers as `window.KyroGenerationFeedback` / `window.KyroExtractionFeedback` for the classic script. `legacy-document-bridge.js` adds no global API; it imports the lab on the first consented launch.
4. An inline splash-screen script.
5. An inline consent script exposing `window.KyroConsent`.
6. An inline storage script exposing `window.DocuMindSave`.
7. A large classic script containing configuration, model discovery, API transport, generation, PDF handling, rendering, saved notes, settings, AI chat, onboarding, and initialization.

This works, but the large classic script is the main maintenance risk. New work must not add more unrelated logic to it.

### 3.3 Rendering and low-end behavior

Three separate mechanisms decide how much visual work the page does:

| Mechanism | Trigger | Where it lives | Must cover |
| :--- | :--- | :--- | :--- |
| `html.lite` class | save-data, 2G, ≤4 GB memory, ≤2 cores (inline head bootstrap) | `html.lite` rules in the main inline stylesheet | Decorative infinite animations, entrance reveals, layout-animating transitions, smooth scrolling, blur/glow |
| `prefers-reduced-motion` | User OS setting | Global media query near the design tokens | All animation and transitions, reveal states |
| Tab/phase visibility | `.tab-c.active`, `.main-content.cl`, `.upload-card.hidden` | Component CSS | Work must be skipped by `display:none`, not by hidden-but-painted layers |

Rules for new components:

1. Animate `transform` and `opacity` only. Never animate `height`, `padding`, `margin`, `font-size`, `top`, `left`, or `box-shadow` unless the layout change is the feature (e.g. a collapse).
2. Do not add a second full-viewport layer that stays mounted while hidden. The consent gate and onboarding overlay are the reviewed exceptions. Any panel that toggles visibility must also set `visibility: hidden` when closed so it leaves the paint tree.
3. No `backdrop-filter` on full-viewport surfaces; a flat scrim is cheaper and reads the same.
4. Any entrance animation that starts from `opacity: 0` needs an unconditional reveal fallback so content can never stay invisible when an observer does not fire.
5. Never reassign `innerHTML` on an element that contains interactive children. Cached references and listeners point at detached nodes afterwards, and the control silently stops working.
6. Every decorative perpetual animation must be listed in the `html.lite` opt-out block and pinned by `tests/perf.cjs`. Generation and PDF-processing status cards must not use circular loading animations; use static icons and status copy alongside factual progress instead. Any separate non-circular activity sweep must remain optional and motion-safe.
7. Register `scroll`, `wheel`-free `touchstart`/`touchend`, and `mousewheel` listeners as `{ passive: true }` unless the handler calls `preventDefault()`. A non-passive listener on `window` or `document` disables the compositor's scroll fast-path for the whole app.
8. Anything added to `document`/`window` for a transient overlay (keydown, resize, pointer) must be removed on **every** close path, not just Escape — otherwise repeated use degrades the app.
9. Heavy vendor libraries load on demand, not from a `<head>` tag. Deferred scripts must finish executing before `DOMContentLoaded`, so anything deferred delays first-run initialisation. `pdf.js` is loaded through `ensurePdfJs()`; `init()` runs at parse time and must never depend on a vendored global.
10. Do not build DOM for a panel that is closed. Render on open; keep counters and labels updated through the cheap path.
11. A transient card (currently the generation and extraction activity cards) owns its node. A removal timeout must capture the node it will remove, never look the node up again through a shared variable — otherwise a show that follows a hide deletes the card it just created. Every teardown path also clears its interval and any `body` state flag.
12. Progress feedback must be derived from real completed work, never from a timer. Predeclare the known stage plan when possible, count each step once, include the active step in the visual bar without calling it complete in the text count, and clamp the displayed value so newly discovered work can never move it backward. Only an explicit successful completion may show 100%; failure and cancellation are terminal non-success states. Stage changes cannot erase established progress, and extraction progress must update after every completed page rather than after a batch.
13. A live region (`aria-live`) goes on the one line that changes per step, not on the card: a ticking elapsed clock inside a live region announces every half second. Long AI calls and stalled streams receive restrained heartbeat messages; active streaming must not rewrite the same live text for every token.
14. Keep side-panel progress legible without circular spinners: show the current stage, elapsed time, and progress based on completed work. Reduced-motion and lite modes must also suppress nonessential sweeps; never simulate completion to make a static indicator appear active.

## 4. Existing core modules and logical sections

The table includes both logical modules still inside `app.html` and their external module boundaries.

| Current module/section | Current location or API | Purpose |
| :--- | :--- | :--- |
| Lite-mode bootstrap | Inline head script | Detects save-data, slow effective connection, low memory, or low core count and adds `html.lite`. |
| Design system | Inline `<style>` blocks | CSS reset, color tokens, typography, layout, components, responsive rules, reduced-motion and lite overrides. |
| Consent manager | Inline IIFE; `window.KyroConsent` | Mandatory privacy consent, focus trapping, persistence, and continuous enforcement. |
| Storage manager | Inline IIFE; `window.DocuMindSave` | IndexedDB-first notes repository with localStorage fallback, legacy migration, usage stats, search, pinning, rename, delete, and clear. |
| BYOK/configuration | Large classic script; `KEY`, `setApiKey`, `getApiKey` | Loads/stores the OpenRouter key, manages fallback and live model lists, caches model metadata, and selects the active model. |
| Model discovery | `refreshLiveModels`, `verifyLiveModels` | Fetches free text models, filters non-text models, checks endpoints, and caches results. |
| PDF workspace | `files`, `ext`, `extract`, `viewFile` | Accepts PDFs, extracts text locally with pdf.js, tracks files, and renders the inline PDF viewer. |
| Long document lab | `assets/js/legacy-document-bridge.js` → `modules/document-lab.js` | Mounts the opt-in local reader and runs a separate in-memory document job (§5.5) under the same workspace lock. |
| Generation pipeline | `window.DocuMindPipeline` | Coordinates understanding, topic mapping, content generation, review, revision, validation, caching, and cancellation. |
| API transport | `callAPI`, `callAPIWithRetry` | Sends direct OpenRouter chat-completion requests, streams SSE responses, handles model fallback, retries, continuation, and aborts. |
| Stream renderer | `StreamRenderer`; `window.__SM` | Buffers and renders streamed Markdown at a controlled rate. |
| Generation feedback | `assets/js/modules/generation-feedback.js`; legacy bridge `window.KyroGenerationFeedback` | Owns monotonic progress, stage/heartbeat messages, Stop, completion/failure teardown, and the first-response skeleton without framework or storage dependencies. |
| PDF extraction feedback | `assets/js/modules/extraction-feedback.js`; legacy bridge `window.KyroExtractionFeedback` | Owns the standalone extraction card, indeterminate/page progress, heartbeat messaging, terminal failure/success, ARIA values, and teardown; the classic script still owns file/page sequencing and PDF parsing. |
| Self-review renderer | `ReviewRenderer`; `window.__RR` | Displays review/fix/merge progress for generated content. |
| Saved Notes UI | `renderSavedList`, `openSavedNote`, `loadSavedNotes` | Searches, selects, pins, renames, exports, opens, and deletes saved notes. |
| Saved-note title generator | `assets/js/core/title-generator.js`; legacy bridge `window.KyroTitleGenerator` | Produces grounded 4–6 word Title Case titles, rejects generic/off-topic AI output, derives heading-based fallbacks, and repairs clearly bad existing titles without changing the storage schema. |
| Settings controller | Inline IIFE | Manages API key, active model, privacy/legal links, onboarding replay, and Clear All Data. |
| Onboarding controller | Inline IIFE; `window.DocuMindOnboarding` | Multi-step product tour and API-key entry. |
| AI chat interface | Inline IIFE; `window.DocuMindChat` | Text-selection actions, floating chat windows, streaming responses, chat history, note context, and persistence. |
| Initialization | `init()` | Configures the pdf.js worker, resets workspace phase, and loads saved notes. |

### 4.1 Current storage implementation

The current equivalent of the requested `StorageManager.js` is `window.DocuMindSave`.

- IndexedDB database: `documind_save`
- IndexedDB version: `1`
- Object store: `notes`
- Object store key path: `id`
- Primary path: IndexedDB after a read/write probe
- Fallback path: `localStorage`
- Legacy/fallback key: `documind_saved_notes_v1`
- Usage stats key: `documind_saved_stats_v1`

Public methods currently include `save`, `get`, `getAll`, `getMetadata`, `update`, `rename`, `togglePin`, `delete`, `clear`, `getUsage`, and `fixBadTitles`.

A saved note record commonly contains:

```text
id, title, markdown, html, noteType, advanced[], depth,
tags[], folder, pinned, aiChat, preview, hasSmart,
createdAt, updatedAt, size
```

### 4.2 Current BYOK implementation

There is no standalone `BYOKManager.js` yet.

Current behavior:

- The key is read from and written to `localStorage` using `documind_api_key_v2`.
- The key is kept in memory in the legacy `KEY` global.
- Settings allows save and clear actions.
- Onboarding performs a lightweight format heuristic.
- Settings currently checks only that the value is non-empty.
- Provider rejection is handled later when an API call receives a 401/403 response.
- The key is currently stored in plaintext. Encryption at rest is a planned security improvement.

### 4.3 Current AI chat implementation

There is no standalone `AIChatInterface.js` yet.

Current behavior:

- The floating assistant is implemented inside an inline IIFE.
- Chat history is stored in `localStorage` under `documind_ai_chats`.
- A note-associated chat can also be saved into the note record through `DocuMindSave.update(noteId, { aiChat })`.
- Text-selection actions are registered through `window.DocuMindChat.addAction`.
- Streaming uses the shared `callAPI` transport and supports stopping an active response.
- The assistant can open, hide, clear, regenerate, copy, and restore note-related conversations.

### 4.4 Saved-note title generation

`assets/js/core/title-generator.js` is a pure ES module with injected AI transport and no application-global access. It:

- asks the model for a natural **4–6 word** Title Case title describing the actual subject;
- rejects branding, document-type labels, instructions, malformed output, and titles that are not grounded in the source/generated material;
- falls back to real HTML/Markdown headings, expands short headings with related headings, and only then uses a cleaned phrase from the content;
- removes the old frequency-based keyword ranking and verbatim-source-word constraint, both of which could produce accurate-looking but meaningless titles;
- lets `DocuMindSave.fixBadTitles()` repair existing clearly bad or off-topic titles without changing note record shapes or storage keys.

`assets/js/legacy-title-bridge.js` exposes the narrow `window.KyroTitleGenerator` API still required by the classic monolith and emits `kyro:titlegeneratorready` so the existing-title repair can run as soon as the module is available. New modules should import `core/title-generator.js` directly.

### 4.5 Generation feedback and cancellation

`assets/js/modules/generation-feedback.js` is a dependency-injected browser module. It owns the activity-card DOM, its interval, collapse behavior, Stop control, and all teardown. `createGenerationSkeleton()` creates the static output placeholder shown before the first real paint. `assets/js/legacy-generation-bridge.js` exposes only these two factories as `window.KyroGenerationFeedback`; `app.html` dynamically imports the bridge if a generation starts before the deferred module has finished loading.

The progress controller receives a stable stage plan for normal generation and the full component plan for Study Pack. Completed labels are stored in a `Set`, the active step contributes to the visual bar but not the completed text count, and the displayed percentage is clamped so late rows cannot move it backward. `complete()` is the only path to 100%; `fail()` and Stop are terminal non-success states. Long non-streaming calls and stalled streams get patient heartbeat copy, while fresh tokens only update a timestamp instead of rewriting the live region per token. The generation and PDF-processing cards use static icons rather than circular loading animations; their text and factual progress indicators remain visible.

The upload view is a phase of the same page, not a separate route. When a user opens it from **Smart Content Generation**, a contextual **Back to Smart Content Generation** action returns to that view without clearing selected files. The action is hidden on the initial upload view and disabled during PDF extraction.

`runPipelineToUI` and `generateStudyPack` own one `AbortController` exposed through the existing `window.DocuMindPipeline.cancel` path. The signal reaches shared analysis, generation, review, revision, title generation, retry backoff, final AI review, and every Study Pack worker. The card's Stop button calls the same cancellation path as the public API. Stop before token one removes the skeleton and shows a stopped message; Stop after token one preserves the partial output with a stopped badge. Study Pack stops scheduling new components after abort, and normal generation yields before heavy synchronous rendering so the status card can paint. Chat keeps a pre-token thinking label and a one-second stalled-stream check; the check only inserts a status line after eight seconds without tokens and does no per-token DOM work.

## 5. Current data flow

### 5.1 Consent and startup

```text
Open app.html
    → Consent gate checks local consent record
    → User accepts privacy terms
    → Onboarding may open
    → app init configures pdf.js worker
    → Saved notes load from IndexedDB or localStorage fallback
```

### 5.2 PDF to generated study material

```text
User selects PDF
    → pdf.js parses the file in the browser
    → Extracted text/HTML enters the `ext` workspace state
    → User chooses a generator and options
    → Activity card mounts with a stable stage plan and Stop control
    → First-response skeleton occupies the output area
    → Generation pipeline builds prompts and selects a model
    → callAPI sends a direct HTTPS request to OpenRouter
    → User's API key is attached only to the provider request
    → Streamed response is buffered and rendered; skeleton leaves on first paint
    → Review, revision, validation, title, final review, and rendering report distinct stages
    → Explicit success shows 100% and holds a completion state; failure/Stop do not
    → Markdown is sanitized and math is rendered
    → User can save the output through DocuMindSave
```

The PDF file itself is not uploaded by Kyro-Workspace. Extracted text and prompts are sent to OpenRouter when the user invokes **cloud** generation, not by the local lab.

### 5.3 Save and reopen a note

```text
Generated output
    → DocuMindSave.save(...)
    → IndexedDB write
       └── If unavailable: localStorage fallback
    → Saved Notes panel refreshes
    → User reopens note
    → Markdown/HTML is rendered in a modal/view
    → Optional AI chat context is restored
```

### 5.4 Settings and AI chat

```text
Settings input
    → KEY memory value
    → localStorage (`documind_api_key_v2`)

Chat input
    → DocuMindChat state
    → callAPI → OpenRouter
    → Rendered assistant response
    → localStorage (`documind_ai_chats`)
    → Optional note update through DocuMindSave
```

### 5.5 Long document lab (experimental)

```text
Upload or Notes → lazy bridge → native dialog → sample / selected files
    → shared busy lock → readDocuments(openPdfDoc) → SourceMemory (pages, blocks, gaps)
    → DocumentJob: every block, then invalidated blocks
        → KnowledgeMemory: readings, page references, definitions, conditions, corrections
        → Source review (no model) OR MemoryController + installed LanguageModel
            → write notes or a self-check → validate → review / bounded recovery
        → GenerationMemory: output by source ID, source dependencies, flags, revision
    → reconcile changed meanings and revisit stale uses
    → final comparison of effective readings → studyText release rule
    → one-block reader / documentText → study .txt or full report with source appendix
```

This path uses neither the OpenRouter transport nor the notes store. A job can exceed the active context **in aggregate**: one local model, multiple bounded prompts, no provider inference request. It does not change the maximum size or capability of any individual inference. Source review is a separate, explicit non-generative mode; unavailable AI never silently switches modes.

**Ownership and invariants**

- The bridge checks `KyroConsent`, snapshots `files`, injects `openPdfDoc`, `dl`, `generationFrame`, the existing generation lock and the browser's `LanguageModel`. The dialog can select its own PDFs without mutating `files` or `ext`. Relocking consent dismisses the modal. Neither the lab nor its model has a reference to chat, the provider client or the key.
- **Source memory:** the reader asks pdf.js for the text layer before legacy HTML cleanup. It releases successive pages/files, keeps duplicates and numeric lines, records unreadable pages and failed files, and preserves the text with physical PDF page IDs. Wide horizontal gaps can retain column boundaries as tabs. Keep obvious short delimited rows (including comma or semicolon separators) together. This does not reconstruct missing cells or parse arbitrary CSV quoting. Blocks `D<file>:P<page>:B<block>` partition those strings at up to 2,800 UTF-8 bytes with UTF-16 offsets, preferring sentence boundaries. Split very dense lists at 72 detected statements as well, so short rows cannot exhaust all 12 group writes on count alone. Self-checks start with one statement per block. The span iterator keeps even duplicate rows and intervening whitespace at their original offsets for corrections. Coverage is of *detected text*, not diagrams, correct layout, OCR or the original PDF bytes.
- **Reading vs. original:** `core/document-passages.js` identifies standalone page labels and certain short titles, footers or page-number sequences at the same edge of at least three pages of one file. `KnowledgeMemory.base()` applies those cuts to a view of the original offsets; `reading()` then applies errata. Hidden margins remain available in the original. A margin-only block is counted and flagged, not sent to the model. The sentence helper keeps likely wrapped clauses together for checks without editing the quotation. Margin and wrap recognition are heuristics.
- **Short passages:** the optional **Short passages** control sets `shortBytes` on `SourceMemory`. `splitSource()` then groups the statement spans returned for a page into units of up to four statements or about 700 UTF-8 bytes, whichever comes first. It keeps the page's exact bytes and UTF-16 offsets, keeps PDF line wraps inside a unit without rewriting them, and still applies the 2,800-byte block ceiling. Because `statementSpans()` ends at every physical line, a group is a few whole printed lines, not a linguistic sentence parser. The self-check format still uses one statement per block and does not combine with this option. The option is off by default; it creates several times more blocks and therefore more model passes, and notes lose page-level context.
- **Controller:** the ordered primary queue is exhaustive. Direct dependencies in `links` are same-file references, continuing passages and, in unfocused AI mode, the sources of applicable definitions and restrictions. Ordinary first writes can see up to four optional excerpts (each ≤480 characters), prioritizing corrections. A correction itself, a focused task, a definition application, a self-check, a review and a repair get no optional excerpts. Additional lexical matches in `related` are for navigation only: the per-file source index ignores saturated terms and requires two shared terms except for a named single-word heading. Drafts, model labels and keyword-selected passages never become grounding for later drafts.
- **Meaning across windows:** `core/document-definitions.js` indexes explicit English declarations such as “X means …”, “X is defined as …”, “X refers to …”, “X stands for …” and “… is called X”. It also recognizes a small set of restrictions that name X as the subject, including a restriction in a separate later block. The per-file index uses effective source readings even if their own drafts failed. Lookups use contiguous one- to four-word names. The longest earlier match wins. Physical page and block order, not reinsertion order after a correction, determines which declarations precede a use. Ambiguous declarations, uncertain edits, more than two distinct meanings in one block or a definition plus restriction longer than 480 characters require review. Exact-topic and non-AI jobs do not use this mechanism.
- **Applying and checking a meaning:** the matching name → predicate map is required input on **both** writing and reviewing attempts. For a simple affirmative assignment to a named subject of the same type as in the definition, the writer can state its consequence for that subject. Otherwise it can explain the term inline. The model must write the whole note and cite the primary passage. The verifier checks the subject, predicate, units and restrictions together for each use, including repeated terms in one sentence. Recognized hedges and negatives allow a parenthetical explanation, not an asserted consequence. The lookup is case-insensitive, but matching an inserted predicate preserves the case of subject IDs and unit prefixes (`mW` is not `MW`). The verifier removes only validated expansions in a temporary comparison, then checks the remaining statements and citation relevance against the primary alone. No source text or deterministic answer is inserted into the output. This is conservative binding and verification, not learned weights, general coreference resolution or arbitrary multi-hop reasoning.
- **Budget:** in AI mode an installed model must report `available`, expose prompt measurement, support clean session clones and have at least 4,096 tokens. The controller caps the scheduling window at 8,192 tokens, reserves a quarter for a draft or 512 for a review plus 192 for formatting, and measures the serialized prompt. Optional support may be dropped; an oversized required task, passage or meaning is flagged, not silently truncated. The browser controls actual decoding; overflows and over-budget replies are rejected. `peak` sums measured prompt and reply for accepted passes, not a hardware memory metric.
- **Exact topic (optional):** in either mode `topicReading()` matches a literal phrase within a sentence, ignoring case and differences in whitespace. It returns original spans. The field takes precedence over an explicit AI instruction such as `Focus on “evaporation”`; ordinary instructions do not filter the source. Nonmatching blocks still participate in corrections and final comparisons but are counted as `outside`, not sent for AI drafting, and appear only in the report and original reader. For matching blocks, Source review shows matching sentences; the model receives the full primary, but its evidence and notes are checked against the matching sentences. Without a topic every nonempty reading is in scope.
- **Knowledge memory:** exact quotes must match whole spans of the current reading; very short or apparently unrelated quotes trigger review. Detected source facts remain in the ledger independently of citations. Keep the original and an ordered change log separately. Apply only recognized, page-addressed, single-match literal errata in the same file (e.g. `Correction: On page 1, change 2 hours to 3 hours.`). Ambiguity is for human review. The physical page index may differ from a printed page number.
- **Generation memory:** records reference primary IDs and direct source dependencies, not recursively generated summaries. On a change, invalidate the old reading and direct consumers, hide stale drafts, then revisit after the main sweep. Both the defining block and a separate restriction are dependencies. A renamed term or new ambiguity can affect a use with no old edge: when needed, one resumable reconciliation checks the final index against earlier selections before revisiting. A final conflict in a defining block or restriction also flags dependent notes. The cursor, revisions and outstanding checks survive a pause in this tab. Stop during extraction discards that partial inventory. A resumed AI run reopens a model session. Reopening for a different workspace upload identifies the previous selection; **New run** adopts the current upload. New run, workspace Clear and reload discard the lab job; there is no new storage key or database.
- **Grounding:** validate the actual reply even when JSON constraints were requested. Check citations against whole spans, and compare claims in both directions: a real quote does not justify an unrelated addition, nor does it show that the rest of the passage was covered. `document-grounding.js` checks vocabulary, clause-local roles, qualifiers, direction and statement coverage after any verified definition expansions are projected out. `document-checks.js` compares occurrences, labels, signs, fractions, precision, units (including prefix case, denominators and common exponents), ratios, ranges, delimited tables, conditions, simple equations, arithmetic and speed without evaluating code. Keep both cell order and the sequence of unlabelled readings. A verified quotient can support one additional speed statement, not a negation or a different quantity. These are conservative English heuristics. They can miss errors or reject good paraphrases.
- **Review:** a separate pass of the *same* local model sees the actual draft and task. For ordinary notes and self-checks only a valid empty issues list can pass. An approval inside that list triggers at most one recheck of an otherwise clean draft. Repair feedback is never evidence. An objection cannot be erased by resubmitting the same paraphrase or question. An exact source transcription can be confirmed by a fresh review. No review can override a failed local check. The final comparison also flags disagreements between simple numeric or negated statements and between explicit definitions.
- **Concise notes:** up to two drafts and reviews per visit. Malformed replies are discarded; a retry can request one exact citation or a missing condition. For an unfocused failure with one short condition and two to eight distinct named measurements, the model may write the restriction and each measurement as separate fields. Verify each label/value pair once, cite the primary and review the joined body. Never splice in a source value or a truncated reply. The reader and both downloads mark this restricted scope **Condition and measurements only**.
- **Detailed notes** (dialog default): after a failed ordinary draft, the model can transcribe the passage in smaller groups. Only unfocused, unlinked notes use this path. Required definition applications and topic restrictions cannot be dropped to rescue a draft. A group contains up to 12 statements, targeting 400 characters without cutting a sentence. Every accepted group needs matching text (whitespace may differ) and a complete, literal statement as evidence. On a failed group, bisect at sentence boundaries within a shared 12-pass budget. A missing group withholds the entire transcription, including on tables.
- **Long code rows:** in mixed prose/data, runs of ≥32 spaced uppercase letters can be requested as compact sequences. Require every generated letter in its original order, retain the row positions and label the removed spaces. This costs up to 20 extra writes per visit (≤128 letters each, with retries using different grouping or a format example before bisection). If the initial row count would exhaust that budget, pack short runs together and restore their lengths after verification. Only a complete run is accepted; if the model serialized a list inside its string, it must contain exactly one such run. On a failed sequence the *entire* compact portion is excluded, the remaining prose still needs review, and the reader points to the original. A data-only block still needs its own citation. Numeric rows aren't codes.
- **Transcription review:** compare the final assembled note with the full in-scope reading before submitting it for review. A character-identical data transcript (table or compact rows) uses a three-way model verdict, not free text: only `identical` can pass; `different`, `uncertain` and invalid responses withhold it. Select the contract **before** review, never after an objection. Other transcripts need an empty issue list. These are source restatements, not new explanations. The small model can call changed rows identical; the independent character and row checks are necessary.
- **Self-check questions:** the model writes a question, an answer and a primary quote for each statement. Check both visible fields for unsupported assumptions, labels, dates, conditions, units and amounts. Match common regular past-tense questions (e.g. “did … collect?”) to their source verb for comparison only. Do not replace the actual question, answer, citation or reviewer input. The pair is reviewed together, with one retry. No question templates are filled by the app. A linked example instead uses the normal explanation and definition checks.
- **Accounting:** measure each current primary once per record, not prompts, examples, support, checks, retries or superseded versions. Count only released model text; measure a question and its answer separately, excluding the joining newline. Count recovery transcriptions and fields matching source wording separately within released tokens. These are per-string measurements by the selected runtime, not a single tokenization of the download or a guarantee of originality. A final conflict removes the output from the totals too.
- **Release:** `finished` only means the queue and final comparison ended. `written` counts nonempty current drafts/readings. `DocumentJob.studyText(id)` withholds AI drafts until the final sweep ends and excludes stale, unchecked, uncited or flagged drafts from both the reader and downloads. `ready` counts visible outputs; `withheld` is the difference, not the number of failed or pending blocks. Source review shows readings even when flagged, with warnings. `complete` requires a finished job with at least one output, output for every in-scope block, no gaps, no flags and no limited-scope results (measurements only or missing code rows). None of these states guarantees accuracy.
- **Presentation:** the dialog renders plain text, one block and at most 20 gap rows at once. **Next match** jumps between visible results for a topic; without a topic **Next linked note** visits released notes using earlier definitions. Their effective definition and restriction spans are inspectable separately from the AI text, with links to the originals. **Next issue** cycles through flags and **Next limited note** visits partial results. The reader uses native disclosures for answers, compacted rows and token counts. The default study download identifies pending or withheld blocks, ends with the textbook-review summary and does not interleave evidence or raw text with AI notes. The full report adds a separate source appendix with originals, citations, detected evidence, corrections and checks, and is the only download when there is no visible material. Both bypass the saved-note projection and include the full gap list. The job and downloads still require RAM proportional to the material. A hard reload cannot resume it.
- **Chapter navigation:** `core/document-chapters.js` builds a *navigational* view of the immutable inventory; labels never become prompt context, evidence or a reason to skip a page. It looks for a named contents page in the first 32 pages, accepts wrapped rows and dot leaders, and requires at least two distinct chapter/unit labels in increasing printed order. Printed folios are matched to physical pages by repeated independent observations (running titles and footers), never a single number, table cell or chapter number. A nearby real heading wins over the arithmetic page; otherwise the page is marked estimated. Without a trustworthy contents list it uses explicit edge headings, and with neither it reports one unlabelled section. Section intervals partition every page (including blank ones) and every contiguous block. A damaged or unusual book can therefore show approximate boundaries, an estimated page or no chapters at all.
- **One page at a time:** **View PDF page** opens only the selected block's file on demand and renders exactly one page to a canvas at a capped bitmap size. It creates no annotation, link or form layer, runs no PDF action, and aborts and destroys the worker when closed, when the selection changes, on New run or on stop, so a book's bitmaps are never held alongside the model. A page with no extracted text can be viewed in the same place for visual comparison while the block reader is hidden. This is a reference image, not OCR: a scanned formula, table or diagram is not added to the source text or the model context. The viewer keeps the files the job was opened with, and a changed selection marks those older results as belonging to a different selection instead of rendering the new PDF behind them.
- **Textbook review snapshot:** `core/document-review.js` reads the final release outcome once per pause/finish. It counts pages, pages without study text, margin-only blocks, released/withheld/no-draft blocks, source-wording restatements, limited results and two kinds of layout warning: characters touching words (damage) and multi-line formulas that may be flattened fractions. A run of control characters standing between lines is a separator artefact, not damage. Marks are available only after a finished on-device job; a mark labels a *released* block, never changes the text, a flag, a count or a prompt, and disappears with the job. "Clear, accurate explanation" is unavailable when the released body matches source wording or is a limited/question result. Marks exist in the tab only; there is no storage key.
- **Reading the chapter list:** the panel lists five sections at a time with the PDF page range, estimated flag, page/block counts and which categories are present; the open section is marked with `aria-current`. It can jump by file and physical PDF page, cycle layout warnings and step to the next unmarked released block. The export always ends with the source-report summary (chapter list, warnings, counts, marks); **Include originals, evidence and checks** adds the full appendix. Chapter titles are omitted from AI study text and appear only in the source report.
- **Presentation:** the dialog renders plain text, one block and at most 20 gap rows at once. **Next match** jumps between visible results for a topic; without a topic **Next linked note** visits released notes using earlier definitions. Their effective definition and restriction spans are inspectable separately from the AI text, with links to the originals. **Next issue** cycles through flags and **Next limited note** visits partial results. The reader uses native disclosures for answers, compacted rows and token counts. The default study download identifies pending or withheld blocks, ends with the textbook-review summary and does not interleave evidence or raw text with AI notes. The full report adds a separate source appendix with originals, citations, detected evidence, corrections and checks, and is the only download when there is no visible material. Both bypass the saved-note projection and include the full gap list. The job and downloads still require RAM proportional to the material. A hard reload cannot resume it.

**Testing the experiment**

Run `node --test tests/*.cjs` with Node 22. The synthetic scheduling test uses byte counts and a scripted writer with planted mistakes; it is **not** an inference-quality or model-token benchmark. It scores the notes separately from the source appendix.

For an optional real-weight trial, provide a compatible local instruction GGUF and a matching prebuilt `node-llama-cpp` binding **outside the checkout**. Example for Linux x64, with the tested versions:

```sh
npm install --prefix /tmp/kyro-gguf --ignore-scripts --omit=optional --no-audit --no-fund \
  node-llama-cpp@3.22.4 @node-llama-cpp/linux-x64@3.22.4
NODE_PATH=/tmp/kyro-gguf/node_modules KYRO_GGUF=/absolute/path/to/model.gguf \
  node --test tests/local-gguf.mjs
```

Without `KYRO_GGUF` the model tests skip. The CPU bindings and weights stay outside the checkout. With Qwen3 0.6B Q4_K_M, set `KYRO_GGUF_SHEETS=8` for the slower synthetic sensor trial. It requires a released note per block, the corrected example and **all** expected mass/unit pairs attributed to the right sample, restrictions and ordered observations. Set `KYRO_GGUF_TABLE=1` to enable a separate 24-row table check, including repeated readings and trailing zeroes.

To run the separate research notebook with the same setup:

```sh
NODE_PATH=/tmp/kyro-gguf/node_modules KYRO_GGUF=/absolute/path/to/model.gguf KYRO_GGUF_STUDY=1 \
  node --test --test-name-pattern='earlier meanings' tests/local-gguf.mjs
```

`tests/retention-study.mjs` supplies 20 synthetic pages, one task and a hand-authored key independent of the engine. Every primary must reach the writer; eight intervening survey sheets must exceed the entire 8,192-token context. The key checks four definitions, seven subject–meaning applications (six after the gap), six restrictions, three uses of a corrected value, 16 labelled masses, eight damp-filter rules, selected wrong bindings, obsolete values and a similar but unrelated control. A mention, a detached glossary and an inline explanation are distinct from a named consequence. This is a narrow wording-sensitive instrument, not a universal semantic score. The runner also compares the full ordered codes of each released survey with the original. Neither test detects every possible unsupported claim or treats a transcription as novel prose.

The trials score final draft bodies and `studyText()` separately — never evidence, reports, calculation helpers or rejected intermediate attempts. They check each body against the writer’s returns on the current visit, the reviewer's actual input and the study download. The digest hashes the ordered triples of ID, current primary and released text, each as a JSON array followed by a newline. `updated` counts dependent uses changing from 12 minutes in a prior draft to 18 in released notes. `controlReleased` distinguishes withholding the unrelated tag from correctly describing it. The notebook requires full coverage of its annotated key, all three updates and the control, not just one successful application.

**Real textbook evaluation** (development only, no book is committed):

```sh
# Source-only inventory and chapter boundaries for a local text PDF.
KYRO_TEXTBOOK=/absolute/path/to/Economics.pdf node tests/evaluate-textbook.mjs
# The same book through the on-device engine, in Node, with external weights.
NODE_PATH=/tmp/kyro-gguf/node_modules KYRO_GGUF=/absolute/path/to/model.gguf \
  KYRO_TEXTBOOK=/absolute/path/to/Economics.pdf node tests/evaluate-textbook.mjs
```

- `tests/textbook-key.mjs` holds the chapter starts and selected claims for three editions, located before evaluation. Each claim stores a physical page, UTF-16 start/end, a SHA-256 prefix of the unmodified span and a criterion. `tests/evaluate-textbook.mjs` first requires that span at that offset in that block. A citation or the same sentence elsewhere does not count, and a span crossing blocks is reported as `splitReference`. Printable state is one of `sourceWording`, `needsIndependentMark`, `withheld`, `noDraft`, `outside`, `pending`, `sourceMismatch`, `sourceChanged`, `checkPrintedFormula` or `sourceOnly`.
- A released body that exactly repeats the primary is *source wording*, not evidence of explanation or independent notes. Different wording is `needsIndependentMark`: it is neither credited as original nor failed automatically. Fractions that the text layer flattens are never guessed; the reader must check the printed page. `boundariesMatch` compares chapter count, labels and physical pages with the key, and still reports sections as estimated when the offset, not a printed heading, placed them.
- Set `KYRO_TEXTBOOK_PAGES=15-19` for a targeted physical-page slice. It keeps the original page numbers and offsets, reports `slice: true` and makes no chapter-boundary verdict. The optional CPU runtime applies its short output cap only to `check` and `comparison` formats; note, question and recovery formats get the writer budget. The first full-book trial mistakenly capped recovery at 96 tokens, so its negative result is reported separately from a fair-budget slice in [PROGRESS §7](PROGRESS.md#7-change-log).
- Output is JSON: counts, per-section availability, flags, marks, timing, OS peak memory, token measurements, peak prompt+reply and a SHA-256 over ordered ID, current reading and released text. Progress lines and the summary contain counts, IDs and criterion names, not PDF text, prompts or model answers. The command is opt-in and reads local files only; there is no download, upload or new dependency. The books used here are a public mirror, not a claim about the current syllabus or an official edition.

**Separate long-input / long-output study** (CPU, can take hours):

```sh
NODE_PATH=/tmp/kyro-gguf/node_modules KYRO_GGUF=/absolute/path/to/SmolLM2-135M-Instruct.Q4_1.gguf \
  KYRO_GGUF_SCALE=1 node --test tests/long-gguf.mjs
```

- `tests/scale-study.mjs` generates 128 synthetic pages of 4,352 distinct rain/snow observations. The self-check task contains three fixed demonstrations. The writer and reviewer use two separate 4,096-token sequences in one resident model, serially. Identical prompt prefixes can be reused, but there is no growing conversation. The JSON grammar describes field shapes, not station names, figures or output sentences.
- The test requires at least 100,000 source tokens **and** 100,000 accepted question/answer tokens using the actual tokenizer. It checks every primary visit, the exact writer and review pair, the final study download, and a deliberately narrow independent wording/subject/year/measurement rubric. Exclude JSON, citations, review text, rejected replies, field separators, repeated questions or answers and verbatim fields from the score. Report raw writer decode volume, phrasing patterns and a SHA-256 over ordered IDs, inputs and scored bodies separately. This is a repetitive throughput check, **not** a long essay, unseen textbook evaluation or 100,000-token context.

Set `KYRO_GGUF_AUDIT=1` only on these synthetic fixtures to inspect returns alongside the block ID, phase, response format and SHA-256 of each prompt. This option does **not** enable caching or replace generation. The CPU adapters use one resident model per job, reset histories, constrained JSON and short response caps. The reported OS process high-water mark includes the native runtime and weights; `peak` is a **token** count. No weights, binding or service are shipped.

## 6. Persistence map

| Key or database | Storage | Owner | Contents |
| :--- | :--- | :--- | :--- |
| `documind_save` / `notes` | IndexedDB | `DocuMindSave` | Saved note records |
| `documind_saved_notes_v1` | localStorage | `DocuMindSave` | Fallback notes and migration source |
| `documind_saved_stats_v1` | localStorage | `DocuMindSave` | Note count and byte usage cache |
| `documind_api_key_v2` | localStorage | Legacy BYOK config | OpenRouter API key; currently plaintext |
| `documind_models_cache_v2` | localStorage | Model discovery | Cached free-model IDs and metadata |
| `documind_active_model` | localStorage | Settings | Selected model ID |
| `documind_ai_chats` | localStorage | `DocuMindChat` | Chat windows and message history |
| `documind_onboarding_seen_v2` | localStorage | Onboarding | Whether onboarding was completed/skipped |
| `documind_gap_shown` | localStorage | Workspace UI | Knowledge-gap prompt state |
| `studymind_privacy_consent_v2` | localStorage | Consent manager | Consent version and timestamp |
| `studymind_privacy_accepted` | localStorage | Legacy consent compatibility | Older consent flag |
| `sm_srate` | localStorage | Legacy compatibility | Legacy storage-related value |

Clear All Data currently removes Kyro-owned `documind_*` keys plus explicit legacy keys. It must not be replaced with `localStorage.clear()`.

## 7. API routes and network boundary

### There are no server routes

Kyro-Workspace has no backend API, serverless function, proxy, or server-rendered route. All network calls are made from browser JavaScript.

Current external endpoints:

| Method | Endpoint | Authentication | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `https://openrouter.ai/api/v1/models` | None | Discover available models |
| `GET` | `https://openrouter.ai/api/v1/models/{model}/endpoints` | Bearer key when available | Check model endpoint availability |
| `POST` | `https://openrouter.ai/api/v1/chat/completions` | Bearer user key | Generate, stream, review, and chat |

A lab-only visit does not initiate provider discovery. The regular Extract action now starts the background model catalogue schedule instead of page load; Settings can still request the catalogue. Background checks wait or skip while the lab is open. This does not cancel requests already initiated through standard features, change the provider endpoints, or prevent same-origin static asset loads.

Current CSP `connect-src` allows `'self'` and `https://openrouter.ai` only.

Rules for future providers:

1. Add a provider adapter; do not scatter provider URLs through UI modules.
2. Use HTTPS and an explicit endpoint allowlist.
3. Send the BYOK key only to the intended provider.
4. Update the CSP allowlist.
5. Update privacy documentation and consent copy if data handling changes.
6. Never introduce a same-origin proxy to hide keys; that would violate the static-only architecture.

## 8. Planned folder structure

The target structure remains static and build-free. It adds assets without requiring a framework or bundler.

```text
.
├── index.html
├── app.html
├── assets/
│   ├── css/
│   │   ├── tokens.css          # Shared colors, type, spacing, radii
│   │   ├── base.css            # Reset and element defaults
│   │   ├── components.css      # Shared BEM components
│   │   └── responsive.css      # Mobile-first layout rules
│   └── js/
│       ├── app.js              # Thin ES-module bootstrap
│       ├── legacy-bridge.js    # Narrow adapter to current globals/APIs
│       ├── core/
│       │   ├── dom.js
│       │   ├── events.js
│       │   ├── errors.js
│       │   └── result.js
│       ├── services/
│       │   ├── openrouter-client.js
│       │   ├── key-store.js
│       │   └── sanitizer.js
│       └── modules/
│           ├── StorageManager.js
│           ├── BYOKManager.js
│           ├── NoteTaker.js
│           ├── AIChatInterface.js
│           ├── QuizEngine.js
│           ├── PDFWorkspace.js
│           ├── GenerationPipeline.js
│           ├── SavedNotesView.js
│           ├── SettingsController.js
│           ├── ConsentManager.js
│           └── OnboardingController.js
└── tests/
    ├── pages.cjs
    ├── regression.cjs
    └── modules/               # Future module-level regression tests
```

Do not create empty placeholder files until their module is actually being implemented.

## 9. Planned module responsibilities

### 9.1 `StorageManager.js`

**Current equivalent:** `window.DocuMindSave`

Responsibilities:

- Own the notes repository contract.
- Manage IndexedDB connection, schema version, and transactions.
- Provide the localStorage fallback and legacy migration.
- Validate records and handle quota/corruption errors.
- Expose search, metadata, update, pin, delete, clear, and usage operations.
- Preserve the `DocuMindSave` facade during migration.

Must not:

- Know about generator buttons, Markdown rendering, or OpenRouter.
- Clear unrelated origin data.
- Change existing record shapes without a migration.

### 9.2 `BYOKManager.js`

**Current equivalent:** Legacy `KEY`, `setApiKey`, `getApiKey`, settings, and onboarding key UI

Responsibilities:

- Manage provider key state and user-facing status.
- Validate input format without claiming remote validity.
- Store keys locally using Web Crypto where available.
- Support clear, replace, and unavailable-storage states.
- Provide credentials only to the provider client through a narrow interface.
- Emit change events so settings and generation controls update consistently.

Must not:

- Log or expose the key.
- Send keys to any non-provider host.
- Hide plaintext fallback behind language that claims encryption.

### 9.3 `NoteTaker.js`

**Current equivalent:** Generated-output save flow and Saved Notes UI

Responsibilities:

- Provide standalone note creation, editing, autosave, and explicit save states.
- Support title, Markdown/plain text, tags, folder, and pinning.
- Use `StorageManager` for all persistence.
- Restore drafts after unexpected closure where feasible.
- Keep generated-note saving compatible with existing note types.

Must not:

- Create a second notes database.
- Depend on global `DocuMindSave` after the storage migration is complete.
- Render untrusted note HTML without sanitization.

### 9.4 `AIChatInterface.js`

**Current equivalent:** Inline `window.DocuMindChat` implementation

Responsibilities:

- Own chat UI, message state, selection actions, and conversation lifecycle.
- Use a provider client for requests rather than calling `fetch` directly.
- Support streaming, stop/abort, retry, regenerate, copy, and clear.
- Persist chat history through a storage service.
- Attach note context through explicit IDs.
- Sanitize all rendered model output.

Must not:

- Duplicate model fallback or API-key logic.
- Add document-level listeners without cleanup.
- Store keys inside chat records.

### 9.5 `QuizEngine.js`

**Current equivalent:** Quiz generation options and generated quiz output; no separate interactive scoring engine yet

Responsibilities:

- Define a versioned question schema.
- Render accessible question and answer controls.
- Handle answer selection, checking, scoring, retries, and progress.
- Persist progress locally.
- Keep quiz presentation separate from AI generation.

Must not:

- Treat generated JSON as trusted without validation.
- Require a backend to score answers.

### 9.6 Supporting modules

| Module | Responsibility |
| :--- | :--- |
| `PDFWorkspace.js` | File selection, local extraction, file state, viewer coordination |
| `GenerationPipeline.js` | Prompt construction, model selection, review/revision, validation |
| `SavedNotesView.js` | Search/list/select/bulk actions for saved notes |
| `SettingsController.js` | Settings UI and coordination between BYOK/model/privacy services |
| `ConsentManager.js` | Consent state, modal behavior, persistence, enforcement |
| `OnboardingController.js` | Tour navigation and key-entry coordination |
| `openrouter-client.js` | Provider-specific HTTP, SSE parsing, timeout and error mapping |
| `key-store.js` | Encrypted key persistence and secure-context fallback |
| `sanitizer.js` | Markdown/HTML sanitization boundary |
| `title-generator.js` | Grounded 4–6 word saved-note titles and deterministic fallbacks |
| `generation-feedback.js` | Monotonic generation progress, heartbeat feedback, Stop, and first-response skeleton |

## 10. Planned integration sequence

1. **Establish module tests.** Add focused tests for storage, key handling, and chat transport before extraction.
2. **Create the legacy bridge.** Expose only the legacy APIs that still have callers.
3. **Extract storage first.** Move `DocuMindSave` behavior behind `StorageManager` while keeping the facade stable.
4. **Extract BYOK second.** Centralize key state and introduce encrypted-at-rest storage with migration.
5. **Extract NoteTaker.** Build the standalone editor on top of `StorageManager`.
6. **Extract AIChatInterface.** Move the current assistant behind a provider-client boundary.
7. **Extract QuizEngine.** Separate question state and scoring from AI generation.
8. **Remove legacy code only after parity.** Do not leave two active owners for the same state.

Each step must be independently testable and reversible.

## 11. Planned data flow for NoteTaker and AI chat

```text
NoteTaker UI
    → draft state
    → debounced validation/autosave
    → StorageManager
    → IndexedDB
       └── localStorage fallback
    → save-status UI

AIChatInterface
    → user message + selected note context
    → provider client
    → BYOKManager supplies authorization
    → direct HTTPS request to OpenRouter
    → streamed response
    → sanitizer/renderer
    → chat storage
    → optional StorageManager note update
```

## 12. Failure behavior and resilience

- If IndexedDB is blocked or fails its probe, use the localStorage fallback and surface a non-alarming status where useful.
- If storage is full, preserve existing data and show a clear recovery action.
- If storage JSON is corrupted, ignore or quarantine the bad value instead of crashing startup.
- If Web Crypto is unavailable, use the documented fallback and do not claim encryption.
- If the API key is missing, direct the user to Settings without making a request.
- If the provider rejects the key, show an actionable message and keep the key out of logs.
- If the network fails or a stream stalls, support cancellation and preserve any usable partial response.
- For cloud generation, use the existing model fallback strategy. The lab never falls back to a provider or downloads weights automatically.
- If AI output is incomplete or invalid, do not silently present it as verified study material.

## 13. Non-goals

The following are explicitly out of scope unless the project constraints change:

- User accounts and authentication.
- Cloud sync or cross-device storage.
- Server-side PDF processing or OCR.
- A backend API or proxy.
- Paid infrastructure or databases.
- Framework-based component architecture.
- Runtime CDN dependencies.
- Analytics or behavioral tracking.
