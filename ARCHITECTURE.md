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
│       │   ├── document-checks.js # Verification, numeric checks and response parsing
│       │   ├── document-engine.js # Context budgeting, job cursor, rechecks and export
│       │   └── title-generator.js # Pure 4–6 word saved-note title logic
│       ├── services/
│       │   ├── browser-inference.js # Installed on-device LanguageModel adapter
│       │   └── document-reader.js # Sequential pdf.js text-layer inventory
│       └── modules/
│           ├── document-lab.js # Dialog lifecycle, review, pause and download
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
    ├── retention-study.mjs    # Synthetic field notebook and independent answer key
    ├── document-lab.cjs       # PDF, installed model, bridge and discovery boundaries
    ├── local-gguf.mjs         # Optional CPU experiment with local weights (dev only)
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
            → write → check → bounded repair / review → explicit unresolved items
        → GenerationMemory: output by source ID, source dependencies, flags, revision
    → reconcile changed meanings and revisit stale uses
    → final comparison of effective readings → studyText release rule
    → one-block reader / documentText → study .txt or full report with source appendix
```

This path uses neither the OpenRouter transport nor the notes store. A job can exceed the active context **in aggregate**: one local model, multiple bounded prompts, no provider inference request. It does not change the maximum size or capability of any individual inference. Source review is a separate, explicit non-generative mode; unavailable AI never silently switches modes.

**Ownership and invariants**

- The bridge checks `KyroConsent`, snapshots `files`, injects `openPdfDoc`, `dl`, `generationFrame`, the existing generation lock and the browser's `LanguageModel`. The dialog can select its own PDFs without mutating `files` or `ext`. Relocking consent dismisses the modal. Neither the lab nor its model has a reference to chat, the provider client or the key.
- **Source memory:** the reader asks pdf.js for the text layer before legacy HTML cleanup. It releases successive pages/files, keeps duplicates and numeric lines, records unreadable pages and failed files, and preserves the text with physical PDF page IDs. Blocks `D<file>:P<page>:B<block>` partition those strings at up to 2,800 UTF-8 bytes with UTF-16 offsets, preferring sentence boundaries. Coverage is of *detected text*, not diagrams, correct layout, OCR or the original PDF bytes.
- **Reading vs. original:** `core/document-passages.js` identifies standalone page labels and certain short titles, footers or page-number sequences at the same edge of at least three pages of one file. `KnowledgeMemory.base()` applies those cuts to a view of the original offsets; `reading()` then applies errata. Hidden margins remain available in the original. A margin-only block is counted and flagged, not sent to the model. The sentence helper keeps likely wrapped clauses together for checks without editing the quotation. Margin and wrap recognition are heuristics.
- **Controller:** the ordered primary queue is exhaustive. Direct dependencies in `links` are same-file references, continuing passages and, in unfocused AI mode, the sources of applicable definitions and restrictions. Ordinary first writes can see up to four optional excerpts (each ≤480 characters), prioritizing corrections. A correction itself, a focused task, a definition application, a review and a repair get no optional excerpts. Additional lexical matches in `related` are for navigation only: the per-file source index ignores saturated terms and requires two shared terms except for a named single-word heading. Drafts, model labels and keyword-selected passages never become grounding for later drafts.
- **Meaning across windows:** `core/document-definitions.js` indexes explicit English declarations such as “X means …”, “X is defined as …”, “X refers to …”, “X stands for …” and “… is called X”. It also recognizes a small set of restrictions that name X as the subject, including a restriction in a separate later block. The per-file index uses effective source readings even if their own drafts failed. Lookups use contiguous one- to four-word names. The longest earlier match wins. Physical page and block order, not reinsertion order after a correction, determines which declarations precede a use. Ambiguous declarations, uncertain edits, more than two distinct meanings in one block or a definition plus restriction longer than 480 characters require review. Exact-topic and non-AI jobs do not use this mechanism.
- **Applying and checking a meaning:** the matching name → predicate map is required input on **both** writing and reviewing attempts. For a simple affirmative assignment to a named subject of the same type as in the definition, the writer can state its consequence for that subject. Otherwise it can explain the term inline. The model must write the whole note and cite the primary passage. The verifier checks the subject, predicate, units and restrictions together for each use, including repeated terms in one sentence. Recognized hedges and negatives allow a parenthetical explanation, not an asserted consequence. The verifier removes only validated expansions in a temporary comparison, then checks the remaining statements and citation relevance against the primary alone. No source text or deterministic answer is inserted into the output. This is conservative binding and verification, not learned weights, general coreference resolution or arbitrary multi-hop reasoning.
- **Budget:** in AI mode an installed model must report `available`, expose prompt measurement, support clean session clones and have at least 4,096 tokens. The controller caps the scheduling window at 8,192 tokens, reserves a quarter for a draft or 512 for a review plus 192 for formatting, and measures the serialized prompt. Optional support may be dropped; an oversized required task, passage or meaning is flagged, not silently truncated. The browser controls actual decoding; overflows and over-budget replies are rejected. `peak` sums measured prompt and reply for accepted passes, not a hardware memory metric.
- **Exact topic (optional):** in either mode `topicReading()` matches a literal phrase within a sentence, ignoring case and differences in whitespace. It returns original spans. The field takes precedence over an explicit AI instruction such as `Focus on “evaporation”`; ordinary instructions do not filter the source. Nonmatching blocks still participate in corrections and final comparisons but are counted as `outside`, not sent for AI drafting, and appear only in the report and original reader. For matching blocks, Source review shows matching sentences; the model receives the full primary, but its evidence and notes are checked against the matching sentences. Without a topic every nonempty reading is in scope.
- **Knowledge memory:** exact quotes must match whole spans of the current reading; very short or apparently unrelated quotes trigger review. Detected source facts remain in the ledger independently of citations. Keep the original and an ordered change log separately. Apply only recognized, page-addressed, single-match literal errata in the same file (e.g. `Correction: On page 1, change 2 hours to 3 hours.`). Ambiguity is for human review. The physical page index may differ from a printed page number.
- **Generation memory:** records reference primary IDs and direct source dependencies, not recursively generated summaries. On a change, invalidate the old reading and direct consumers, hide stale drafts, then revisit after the main sweep. Both the defining block and a separate restriction are dependencies. A renamed term or new ambiguity can affect a use with no old edge: when needed, one resumable reconciliation checks the final index against earlier selections before revisiting. A final conflict in a defining block or restriction also flags dependent notes. The cursor, revisions and outstanding checks survive a pause in this tab. Stop during extraction discards that partial inventory. A resumed AI run reopens a model session. Reopening for a different workspace upload identifies the previous selection; **New run** adopts the current upload. New run, workspace Clear and reload discard the lab job; there is no new storage key or database.
- **Verification:** parse the response, validate exact evidence and compare clauses for unsupported content, likely word substitutions, reversed negatives, moved exceptions and figures assigned to the wrong subject. Check numbers, units, conditions, simple equations, limited arithmetic and speed examples without executing expressions. The same model critiques the draft; allow at most one repair and another review per visit. Recheck an otherwise clean draft without rewriting if the model puts approval in the issue list. Only an empty issue list can pass. Invalid reviews and recognizable instruction echoes cannot clear a draft. Repair guidance is not evidence: reject a reviewer label or a repeated review sentence unsupported by the passage, even after a clean second review. The final comparison also flags disagreements between simple numeric or negated statements and between explicit definitions. Checks can miss errors or reject valid paraphrases.
- **Bounded recovery:** never splice together partial JSON. An ordinary malformed response gets a fresh single-citation attempt (`responseSchemas.retry`). One short missing condition in a parsed draft can be requested literally from the source. A failed unfocused measurement passage without definition links, with one short condition and two to eight distinct named measurements, can instead request separately written `notes.condition` and `notes.observations` (`responseSchemas.observations`). Single-letter IDs, which can be articles, units or trace symbols, retain the ordinary retry. Only the model-generated strings are joined with newlines. Check the condition and label/value assignments, require a primary citation and review the resulting text against the full passage and task. The source rule is not a fallback answer. The reader and both downloads mark these limited results **Condition and measurements only**.
- **Release:** `finished` only means the queue and final comparison ended. `written` counts nonempty current drafts/readings. `DocumentJob.studyText(id)` withholds AI drafts until the final sweep ends and excludes stale, unchecked, uncited or flagged drafts from both the reader and downloads. `ready` counts visible outputs; `withheld` is the difference, not the number of failed or pending blocks. Source review shows readings even when flagged, with warnings. `complete` requires a finished job with at least one output, output for every in-scope block, no gaps and no flags. None of these states guarantees accuracy.
- **Presentation:** the dialog renders plain text, one block and at most 20 gap rows at once. **Next match** jumps between visible results for a topic; without a topic **Next linked note** visits released notes using earlier definitions. Their effective definition and restriction spans are inspectable separately from the AI text, with links to the originals. **Next issue** cycles through flags. The default study download identifies pending or withheld blocks without interleaving evidence or raw text with AI notes. The full report adds a separate source appendix with originals, citations, detected evidence, corrections and checks, and is the only download when there is no visible material. Both bypass the saved-note projection and include the full gap list. The job and downloads still require RAM proportional to the material. A hard reload cannot resume it.

**Testing the experiment**

Run `node --test tests/*.cjs` with Node 22. The synthetic scheduling test uses byte counts and a scripted writer with planted mistakes; it is **not** an inference-quality or model-token benchmark. It scores the notes separately from the source appendix.

For an optional real-weight trial, provide a compatible local instruction GGUF and a matching prebuilt `node-llama-cpp` binding **outside the checkout**. Example for Linux x64, with the tested versions:

```sh
npm install --prefix /tmp/kyro-gguf --ignore-scripts --omit=optional --no-audit --no-fund \
  node-llama-cpp@3.22.4 @node-llama-cpp/linux-x64@3.22.4
NODE_PATH=/tmp/kyro-gguf/node_modules KYRO_GGUF=/absolute/path/to/model.gguf \
  node --test tests/local-gguf.mjs
```

Without `KYRO_GGUF` both tests skip. Set `KYRO_GGUF_SHEETS=8` for the slower synthetic sensor trial. It measures mass/unit pairs on the right pages, association with the right sample and verbatim negative restrictions. It requires a draft per block, the corrected example released and, for a sensor run, at least one measurement in drafts and a labelled one in the release.

To run the separate research notebook with the same setup:

```sh
NODE_PATH=/tmp/kyro-gguf/node_modules KYRO_GGUF=/absolute/path/to/model.gguf KYRO_GGUF_STUDY=1 \
  node --test --test-name-pattern='earlier meanings' tests/local-gguf.mjs
```

`tests/retention-study.mjs` supplies 20 synthetic pages, one task and a hand-authored key independent of the engine. Every primary must reach the writer; eight intervening survey sheets must exceed the entire 8,192-token context. The key checks four definitions, seven subject–meaning applications (six after the gap), six restrictions, three uses of a corrected value, 16 labelled masses, eight damp-filter rules, selected wrong bindings, obsolete values and a similar but unrelated control. A mention, a detached glossary and an inline explanation are distinct from a named consequence. This is a narrow wording-sensitive instrument, not a universal semantic score. It does not grade every trace, detect every unsupported claim or count model tokens as necessarily novel prose.

The trials score final draft bodies and `studyText()` separately — never evidence, reports, calculation helpers or rejected intermediate attempts. The notebook checks the drafts against the writer’s actual return on the current visit. `updated` counts dependent uses changing from 12 minutes in a prior draft to 18 in released notes. `controlReleased` distinguishes withholding the unrelated tag from correctly describing it. Set `KYRO_GGUF_AUDIT=1` for the synthetic notebook only to inspect released text for unsupported additions.

The CPU adapter uses one resident model per job, reset histories, constrained JSON and short response caps. The reported OS process high-water mark includes the native runtime and weights; `peak` is a **token** count. Passing minimum checks does not establish a clean report. No weights, binding or service are shipped.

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
