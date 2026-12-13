# PROGRESS.md — Kyro-Workspace Build Log

> **Last audited:** 2026-12-12
>
> **Project phase:** Local long-document research prototype
>
> **Application code changed in this update:** Yes — fidelity, detailed recovery, self-checks and token measurement in the Long document lab (see §7)
>
> **Related documents:** [AGENTS.md](AGENTS.md) · [ARCHITECTURE.md](ARCHITECTURE.md)

## 1. Status summary

Kyro-Workspace is a working static web application with local PDF extraction, AI-generated study material, saved notes, settings, onboarding, and a floating AI assistant.

Most of the standard application remains in `app.html`. The optional **Long document lab** now adds a separate local processing path with native modules and a narrow bridge. It does not replace cloud generation. See §7 for the experiment, measurements and limitations. The saved-note title generator and generation/extraction feedback controls are earlier extractions; the rest of the migration is still backlog.

### Verification before the long-document experiment

- `node --test tests/*.cjs` at the start of this increment: **59 tests passed, 0 failed**, including the Upload-to-Generation return-path regression.
- `git diff --check` is clean; `assets/js/modules/generation-feedback.js` passes `node --check`.
- The extraction-feedback tests cover honest indeterminate progress, accessible progressbar values, monotonic/idempotent page progress, stage changes that preserve completed work, patient heartbeat messages, terminal failure, one-shot teardown, body-state cleanup, and the narrow bridge boundary.
- The generation-feedback tests cover monotonic/idempotent progress, explicit completion, terminal failure, one-shot Stop, heartbeat feedback for long calls and stalled streams, first-response skeleton semantics, retry-backoff aborts, Study Pack signal propagation, and title-request cancellation.
- The title tests cover 4–6 word output, heading-based fallbacks, polluted mode labels, boilerplate removal, generic/off-topic rejection, possessive punctuation, AI grounding, prompt rules, empty content, cancellation, the legacy bridge boundary, and storage-level repair of an existing bad title.
- The earlier 13 smoothness tests remain in place and continue to pin encoding integrity, inline-script parse, no markup rebuild during the page-load text animation, reveal fallbacks, no self-rewriting toggles, no full-viewport backdrop blur, no layout-property transitions on the app shell, lite-mode coverage of the perpetual animations, on-demand PDF loading, init not waiting for deferred scripts, passive scroll/touch listeners, paint-skipped closed panels, and overlay listener cleanup.
- Browser profiling on real low-end hardware is still outstanding — see §4.7.

## 2. Completed features

### 2.1 Foundational static shell

- [x] Basic HTML shell and semantic page structure.
- [x] Landing page at `index.html`.
- [x] Browser application at `app.html`.
- [x] Privacy, license, and trademark pages.
- [x] Skip link, main landmarks, viewport metadata, canonical URLs, and structured data.
- [x] Static hosting configuration through `.nojekyll`.

### 2.2 Base styles and LEDM-responsive layout

- [x] CSS reset and base element styles.
- [x] Shared color, spacing, radius, and typography tokens.
- [x] Responsive layout for mobile and desktop.
- [x] Automatic lite mode for save-data, slow connections, low memory, or low core count.
- [x] Reduced-motion support.
- [x] Existing breakpoints at 520px, 600px, 640px, and 968px in the application.
- [x] Self-hosted assets with no runtime CDN dependency.

### 2.3 BYOK interface and local key storage

- [x] API-key input in Settings.
- [x] API-key input during onboarding.
- [x] Show/hide, save, and clear controls.
- [x] User-provided OpenRouter key sent directly from the browser to OpenRouter.
- [x] Key persisted locally under `documind_api_key_v2`.
- [x] Missing-key and provider-rejection handling in the generation flow.

**Security qualification:** the current key is stored in plaintext `localStorage`. It is local-only, not encrypted at rest. A `BYOKManager` implementation with Web Crypto-based protection is still required.

### 2.4 Core storage logic

- [x] IndexedDB-first notes persistence.
- [x] localStorage fallback when IndexedDB is unavailable or fails its probe.
- [x] Legacy notes migration from localStorage to IndexedDB.
- [x] Save, read, update, rename, pin, delete, search, metadata, and clear operations.
- [x] Note usage statistics.
- [x] Quota and storage-error handling.
- [x] Clear All Data behavior that avoids wiping unrelated origin data.

**Implementation note:** this logic currently exists as the inline `window.DocuMindSave` module in `app.html`; there is no standalone `StorageManager.js` yet.

### 2.5 Additional functionality confirmed during audit

- [x] Local PDF text extraction with pdf.js.
- [x] Inline PDF viewer.
- [x] Summary, Q&A, notes, simplification, quiz, flashcard, and other generation modes.
- [x] Unified generation pipeline with review, revision, validation, and cancellation.
- [x] Explicit generation progress, first-response skeleton, heartbeat feedback, Stop, and low-end animation opt-outs.
- [x] Streaming API responses with buffered rendering.
- [x] Free-model discovery, caching, filtering, and fallback.
- [x] Saved Notes panel with search, pinning, selection, bulk delete, export, and reopening.
- [x] Floating AI assistant with text-selection actions and chat history.
- [x] Mandatory privacy consent flow.
- [x] Multi-step onboarding.
- [x] DOMPurify sanitization and KaTeX rendering for generated content.
- [x] Structural and regression tests for pages, storage fallback, model pricing, and stream cancellation.
- [x] Experimental Long document lab: local text inventory, optional installed model, revisable block notes, issue navigation and full-text export.

## 3. Current tasks

The approved experiment is **Long document lab** (see §7). Tasks 3.1–3.4 are the existing backlog, not part of this change.

### 3.1 Implement and modularize `NoteTaker`

**Current state:** generated outputs can be saved and reopened, but there is no standalone `NoteTaker.js` module or dedicated manual note-editing workflow.

Next work:

- Extract the existing save/reopen behavior without changing stored note shapes.
- Add a focused note editor for creating and editing notes.
- Add autosave with visible save status and failure recovery.
- Support title, content, tags, folder, and pinned state.
- Route all persistence through the storage service.
- Preserve compatibility with generated note types and existing `DocuMindSave` callers.

### 3.2 Build and modularize `AIChatInterface`

**Current state:** a working floating assistant exists inside `app.html` as `window.DocuMindChat`.

Next work:

- Extract the assistant into a standalone ES module.
- Move provider requests behind a shared OpenRouter client.
- Integrate `BYOKManager` for authorization instead of reading legacy globals.
- Preserve streaming, stop, retry, regenerate, copy, clear, and note-context behavior.
- Improve missing-key, invalid-key, offline, rate-limit, and provider-error messages.
- Keep chat persistence compatible with `documind_ai_chats` and note-associated chats.

### 3.3 Optimize CSS animations for low-end rendering

**Current state:** first pass complete (2026-12-08). Lite mode now disables the decorative infinite animations, entrance reveals, layout-animating transitions, smooth scrolling, and the consent-overlay blur instead of only softening shadow tokens. The full-viewport `backdrop-filter` is gone for every device, the shell no longer transitions `padding`/`margin`/`font-size`, the Upload toggle pulses on a compositor-only pseudo-element ring, and the file-list descriptor text now uses clean characters.

Next work:

- ~~Audit animations affecting `height`, `width`, `top`, `left`, `filter`, and `box-shadow`.~~ Done for the shell and overlays; remaining layout animations are the upload-card collapse and the two `max-height` panels, which are intentional and now disabled in lite mode.
- ~~Reduce or disable blur, glow, and continuous motion in `html.lite`.~~ Done.
- Profile the streaming renderer and the final `processFullPipeline` pass on a real low-core device with a long document.
- Verify `content-visibility` intrinsic sizing on `.oc`/`.output-area` does not increase layout shift during long-output scrolling.
- Test on low-core/low-memory emulation and reduced-motion settings.

### 3.4 Harden BYOK storage

**Current state:** the key is readable in plaintext localStorage.

Next work:

- Add Web Crypto AES-GCM encryption when available.
- Store a non-extractable key in IndexedDB and ciphertext in persistent storage.
- Provide an honest session-only or warning-based fallback.
- Migrate the existing plaintext key without logging it.
- Update privacy copy if the storage model changes.

## 4. Known bugs and risks

### 4.1 Minor layout shift on ultra-low-resolution mobile viewports

- **Status:** Known/reported; needs reproducible browser measurement.
- **Likely test sizes:** 320×568 and 360×640.
- **Areas to inspect:** viewport-height layout, `content-visibility` intrinsic sizing, upload-to-workspace transition, saved/settings panels, and floating AI controls.
- **Acceptance criteria:** no horizontal page scroll, no unexpected vertical jump during normal interactions, and usable controls at 320px width.

### 4.2 API-key validation needs better user-facing error handling

- **Status:** Confirmed inconsistency.
- Settings currently accepts any non-empty value.
- Onboarding uses a format heuristic.
- Remote validity is usually discovered only after a generation request.
- **Required improvement:** consistent input validation, clear missing/invalid/rejected/offline states, and a direct path back to Settings.

### 4.3 Plaintext API-key persistence

- **Status:** Confirmed security limitation.
- **Impact:** anyone able to inspect the browser profile or execute same-origin script may read the key.
- **Resolution:** encrypted-at-rest key store plus continued XSS and CSP hardening.

### 4.4 Large inline application script

- **Status:** Architectural risk.
- `app.html` contains approximately 11,000 lines and mixes many responsibilities.
- **Resolution:** incremental module extraction with compatibility adapters; no big-bang rewrite.

### 4.5 Legacy global namespace and inline scripts

- **Status:** Confirmed maintainability and CSP risk.
- The current app relies on classic-script globals and inline scripts/styles.
- **Resolution:** move new code to external ES modules and reduce `unsafe-inline` only after legacy migration.

### 4.6 Existing custom fonts versus bandwidth goals

- **Status:** Design/performance tradeoff.
- The app currently ships multiple self-hosted font families.
- **Resolution:** use system fonts for all new feature UI; review legacy font usage separately.

### 4.7 Test coverage is not yet browser-complete

- **Status:** Known gap.
- Existing tests do not replace real-browser, accessibility, narrow-viewport, or live-provider testing.
- **Resolution:** add module tests and a documented manual browser checklist as features are extracted.

### 4.8 Long document lab: limits and unresolved issues

- **Availability / speed:** only a compatible *already installed* browser `LanguageModel` can write AI notes. Browser availability and throughput are not established on real student devices. Source review is useful without AI but is not AI generation. There is no shipped GGUF runtime.
- **Completeness:** this is English text-layer processing, not OCR. Missing content inside an apparently readable page, reading order, tables, diagrams and math layout may escape detection. The source, records and export consume device RAM. Stop while opening a PDF restarts extraction; a pause after inventory preserves completed blocks in this tab only.
- **Quality:** a re-read by the same model is not independent verification. In a deliberate perturbation check it called even altered data identical. Only use its transcription verdict as an additional veto *after* local equality checks. Normal English paraphrases still rely on heuristics and model judgement. A false claim can pass or a good paraphrase can be withheld. Long tasks, malformed replies and uncertain corrections can leave unresolved blocks. Inspect the originals in the full report.
- **Relevance:** the margin detector can miss irregular running headers or mistake a repeated title for a header. The optional topic filter matches a literal phrase within a sentence, not synonyms, implied references, crossings between blocks or meaning. Ordinary free-form tasks still depend on the model.
- **Retention:** the lab can connect some explicit English definitions to later named examples. It does not understand arbitrary synonyms, unlabelled exceptions, general pronouns, chains of inferences or changes of sense. The detailed retry can be a transcription rather than an explanation. Limited notes may omit coded sequences or cover only measurements and one condition. Narrow synthetic keys do not substitute for independent classroom marking.
- **Scale:** measured primary and released tokens are sums across local passes. They do not imply a larger context, one-shot generation, originality, diversity or accuracy. Short structured self-checks are much easier than synthesizing long prose. Memory still grows with the document; the experiments do not establish viable latency on student hardware.
- **Chapters:** a printed contents list is not proof of a chapter's physical start. The matcher needs at least two labels, a consistent folio offset or explicit headings. Damaged numerals, unusual contents layouts, books without either, or a page whose header resembles prose can yield no boundary, an estimated page or a wrong one. Labels never affect prompts or coverage, but a student can still land on the wrong page. Treat the PDF page number and the printed page number as different.
- **Page reference:** only one page is decoded at a time, at a capped bitmap size, and it is released on close or navigation. On a very low-memory phone, zlib/page rendering can still fail or be slow; the panel then shows an actionable message and keeps the text reader. The image is not analyzed and forms/links are deliberately disabled. A page number typed by the student is physical, not the printed folio.
- **Review warnings and marks:** both warning kinds are page-level text heuristics. A flattened fraction warning can fire on many legitimate mathematics pages (93 here), and damage detection can miss missing glyphs if the text layer silently drops them. Marks are one person's judgement on released blocks in one tab; they are ungraded, unrestricted and not evidence of correctness. "Explanation" availability is based on source-wording and limited-result flags, not an independent judgement of quality.
- **Evaluation scope:** the key covers three editions, 27 claims and chapter starts. It cannot detect an omission that was never keyed, a subtly changed relationship that keeps the same words, or a genuine explanation phrased like the source. `needsIndependentMark` is deliberately unmarked. There is no completed full-book AI run or browser-model result in this increment.
- **Separate legacy issue:** in a controlled PDF fixture, the standard Extract path attempted a same-origin image load for text resembling an image tag. The lab rendered the same input as plain text without a request. Review the existing extraction renderer separately; no change to its sanitization in this experiment.

## 5. Next steps

1. **Independent evaluation:** keep the lab opt-in. Source-page boundaries and selected claims are now keyed for three real Class 9 editions. Still test an unseen student PDF, the student's actual task and an installed browser model on target hardware; compare chapter labels, page warnings and manual marks with a teacher's own review. Grade incorrect, missing and withheld statements separately. Measure original explanations apart from exact transcriptions and repetitive question forms. Do not broaden the rollout on synthetic scores alone.
2. Keep the existing cloud workflow available. Wait for separate approval before starting `NoteTaker` or its storage integration.
3. In parallel only if requested, prepare the `AIChatInterface` extraction plan and provider-client boundary.
4. Add focused tests before changing storage or transport behavior.
5. Address ultra-low-resolution layout shift and API-key error states as part of the relevant feature work.
6. Keep [ARCHITECTURE.md](ARCHITECTURE.md) synchronized as files and data flow change.
7. Update this log after each completed increment.

## 6. Definition of done for the next phase

The next phase is complete when:

- [ ] `StorageManager` owns note persistence and preserves existing data.
- [ ] `BYOKManager` centralizes key state and uses encrypted storage where available.
- [ ] `NoteTaker` supports create, edit, autosave, reopen, tags, folder, and pinning.
- [ ] `AIChatInterface` preserves current chat features through a provider-client abstraction.
- [ ] No duplicate source of truth exists for notes, chats, models, or keys.
- [ ] Existing public APIs remain compatible or are migrated with tests.
- [ ] API-key errors are consistent and actionable.
- [ ] The 320px layout has no horizontal overflow or unexplained interaction shift.
- [ ] Lite and reduced-motion modes avoid nonessential repaint-heavy effects.
- [ ] `node --test tests/*.cjs` passes.
- [ ] Manual keyboard, mobile, storage-failure, and network-failure checks pass.

## 7. Change log

### 2026-12-12 — Long document lab: short passages for a small on-device model

**Changes**

- Added an optional **Short passages** control to on-device AI notes (off by default, disabled in source review). It groups the reader's statement spans into units of at most four statements or about 700 UTF-8 bytes, whichever comes first, and still respects the 2,800-byte block ceiling. Units keep the page's exact bytes and UTF-16 offsets, so quotations, corrections, page references and the PDF viewer continue to address the original text; PDF line wraps stay inside a unit instead of becoming separate blocks. Self-check questions keep their one-statement behaviour and do not combine with this option.
- Added a finished-run status for the common small-model outcome: when more than half of a job's passages produced no draft, the lab now says **Most passages produced no study note** and suggests a larger installed model, a shorter PDF or Source review instead of reporting a quiet success.
- Extended the development harness: `KYRO_TEXTBOOK_SHORT=1` reads a slice into short passages, the JSON summary reports `short`, and the study harness keeps `shortBytes` through a page slice.

**Real on-device slice trials**

Same model, reader, 4,096-token window and 512-token writer as the negative trial above. Qwen3 0.6B Q4_K_M (`ac2d9771…524a`), two threads, greedy constrained JSON. These are single-page slices, not chapter or book runs.

- **Grouped short passages**, Economics page 15: 12 blocks, **4 released**, 6 withheld, 1 with no draft, 8 flagged, 4 source-wording notes. 50 passes, 635 primary / 228 released / 228 restated measured tokens, peak 765, 358 s, 1.44 GB high-water mark, digest `e6b0ad77c546…`.
- **Single-line fragments** (experiment, not the shipped mode): the same page split at every physical line gave 45 blocks, 16 released (15 source-wording), 26 withheld, 1 with no draft, 101 passes, 646/147/130 tokens, 472 s. The released notes were line fragments such as a wrapped clause, so this was rejected as output quality even though more blocks passed the gate.
- **Page-sized notes** from the earlier fair-budget slice were 7 blocks over pages 15–19 with 1 released. Normalised per page, short passages released about 4 notes where page-sized blocks released about 0.2.

**Reading:** shorter writing units do raise coverage on this device: the model stops returning nothing for most pages, and the release gate accepts more blocks. They do **not** produce better explanations with this model. Every note released from the grouped run repeated source wording, the one keyed claim on the page was still withheld, and six blocks were withheld for failed checks. Short passages are therefore an optional completeness fallback for a very small installed model, not evidence of real textbook notes. A larger model or a better writer remains the open problem.

**Browser checks**

- New scripted-adapter check (`book-short.mjs`, not committed): Short passages was disabled with AI off, enabled with AI on, and a one-page PDF with ten printed lines became 3 blocks instead of 1 full-page block; all 3 released with the adapter, and **New run** left the option unchecked. A separate mixed-notes probe confirmed the new **Most passages produced no study note** status and its suggestion text.

**Regression checks**

- `node --test tests/*.cjs` — **193/193**, including a lossless short-passage test (wrapped lines kept in one unit, exact bytes and offsets, block ceiling, invalid budget) on top of the 192 from the chapter-review work. `git diff --check` passes. No new dependency, storage key, CSP change or network request.

**Limits**

- The short-passage trial is one page on one book. It cannot show that the option helps on Science or Mathematics, where tables and formulas dominate, and it does not fix explanation quality: all four released notes copied the source.
- Short passages multiply the number of model passes (12 short blocks instead of the single page-sized block on page 15, so the same page costs about twelve writing attempts), so a whole book would take proportionally longer. There is still no low-end-browser or 2–4 GB device measurement.

### 2026-12-12 — Long document lab: chapter review on real Class 9 textbooks

**Changes**

- Added **Chapters & pages** to the Long document lab. It reads a named contents page, wrapped rows and dot leaders, then matches printed page numbers to physical PDF pages using repeated running titles and footers. A nearby real heading wins over arithmetic; otherwise the page is labelled **Estimated**. Without a contents list it uses explicit edge headings, and with neither it reports one unlabelled section. Chapter labels are navigation only: they are not evidence, are not added to AI notes and never skip a page or change coverage.
- Added a one-page PDF reference. **View PDF page** opens only the current block's file on demand, always uses the files the job was opened with, and marks older notes as a different selection instead of rendering the new PDF behind them. It draws one page to a capped canvas with no annotation, link or form layer, and aborts/destroys the worker on close, selection change, New run or stop. A page with no extracted text can be viewed for comparison while the block reader is hidden. It is not OCR: the page image never enters the source text or the model.
- Added a release-gated review snapshot. It counts pages, pages without study text, margin-only blocks, released/withheld/no-draft blocks, source-wording restatements, limited results and two warning kinds: characters touching words (**damaged text**) and formulas spread over several lines (**possible flattened fractions**). A run of separator control characters between lines is not damage. The earlier warning treated separator runs as damage and reported 92 Science pages and 93 Mathematics pages as risky; those counts are now separated. Real counts: Economics 0, Mathematics 93 formula pages / 0 damaged, Science 16 formula / 5 damaged.
- Added **Your check for this block** after a finished on-device job. One mark per released block: clear explanation, accurate facts only, missing detail or incorrect. "Clear, accurate explanation" is unavailable when the released body repeats source wording or is a limited/question result. A mark labels the reader and downloads only; it cannot release a withheld draft, clear a flag or alter notes, counts or prompts. Marks live in the tab and disappear with the job.
- The download now always ends with the review summary (chapters, warnings, counts, marks). **Include originals, evidence and checks** still adds the full appendix. Chapter titles remain out of AI study text.
- Fixed a real-book margin problem found on the first NCERT PDFs: a page carrying only a paired publisher stamp (`© …` followed by `not to be republished`) was counted as readable source text. The lab now treats that pair as an edge margin inside the reading, keeps the complete original page and all block offsets, and still keeps an unpaired credit line or an interior notice. This recovered 37 stamp-only pages across the four books as pages without study text instead of lesson text.
- Added a development-only evaluation harness. `tests/evaluate-textbook.mjs` checks a local PDF through the real reader and job; `tests/textbook-key.mjs` stores physical chapter starts and 27 selected claims for three editions, each with page, UTF-16 offsets, a SHA-256 prefix of the unmodified span and a criterion. A claim only counts at that page, block and offset. A released body that copies the primary is **source wording**, not explanation; different wording is **needsIndependentMark** (neither an automatic pass nor fail); a flattened fraction is **checkPrintedFormula** and is never guessed. Statuses also distinguish pending, withheld, no draft, outside topic, corrected reading, split span and a changed edition.

**Real source review**

Four complete Class IX PDFs from a public mirror of NCERT books, read with the vendored pdf.js in Node. Hashes were recorded before evaluation and are not committed. These are source-only jobs: no model was run for this table.

| Book | Pages | Blocks | Ready | Flagged | Pages without text | Sections | Chapters match key |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| Economics | 68 | 88 | 86 | 2 | 3 | 5 | yes (4/4, pages 15, 30, 43, 56) |
| Science | 232 | 312 | 308 | 6 | 4 | 17 | yes (15/15) |
| Mathematics | 356 | 377 | 343 | 43 | 30 | 19 | yes (15/15; chapter 1 page estimated) |
| Contemporary India | 73 | 97 | 95 | 2 | 3 | 8 | not keyed |

- All three keyed editions matched the hand-located chapter starts (`boundariesMatch: true`). Economics recovers the damaged `CHATPER 1` contents row. The 27 claims were all still present at their recorded offsets. In source-only mode 25 return `sourceOnly` and the two printed fractions (`average speed = …` and `P(scoring …) = …`) return `checkPrintedFormula`; the harness refuses to credit a fraction that the text layer flattened.
- Page warnings: Science 5 damaged pages (real control characters touching words) and 16 possible formulas; Mathematics 93 formula pages and no damage. Economics none. The 93 Mathematics pages are a warning to compare formulas in the PDF, not 93 errors.
- Reading time and peak Node memory: Economics 1.6 s / 135 MB, Science 10.6 s / 244 MB, Mathematics 5.3 s / 157 MB, Contemporary India 3.3 s / 225 MB. A single page bitmap is rendered only on request; this table does not include the model or a browser.

**Real on-device trial (negative)**

- A full-book CPU run used Qwen3 0.6B Q4_K_M (SHA-256 `ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a`), two threads, greedy constrained JSON, detailed notes, the same reader, a 4,096-token window and a 256-token writer. It visited all 88 blocks in 3,707 s. Only **3 blocks released** a study body (274 measured tokens, every one matching source wording); 11 drafts were withheld and **72 blocks had no draft** (2 of them margin-only). All 18 keyed claims failed to reach the reader: 17 had no draft, one was withheld. 473 passes, peak 1,111 measured tokens, 1.52 GB process high-water mark.
- The first run also used the old harness cap of 96 output tokens for **every** non-`write` step, including grouped recovery notes. That was a harness limit, not an engine or model limit, so the result above cannot be blamed on the model alone. `tests/gguf-runtime.mjs` now applies the 96-token short cap only to `check` and `comparison` formats; note, question and recovery formats receive the writer budget.
- A targeted rerun used pages 15–19 (7 blocks) with 512 writer/recovery tokens and the same window: 330 s, 4 written, 3 withheld, **1 released** (49 source-wording tokens), 3 blocks with no draft. Of the 5 keyed claims on those pages, 3 had no draft and 2 were withheld. 36 passes, peak 1,266 tokens, 1.43 GB high-water mark. `KYRO_TEXTBOOK_PAGES=15-19` reproduces the range; the run reports `slice: true` and no boundary verdict.
- **Reading:** on this real textbook, with this 0.6B model, the release gate almost never accepts a note and no keyed claim was released. Chapter navigation and the review counts worked; the failure is in writing/coverage, not in finding the pages. The passages are roughly 1,300–2,700 characters and the model often returned an empty or malformed draft, too little content, or claims the checks rejected. A larger installed model, smaller writing groups, or a higher writer budget are the next things to test. This is not evidence that every on-device model fails, and previous synthetic successes are not evidence for real textbook notes.

**Browser checks**

- Chromium 141 against the real Economics PDF at 1280×900 and 360×740. Opened the chapter list, jumped to Chapter 2, rendered PDF page 30 to a 1029×1456 canvas, closed it, jumped by page number, viewed the blank first page as a comparison image, and downloaded both the short and full reports. Checked chapter names, page ranges, `Estimated` flags, warning text and the absence of marks in source review.
- The 360 px layout had no sideways scrolling, a 44 px summary target and a page image that stayed inside the panel. A 640×450 viewport (approximating 200% zoom) also had no overflow. Keyboard: Enter opened the disclosure, Enter on a section moved focus to the block selector, View PDF page focused Close and closing returned focus to the opener. Reduced motion and `lite` mode were active; the panel adds no animation.
- With a scripted installed `LanguageModel` adapter, AI mode released three sample blocks and enabled the grade control. Source-wording notes disabled "Clear, accurate explanation"; marks followed their block across Next/Previous, the short download included both marks and the review summary but no originals, and reloading left no guide or marks. This exercises the release gate and UI, not real browser inference.
- A non-PDF file ended with an actionable status, no chapter panel, no page view and no page errors. No external requests were made.

**Regression checks**

- `node --test tests/*.cjs` — **192/192**, including 16 new tests: chapter intervals from contents/folios/headings and multiple files; warning separation; release-gated marking and export isolation; paired stamp trimming with offsets, interior text and prompts; and offset/digest claim marking with split spans, withheld, pending, outside, corrected and formula states.
- `git diff --check` passes. No new dependency, storage key, provider endpoint, CSP change, analytics or network request. No PDF, model weight or answer key text is shipped.

**Limits**

- Chapter detection is a heuristic over the extracted text layer. Scans, unusual layouts, damaged numerals and books without a contents page or headings can produce missing or estimated boundaries; 30 Mathematics pages had no selectable text at all.
- The evaluation key covers three editions and 27 claims. It checks those claims and chapter starts, not every omission, relationship, exception or explanation, and it does not prove accuracy on an unfamiliar edition.
- The only completed full-book on-device trial released 3 of 88 blocks and none of the keyed claims; a fair-budget 7-block slice released 1. There is still no installed-browser or low-end-device performance evidence, and image-only pages, diagrams and scanned formulas are not read.

### 2026-12-12 — Long document lab: fidelity and measured output

**Changes**

- Added **Detailed notes** (default), **Concise notes** and **Self-check questions** to on-device processing. The same final release rule controls the reader, token totals and downloads. A flagged AI draft still has no study body. The user can visit limited results separately, open answers and coded rows, and see how much released text uses source wording.
- Added statement coverage checks and stricter grounding for names, links between subjects and properties, direction, uncertainty, conditions, citations and numeric assignments. A quote and a clean model review cannot override local rejections. Duplicate or unexpected response keys cannot hide an objection. Corrected the handling of PDF column spaces and repeated table headers. Check duplicate measurements, unit case (even inside earlier meanings), decimal precision, fractions, compound units, exponents, ratios, delimited table cells and unlabelled row order. Bound short lists by statement count as well as bytes.
- When ordinary writing fails, detailed recovery asks the writer for smaller, exact groups with literal evidence. No failed group is filled in by the app. For long runs of single-letter observations, check every returned letter in order and put each verified run beside the corresponding statement. Reject an incomplete run rather than publishing a prefix. An omitted run or measurements-only result prevents a `complete` report. This can be slow, and the result is often source wording.
- Self-checks use statement-level blocks. Both visible fields come from one writer response; the model reviews them together. Earlier definitions still take priority over a bare question. Count only released fields on the latest visit, not citations, prompts, checks, discarded drafts or an older reading after a correction.

**Evaluation method**

- [Architecture §5.5](ARCHITECTURE.md#55-long-document-lab-experimental) documents commands and limits. The optional CPU tests use external weights and `node-llama-cpp` 3.22.4; there is no new shipped dependency, API, storage or download. They compare writer and reviewer strings to the actual bodies released by `DocumentJob`. The keys are deliberately strict, but these synthetic documents informed development and are not held-out evaluations.
- Qwen3 0.6B Q4_K_M, SHA-256 `ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a`, 8,192-token window, two threads, greedy constrained JSON, at most 256 writer / 96 reviewer tokens (192 writer for the small smoke check). The initial detailed pass already released 20/20 notebook blocks and 10/10 sensor blocks with all annotated measurements, but omitted long letter sequences on eight pages in each. This was **limited** coverage. An initial attempt to copy long unbroken sequences repeated letters and was rejected. Short groups helped; failed attempts never count as study text.
- **Dense numeric table:** the first writer invented a description and citations. The replacement kept every cell, but an invalid free-text review withheld it. With the explicit transcription comparison contract, the 24-row test released **48/48** measurements with labels, order, repeated values, precision and units. 509 primary → 509 released tokens, all source wording; 9 passes, peak 1,075 measured tokens, 83 s initially and 90 s on the fresh rerun. Do not interpret this as proof of model judgement: the same model also returned `identical` on deliberately altered pairs in isolation. The verifier compares the entire assembly *before* invoking it. Neither a differing verdict nor an invalid response is converted to an approval.

**Detailed coverage**

- The first grouped run still failed on two notebook pages and five sensor pages. Retrying with different spacing or a format example fixed these cases without allowing a wrong letter. To test the change, a temporary CPU harness reused the first recorded response for each identical `(block ID, phase, format, SHA-256(prompt))` in those runs and decoded every missing prompt with the same weights. The notebook used 124 recorded responses + 10 fresh decodes; the log used 88 + 45. These were **checkpointed** trials, not new end-to-end timings. The standard test commands do not use this harness.

| Detailed test | Released blocks | Labelled results | Restrictions | Exact ordered observations | Passes · peak tokens |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Notebook | 20/20 | 16/16 | 8/8 damp-filter rules | 32/32 rows · 8,192 letters | 134 · 1,495 |
| Sensor log | 10/10 | 24/24 | 8/8 moving-balance rules | 24/24 rows · 8,640 letters | 133 · 1,464 |

- **Fresh reruns on the revised code:** no cached answers. The two-block correction passed in 23 s, the table in 90 s, the 20-page notebook in 818 s and the sensor log in 973 s. All four reproduced the same ordered study texts as the earlier checks. Notebook digest `866dc78d91bc82e216b9f0a3c5a921d9b1042da9af2d2ae0d413b6480bf7c640`; sensor digest `4a4bf923f186f2ff9cdd510f707e3148583595227a2f4a4dfb59b5a0d3f37a07`.
- **Notebook:** previously 11/20 released and 4/16 masses in the semantic retention trial below. The new run kept 4/4 definitions, 7/7 explanations (five explicit consequences), 6/6 attached exceptions, 3/3 updates from 12 to 18 minutes, and the unrelated control. Zero scored wrong bindings, stale readings or control leaks. Of 5,389 released tokens summed by block, **5,241** were source restatements. The other six blocks explain earlier meanings. **Sensor log:** previously 6/24 labelled results in the released notes; now all 24 with their proper sample. All 5,352 released tokens used source wording. Both scored `complete: true`, with zero limited or flagged blocks. Copying observations accurately is useful for revision, but it is not original prose.
- **Browser integration:** Chromium 141 with generated PDFs, the real pdf.js reader and a test `LanguageModel` adapter. For the notebook, sensor log, table and two-block correction, matched every serialized prompt to its recorded CPU answer and used the original model tokenizer. All 283 passes matched and all 33 downloaded bodies agreed with the checked releases. This is an integration replay, **not** an installed browser AI benchmark.

**100K-token input and output — passed on structured self-checks**

- A full CPU inference run used SmolLM2-135M-Instruct Q4_1 (SHA-256 `b179c9523d0e6a0f98a330c7562b682750a6f8c8c15e5bc70ea373728110db53`). One resident model, two threads, serial calls on separate 4,096-token writer and reviewer sequences, greedy decoding, 112 / 64 output caps. `tests/scale-study.mjs` supplies 128 synthetic pages, 32 stations × 68 years × two measurements. `tests/long-gguf.mjs` includes three fixed demonstrations in the task; the grammar specifies **only** JSON shape. No answers were inserted by the app.

| Measurement | Observed |
| :--- | ---: |
| Source, tokenized as a document including line breaks | 106,623 tokens |
| Primary text sent to the writer, summed once per passage without separators | **102,272 tokens** |
| Distinct observations visited / checked / released | 4,352 / 4,352 / 4,352 |
| Actual writer decodes including JSON, citations and rejected attempts | 181,561 tokens |
| Study bodies tokenized together including separators | 133,570 tokens |
| **Scored generated fields only**, no separators, prompts, citations, reviews or rejected drafts | **124,867 tokens** |
| Wrong pairs on the independent key / copied fields / repeated questions or answers | 0 / 0 / 0 |
| Writer + reviewer passes · peak measured prompt + reply | 8,710 · 444 tokens |

- First drafts were **not** perfect. The reviewer returned no objections when the writer substituted a year for a rainfall amount (`D1:P81:B19`), omitted a station from the answer (`D1:P81:B27`) and wrote 198 mm instead of 184 mm (`D1:P98:B17`). The local checks rejected all three. Their replacement pairs matched the key. Only the final released fields count. There were 4,355 writes and 4,355 reviews. The CPU process reported 9,892 seconds including pauses for other experiments, peak 540,576 KiB. Not a browser speed or RAM estimate.
- The real run started before the final checks and stricter scoring assertions were added. Rechecked the captured returns in order on the revised code, requiring a match on ID, phase, format and SHA-256 of the prompt for **8,710/8,710** calls. Verified 4,352 distinct questions and 4,352 distinct answers, exact current writer and reviewer provenance, `complete: true`, and the study export. Separately loaded the same 128 pages as a generated PDF in Chromium 141. A test adapter used the actual tokenizer and required every prompt hash and schema to match the CPU run. All 4,352 downloaded pairs passed the key in order. Both audits gave SHA-256 `6a135201c401937c8f18b0a1edf527949068618bead3d806f27e1acbe43d29a2` over ordered ID, passage and study body triples. These checks are replays, not two more generation runs.
- **Scope:** five phrasing patterns after replacing station names and numbers. This demonstrates cumulative model generation and faithful export on repetitive, structured observations. It does not demonstrate 100K tokens of varied explanatory prose, a 100K context, perfect factuality on unseen PDFs or an installed browser model's performance. The app still requires human review.

**Regression checks**

- `node --test tests/*.cjs` — **176/176**, including 41 new fidelity tests. Tested false claims with only source words, role reversals, review leakage, unit changes inside a definition, swapped labels, malformed/duplicate keys, grade and symbol boundaries, omission, recovery budgets, stop/resume and download isolation. Deliberately changed one cell at a time in the 24-row fixture. **All 48 corruptions** were withheld before a model could call them identical. Also recovered all 200 short labelled rows and 192 unlabelled readings in order with a scripted writer. These are regression checks, **not** model inference.
- The previous scripted scheduling test still processed 122,904 source words and 107,544 draft words with 5,120 observations. It caught both planted errors, 1,038 passes with a peak of 3,668 **bytes**. Neither the word counts nor the byte budget are model tokens.
- Separate layout and failure tests used generated PDFs and a simulated `LanguageModel` at 320×568, 360×640, 640×425 and 1280×850 (also 2× zoom), including reduced motion, lite mode and keyboard navigation. Checked pause/resume, a failing runtime, earlier definitions and corrections, limited and withheld drafts, answers, downloads, disclosure of source wording, literal HTML, released sessions and storage isolation. No page errors or external requests. A three-page pdf.js fixture retained the column gaps in all 24 data rows. These tests do not establish performance or model availability on student devices.

### 2026-12-12 — Long document lab: semantic retention across windows

**Done**

- Added a source-only meaning index within each PDF. A later exact use of an explicitly defined term can bring its predicate and a named restriction, not an unrelated paragraph or another model draft, into the writer and reviewer. **Exact topic** keeps its literal boundary. Source review remains non-AI.
- For simple assignments to a named subject, the writer can state what the definition implies for that subject. Otherwise it can explain the term inline. Check the subject and complete predicate, including conditions, and the primary citation. An explanation on the wrong subject, a detached glossary, a stale measurement or a missing exception is not sufficient. No new weights, remote inference, storage or replacement of the cloud workflow.
- Track both the meaning and any separately named restriction as dependencies. Revisit uses on a correction and reconcile newly introduced terms and ambiguity. A conflicting source can withdraw an otherwise reviewed note. **Next linked note** visits released results, with expandable source wording. The full audit identifies the source IDs separately from the study text.
- Added a bounded retry for a single restriction with multiple labelled measurements. The model writes the condition, observations and citation in separate fields. The condition and measurements have to survive in the answer itself; neither a citation nor the ledger can supply a missing answer. Strengthened checks for swapped exceptions and unsupported explanations appended to a real statement.

**Controlled comparison**

- The same 20-page synthetic field notebook, task and hand-authored key were used on the merged engine (`62e23d2`) and the revised engine. The notebook has 9,025 tokens. Eight intervening ground-cover surveys alone have 8,876 tokens, exceeding the model's 8,192-token context. One application precedes this gap and six follow it. Much of the length is coded observations, not ordinary prose. The fixture informed development; this is not a held-out evaluation.
- Qwen3 0.6B Q4_K_M on CPU, two threads, greedy constrained JSON, fresh history per pass, maximum 256 writer / 96 reviewer tokens. Same local GGUF (SHA-256 `ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a`). See [architecture §5.5](ARCHITECTURE.md#55-long-document-lab-experimental) for reproduction. Scores below count final model text only. Neither traversal, flag messages, original text in the report nor evidence count as notes.

| Field notebook | Merged | Inline explanations | Named consequences + inline fallback |
| :--- | ---: | ---: | ---: |
| Blocks checked / drafted / released, of 20 | 20 / 16 / 6 | 20 / 20 / 11 | 20 / 20 / 11 |
| Tokens in selected drafts / released notes | 719 / 165 | 578 / 261 | 581 / 264 |
| Released definitions on their own pages | 3/4 | 3/4 | 3/4 |
| Released examples explaining their term | 0/7 | 7/7 | 7/7 |
| Of those, explicit consequences for a named sample | 0 | 0 | 5 |
| Attached exceptions / corrected uses, released | 0/6 · 0/3 | 6/6 · 3/3 | 6/6 · 3/3 |
| Correctly labelled masses, drafted / released | 8/16 · 2/16 | 14/16 · 4/16 | 14/16 · 4/16 |
| Verbatim damp-filter restrictions, drafted / released | 2/8 · 1/8 | 7/8 · 2/8 | 7/8 · 2/8 |
| Local passes / peak measured prompt + reply | 67 / 1,495 | 69 / 1,495 | 69 / 1,495 |
| Processing seconds | 605 | 624 | 634 |

- The first revision used parentheses for all seven applications. Added a distinct test for an explicit consequence. The later run retained five consequences plus two parenthetical explanations. For example: “Sample Lotus has an amber tag, so Sample Lotus needs 18 minutes of shade unless the lid is sealed.” The edit was to page 1, after the examples had been read. Only page 1 and its uses on pages 5, 14 and 18 needed a second visit. Every original passage reached a writer. The final 634 s rerun reproduced all eleven released bodies from the 642 s run. It checked every selected draft against the actual model reply on its current visit and confirmed **3/3** changes from 12 minutes in the earlier drafts to 18 in the released examples. The peak process size was about 1.76 GiB including model and native runtime, not a browser memory estimate.
- Manual inspection found an unsupported explanation about recovering from a game in a merged-engine note on rest intervals. The revised note kept the actual six-hour pause and rain exception; no similar addition stood out in the eleven released notes. Two releases repeated their entire effective page verbatim, and the others also reused source wording. No keyed swapped subjects or obsolete quantities in the release. The similar, unrelated brass tag was **withheld**, not a successful control answer. The answer key alone would not catch the original invented sports explanation.
- Nine blocks still withheld: six measurement pages, the standalone infiltration explanation, the brass tag and the erratum itself. Source memory can still use the actual infiltration definition and apply the edit. Only two of eight survey pages supplied usable measurements. Their **Condition and measurements only** label identifies limited coverage; the results say nothing about retention of every trace. Reviewer failures included echoing valid results as objections and responses that could not be checked. Rejected a more permissive review prompt that accepted a deliberately reversed restriction and wrong mass.

**Verification and regressions**

- `node --test tests/*.cjs`: **135 passed, 0 failed**, including 26 new tests for the key, recall, corrections, attribution, negative examples, citation support and measurement recovery. Included the new module in the lab's no-network/no-storage check. `node --check` on changed modules and tests, `git diff --check` clean. The scripted 515-block test still flagged both planted mistakes; its 122,904 input and 107,544 draft **words** are not real inference.
- **Separate real-model check:** two synthetic school booklets, 11 short pages in all, task “Make simple revision notes for my class.” The same club's coral stamp meant 11 library passes in one file, 3 notebooks in the other. Both examples kept the right condition. A separate exception changed from winter to spring; the hikers' note updated too. Initially 5/11 were released, **including an error**: the writer repeated a reviewer’s invented description of the stamp. Added a check for feedback labels and copied unsupported review sentences, even when the next review passes. The rerun withheld that note, retaining all three correct links: **4/11** releases, 46 passes. Transpiration and the unrelated sticker still failed. This small transfer check tests isolation, not document length. The same false release was also tested with a simulated browser model at 320px and desktop widths.
- **Older sensor regression, real CPU:** an experimental retry that treated single letters like names dropped released measurements from the merged engine's 6/24 to **0/24** despite 24/24 correct draft assignments. Retained the ordinary full-label retry for short IDs and restricted the new path to distinct names. The 9,360-token rerun restored **6/24** with the right samples in released notes, not an improvement over the reference. 24/24 in drafts, two verbatim restrictions in the release, 10/10 written and checked, 3/10 ready, 614 draft vs 124 released tokens, 35 passes, peak 1,542 tokens, 564 s. The two-page smoke test also released the corrected example (120 km in 3 hours) and withheld the erratum. The review requirement was not relaxed.
- Reproduced and fixed an edit that reordered two disagreeing definitions, causing an intervening use to lose the warning. Lookup now checks physical order before choosing the longest name. Tests also reject a quote supported only by words in an earlier definition, a conclusion drawn from a negative observation, and two glosses on one occurrence instead of one on each subject.
- Chromium 141 with generated PDFs (8 + 2 pages) and a **simulated** browser `LanguageModel`: 320×568, 360×640, 640×425, 1280×850 and 200% CSS zoom, lite and reduced motion. Checked keyboard navigation and focus, corrected meaning and restriction evidence, same-name isolation, Next linked note, one deliberately wrong answer withheld, both downloads, limited-scope labels, exact topic, source review, pause/resume and a private model failure. No horizontal overflow, page errors, external requests, unclosed sessions or changes to unrelated local storage. This did not test a live provider or an installed browser model.

**Bugs / next task:** see §4.8. The gain is for explicit English definitions and strongly constrained use patterns. It is not proof of general semantic reasoning, a bigger context or 100,000 tokens of new writing. Test a separate, independently marked classroom document and measure false releases as well as false rejections before expanding use.

### 2026-12-12 — Long document lab: accuracy fixes

**Reported:** unrelated material appeared in the results. Reproduced with two short PDFs sharing a class header: a history block became support for a science passage, page labels were detected as figures, and an unrelated sentence with “The” as its citation passed an otherwise empty model review.

**Done**

- Kept the original PDF text and addresses. The reading now hides recognized folios and repeated margins within each file, preserves numeric rows, prefers sentence boundaries and keeps likely wrapped statements together for checks. Neither the model nor a detected figure can make a page header into a cross-file reference.
- Separated navigation from model context. Source keywords link only within one PDF and never feed the writer. Only explicit references and continuing passages can supply context. Reviews, repairs and corrections use the primary passage without optional excerpts. A malformed initial answer now uses the existing retry for one citation without clipping the primary or stitching together partial JSON. A single missed condition can be quoted back to the writer for repair; it is not spliced into the notes.
- Added whole-span quote checks, relevant evidence checks and clause-level comparisons for unrelated additions, simple substitutions, swapped values, polarity and equations. No new inference service, model download, storage or change to the cloud workflow.
- Added **Exact topic** and **Next match** to both modes, including offline Source review. Only sentences naming the topic qualify. Other blocks are marked outside the topic, not AI failures or missing source text. They still participate in corrections, final comparisons and the full report. The default is the whole document.
- The reader and downloads share a release rule. AI drafts remain provisional until final comparisons finish. Drafts with unresolved issues, invalid reviews or missing evidence do not appear as study notes. The source report is separate, and a previous run is identified if the workspace upload has changed. **New run** uses the current selection. Source review is not generated content.

**Verification**

- `node --test tests/*.cjs`: **109 passed, 0 failed**. Added 21 regressions for engine and adapter boundaries. Strengthened the scripted benchmark to require detection of **both** planted errors and to exclude both affected blocks from the study export. Checked changed module syntax and whitespace with `node --check` and `git diff --check` plus the new module's whitespace and architecture entry.
- **Scripted, not AI:** 515/515 readings checked (122,904 source words, 107,544 raw draft words; 1,038 scripted passes). Both the changed measurement and the wrong material name were caught despite a reviewer reporting no issues. 513 blocks were released; the two withheld blocks contained 20 cards, so 5,100 of the 5,120 test cards remained in the study download. The independent draft scorer still sees the two planted errors.
- **Chromium 141:** keyboard and focus return, mobile (320×568, 360×640), compact and desktop layouts, 200% CSS zoom, lite and reduced motion. Exercised PDF cancellation, sample, issue navigation, a changed upload, mixed PDFs, margin-only and blank pages, both downloads, exact-topic navigation with and without matches, and a simulated browser model with a bad answer, valid repair, quoted focus, malformed response, pause/resume and private failure. With no AI notes passing checks, only the report was offered. Checked plain-text rendering, unrelated storage, saved note count and zero external requests in lab-only sessions. No installed browser model or provider was used.
- **Non-AI PDF tests:** 303 pages, 102,635 study words, 303/303 blocks with text and no flags or gaps. The first calculation updated to 40 km/h, the last measurement survived, and originals including suppressed headers and the original duration were in the report, not the clean reading. A separate four-page PDF narrowed to two passages on evaporation, without the treaty date, astronomy or an unrelated calculation in the study text. A nonexistent topic showed no matches and offered only the report.
- **Real local CPU smoke:** Qwen3 0.6B Q4_K_M, 8,192-token context. Both passages had drafts in eight local passes; the corrected example passed the release checks, and the erratum draft was withheld. The optional test now distinguishes raw draft metrics from released notes and requires the corrected example to pass the release rule.
- **Four short classroom passages:** the same local weights on synthetic biology, geography, boiling point and optics examples. In one case the reviewer put “No factual errors found” in its error list, and the writer echoed that message instead of the lesson. The job now uses the remaining attempt to recheck an otherwise clean draft, without changing its contents. A second ambiguous review still fails. The rerun released 4/4 in nine passes. All four answers repeated the short input passages verbatim; that does not demonstrate original explanations. Added a simulated Chromium check and automated tests for approvals, repeated objections and failed rechecks.
- **Why two retry paths:** with just the short-response retry, 10/10 blocks of the synthetic sensor test had drafts with 24/24 mass/unit pairs, but only the speed example passed review (0/24 released). Asking for a literal condition after *any* failure raised releases to 3/10 but broke the draft gate: 8/10 drafts, 18/24 pairs in drafts and 6/24 released. A truncated answer cannot identify a specific missing condition. The retry now distinguishes an unparseable initial response from a parsed draft with an omitted restriction. Simulated Chromium and adapter tests exercise both cases, including a malformed answer for a passage containing a restriction.
- **Dense sensor regression:** Qwen3 0.6B Q4_K_M with `KYRO_GGUF_SHEETS=8`, the original 8,192-token context and short decode caps. 9,360 source tokens, 10/10 blocks drafted and checked, 35 local passes, peak measured prompt + reply 1,542 tokens. 614 draft tokens contained all 24 expected mass/unit pairs on the right pages. **Only 3/10 drafts passed** (corrected example and two logs): 124 released tokens, **6/24** mass/unit pairs. Seven were withheld, not treated as correct or filled in from the source. The optional test now fails if a sensor run retains no expected pair in *released* notes, in addition to the existing draft gates. These numbers do not score correct sample attribution or meaning.

**Bugs / next task:** see §4.8. Dense material can still yield very sparse AI output. Test with an affected study PDF and the student's actual instructions if available. The separate cross-window semantic retention research was subsequently approved.

### 2026-12-12 — Long document lab (experimental)

**Done**

- Added **Long document lab** to Upload and Notes. Use **Try a sample → Review sources** for a no-model demonstration, or choose English text PDFs. The separate AI option uses an already available on-device model and accepts per-passage instructions. No model download, cloud fallback, key, new storage or backend.
- Added a source inventory, token-budgeted controller, quote/relationship memory, revision-aware generation memory and verification checks. The job visits every detected block, then revisits affected records and compares final readings. Detected facts stay accessible even if a model does not cite them; they are never counted as generated output. A later explicit correction changes the sample from 120 km in 2 hours to 3 hours; the calculator gives **40 km/h** while the original remains inspectable. Ambiguities and conflicting readings are flagged rather than treated as corrections.
- Added safe, paginated review, pause/resume in the same tab and complete `.txt` export of records, pending states and originals. Background OpenRouter catalogue discovery starts on regular Extract instead of on page load, and waits or skips while the lab is open. Settings can still refresh it. The provider endpoints, generation pipeline, CSP, consent and stored note schema are unchanged.
- This is **one local job with multiple internal model passes**, not one unlimited forward pass or a change to hosted model limits. The target of 100,000 input and 100,000 newly generated tokens with an 8,192-token model window is **not established**.

**Verification**

- `node --test tests/*.cjs`: **88 passed, 0 failed** (59 original + 29 new). Added tests for source integrity, token and model boundaries, memory revisions, correction ambiguity, interrupted jobs, verification and privacy isolation. `git diff --check` and module syntax checks pass.
- Chromium 141 (headless): consent and onboarding, keyboard and focus return, 320×568, 360×640, 640×425, desktop, 200% CSS zoom, lite and reduced motion. Checked PDFs, sample, file/page gaps, conflict links, downloads, shared upload, normal Extract and Notes. A **scripted** browser `LanguageModel` exercised opt-in, cancellation, resume, errors and consent relock. Checked unrelated storage, notes count and network requests. No external requests on lab-only visits. Normal catalogue GETs were intercepted locally; no live provider or installed browser model test.
- **Actual PDF, non-AI:** opened a generated 303-page, 108,021-word text PDF in Chromium. All 303 blocks accounted for, first passage recalculated after the last page, 535,259-character text download including the final measurement. This tests reading/export, not AI recall.
- **Scripted scale test:** 515 blocks, 122,904 source words and 107,544 scripted note words; 1,036 scripted passes with byte-based test budgets. A separate key checked 5,120 observations in the notes alone. Of two deliberately planted errors, the automatic checks caught a wrong number, not a swapped material name. This is not a model-token benchmark.
- **Real local model:** optional `tests/local-gguf.mjs` on CPU with Qwen3 0.6B Q4_K_M, one model and an 8,192-token context. The two-passage test ran 11 passes (56–69 s across runs), 40 source tokens, 108 final note tokens, 358 peak measured prompt + reply. Both blocks had notes. The first was revised with the corrected duration; the erratum remained flagged. Passing the test does **not** mean a clean report. Setup in [ARCHITECTURE.md §5.5](ARCHITECTURE.md#55-long-document-lab-experimental).
- **Beyond one window, real CPU inference on synthetic data:** `KYRO_GGUF_SHEETS=8` put eight dense sensor logs between the example and the erratum. First run and final rerun: **9,360 input tokens → 907 final-note tokens**, 39 local passes, peak measured prompt + reply 1,668 tokens, about 8 minutes. 10/10 blocks had notes; **9 required review**. The independent check found **14/24** expected mass/unit pairs on the right pages in the final notes alone. That narrow measure does not score attribution to the right sample, raw trace retention or overall correctness.
- **Rejected experiment:** repeating a checklist of source facts in the prompt and adding detected facts to support made performance much worse under the same short reply budget (2/10 usable drafts, 0/24 measurements). Removed the prompt change. Kept the separate evidence ledger for inspection only. Strengthened the GGUF test to fail if any block lacks notes or a nonempty sensor trial retains no measurements. Both final GGUF checks passed these gates; neither run had a clean verification report.

**Bugs / next task:** see §4.8. Improve measurement and condition retention without relying on copied source text. Next, measure attribution, unsupported additions, semantic errors, latency and memory on independently annotated long documents and supported devices. Keep the lab opt-in until those measurements justify broader use.

### 2026-12-09 — Add a back path from Upload Document

Reported symptom: after opening the upload view from **Smart Content Generation**, there was no visible way to return to generation.

**What changed**

- Added a contextual **Back to Smart Content Generation** button to the upload card. It only appears when upload was opened from the generation view, not on the initial upload screen.
- Returning preserves the selected files and restores focus to the Upload Document control. The action is unavailable during active PDF extraction.
- Added a performance regression for the navigation control/state and updated the architecture map.

**Verification:** `node --test tests/*.cjs` → **59 passed, 0 failed**; `git diff --check` is clean and every inline script parses. Browser visual/keyboard testing remains outstanding.

### 2026-12-09 — Remove circular loading animations from side panels

Reported symptom: the generation step, header, and processing-card circle loaders were distracting and could still read as stuck. The user asked to remove circular loading motion from generation, processing, and other side-panel loading states.

**What changed**

- Removed the rotating header ring, active-step arc animation, and PDF-processing orb ring. The active step now uses a static filled marker, while the header and processing icon remain static.
- Removed the now-unused circle-spinner keyframes and terminal/reduced-motion rules for those rings. Kept actual step/page percentages and progress fills unchanged.
- Added regressions that forbid circular side-panel spinner rules and verify the active step renders as a static marker.

**Verification:** `node --test tests/*.cjs` → **58 passed, 0 failed**; `git diff --check` and the generation module syntax check pass. Browser visual testing was unavailable.

### 2026-12-09 — Side-panel loading circles visibly move again

Reported symptom: after the earlier lite-mode adjustment, the active step circle still looked static and the small header orbit was easy to miss. Both circles need to read clearly as active without suggesting that the numeric progress is advancing on a timer.

**What changed**

- Replaced the tiny satellite dot with a high-contrast two-tone ring rotating around the header badge, and brought back a full-turn transform animation on the active step's SVG arc.
- Kept exactly one transform-only loop on each of the two requested circles. Removed the extra active-step pulse; the halo is static, and the real completed-work count continues to drive the percentage and bar.
- Kept both essential circles moving in lite mode at a calmer 1.5-second cadence. Reduced-motion preferences stop the loops, Stop pauses both, and completion/failure use static terminal states.
- Scoped the separate Study Pack progress-chip styles under `.sp-progress` so their row pulse cannot leak into the generation status-card steps.
- Updated performance tests to pin visible header/active-step motion, transform-only keyframes, lite-mode behavior, reduced motion, terminal behavior, and style isolation.

**Verification:** `node --test tests/*.cjs` → **58 passed, 0 failed**; `git diff --check` is clean; `node --check assets/js/modules/generation-feedback.js` passes. Browser visual and real-device low-end profiling remain unavailable.

### 2026-12-09 — Generation activity stays visible and smooth in lite mode

Reported symptom: on ultra-low-end devices the side-panel card looked stuck because its circular loading treatments stopped moving.

**Root causes**

- `html.lite` disabled the header ring, active-step halo, active SVG arc, and progress-bar sweep together. The card retained its percentage and labels but lost every indication that work was still active.
- The normal treatment ran several independent loops around tiny elements. That added compositor/paint work without making the current step clearer.
- Expanding pseudo-element pulses were larger than the information they conveyed and competed with the real progress bar.

**What changed**

- Replaced the header spinner with one restrained satellite orbit around the existing brand badge. It is a static radial dot animated only with `transform: rotate()`, promoted as a tiny compositor layer.
- Lite mode now keeps that single orbit at a calmer four-second cadence instead of disabling all activity motion. Reduced-motion preferences still stop it and leave a static, visible dot.
- Replaced the active-step pulse with a static warm focus halo and readable active arc. The active row remains unambiguous even if animations are unsupported or delayed.
- Removed the extra progress-bar sweep and the independent active SVG spinner. Real step completion remains the only driver of the fill and percentage.
- Paused the orbit while stopping and replaced it with static terminal dots on completion/failure, so motion never implies new work after the job ends.
- Added regression coverage that pins the card to exactly one infinite transform loop, keeps it enabled in lite mode, preserves static active/terminal cues, and forbids the old spinner/pulse/sweep treatment from returning.

**Verification:** `node --test tests/*.cjs` → **58 passed, 0 failed**. `git diff --check` clean; the generation module parses. Real-device frame-rate testing and browser visual/keyboard checks remain outstanding because this environment has no browser.

### 2026-12-09 — PDF extraction feedback is visible and advances per page

Reported symptom: extraction could appear silent or leave the progress percentage frozen for several seconds on ultra-low-end devices.

**Root causes**

- Extraction status lived inside the hidden AI card during upload, so the user saw no processing phase.
- Ten-page `Promise.all` batches could run for seconds without a percentage update, even when a later page was ready first.
- Engine loading, file opening, text cleanup, and final rendering had no visible phase of their own.
- Synchronous cleanup and rendering could block the already-painted progress card from updating.

**What changed**

- Extracted `assets/js/modules/extraction-feedback.js` with a narrow `window.KyroExtractionFeedback` legacy bridge. The module owns its card, heartbeat interval, terminal states, accessible progress values, and teardown without storage or network dependencies.
- Added an immediate inline upload fallback while the module loads, plus a standalone extraction activity card that is independent of the hidden generation UI.
- Snapshotted the file list before async work and process files/pages sequentially with bounded memory and a frame yield after each completed page.
- Added explicit engine-loading, file-opening, page-reading, text-organization, and rendering stages. Progress reflects completed pages and never moves backward; a stage change cannot erase it.
- Added patient heartbeat messages during long files, explicit success/failure states, and per-page/per-file tolerance so one damaged page does not necessarily discard an otherwise usable PDF.
- Detect scanned/image-only PDFs from actual cleaned text lines rather than accepting page markers as content.
- Only successful extraction shows 100%, enables generation, renders extracted content, or hides the upload card. Failed/Hindi/empty results keep retryable controls and leave the visible extraction error intact.
- Kept extraction and generation activity cards mutually exclusive and blocked generation while PDF processing is active. Clear and individual row removal remain available because extraction reads its own snapshot.
- Added transform-only extraction activity, spinner, and lite/reduced-motion opt-outs. The generation card now uses the same compositor-only activity approach and exposes ARIA progressbar values.

**Verification:** `node --test tests/*.cjs` → **57 passed, 0 failed**. `git diff --check` clean. Extraction module and legacy bridge parse. Static regressions pin visible pre-work feedback, page-level progress, success-only completion, generation/extraction exclusion, and compositor-only motion. Browser visual/keyboard testing, narrow-viewport checks, and real low-end profiling remain outstanding because this environment has no browser.

### 2026-12-09 — Generation loading is explicit, cancellable, and low-end safe

Reported symptom: generation could look stuck during analysis, review, title generation, final rendering, or concurrent Study Pack work, especially on slow devices.

**Root causes**

- Progress totals grew as rows were discovered, `done` could be incremented more than once, and the displayed percentage could move backward.
- The output area remained empty until the first streamed paint, even when the activity card was visible.
- Long AI calls had no distinct phase or patient "still working" feedback, and a stalled stream could leave the same message indefinitely.
- The document pipeline exposed cancellation programmatically but had no visible Stop control.
- Study Pack component requests did not share an abort signal, and concurrent rows could remain active after their tasks finished.
- Error paths tore the card down or could enter the success state, while successful completion could be skipped when a row remained active.

**What changed**

- Extracted `assets/js/modules/generation-feedback.js` with a narrow `window.KyroGenerationFeedback` legacy bridge.
- Added a stable stage plan, idempotent completed-step tracking, active-step visual progress, and a clamped percentage that never moves backward.
- Added explicit success, failure, and stopping states. Only explicit success shows 100%; errors keep a terminal error state and re-enable the normal Generate controls for retry.
- Added a visible Stop button wired to the existing `window.DocuMindPipeline.cancel` abort path; stopping before token one removes the skeleton and stopping after token one keeps a clearly labelled partial result.
- Added a static first-response skeleton with one compositor-only sweep; it leaves on the first real content paint.
- Added restrained heartbeat messages after five and twelve seconds of inactivity, including stalled streams, without rewriting the live region for every token.
- Added distinct user-facing stages for title polishing, final quality review, rendering, and finalization.
- Propagated one abort signal through normal generation and Study Pack analysis, generation, review, revision, title requests, retry backoff, and worker scheduling.
- Added chat "Kyro is thinking…" feedback before token one and a low-frequency stalled-stream check that shows "Still working on your answer…" after eight seconds without tokens; registered its dots in lite mode.
- Yields before heavy synchronous rendering so the activity card can paint on slow devices.

**Verification:** `node --test tests/*.cjs` → **48 passed, 0 failed**. `git diff --check` clean. New module and bridge parse. Performance tests pin the skeleton and chat dots to lite/reduced-motion opt-outs and verify the sweep animates only `transform`. Browser visual/keyboard testing and real low-end profiling remain outstanding because this environment has no browser.

### 2026-12-09 — Saved-note titles are grounded, concise, and professional

Reported symptom: AI-generated saved-item titles were sometimes meaningless or did not describe the saved content accurately.

**Root causes**

- The AI prompt forced **2–4 verbatim source words**, which encouraged keyword soup instead of a natural title.
- The fallback selected words by **frequency and length**, so common but unrelated words could outrank the actual subject.
- Validation relied on substring checks and accepted structurally clean titles without checking whether they matched the content.
- A second AI correction call added latency and could still return the same kind of title.

**What changed**

- Extracted the title logic into the first pure ES module: `assets/js/core/title-generator.js`.
- Added the documented legacy boundary `assets/js/legacy-title-bridge.js` / `window.KyroTitleGenerator`; the classic app feature-detects it and retains its old fallback if the module is unavailable.
- New titles target **4–6 words**, professional Title Case, natural wording, and the actual subject rather than the note type or mode.
- The AI receives authoritative source material plus generated context, with one bounded request and no second correction call.
- Titles are rejected if they contain branding/type/instruction language, malformed text, repeated words, or insufficient overlap with the material.
- Deterministic fallbacks now prefer real HTML/Markdown headings, expand short headings with related headings, and only then use a cleaned content phrase.
- `DocuMindSave.fixBadTitles()` uses the same grounded rules to repair existing clearly bad or off-topic titles without changing the storage schema or keys.
- Save and pipeline paths now pass rendered HTML headings into title generation when available.

**Verification:** `node --test tests/*.cjs` → **34 passed, 0 failed**. `git diff --check` clean. Both ES modules parse. The new tests include a localStorage-backed `DocuMindSave.fixBadTitles()` regression that replaces “Quantum Entanglement in Stars” with “Causes of the French Revolution” for a French Revolution note. Browser visual/keyboard testing remains outstanding because this environment has no browser.

### 2026-12-08 continued — Floating activity card replaces the status pill

Reported symptom: the generation status panel looked outdated and useless.

**What it was:** a `bottom:4rem; right:1.25rem` pill that appended a row per step and nothing else — no progress, no elapsed time, no way to shrink it, `pointer-events:none` so it could not be interacted with at all, and a step label set in 0.7rem grey with a barely-visible ring icon. It also had a latent lifecycle bug: `showStatusPanel()` called `hideStatusPanel()` first, whose 300 ms removal timeout looked up the shared `statusPanel` variable — so a panel shown right after one was hidden deleted *itself* 300 ms later.

**What it is now** (`app.html`, one CSS block + three functions):

- **Placement and shape.** Bottom-left on desktop (`left:1.25rem; bottom:1.25rem`), a 344 px card with a 16 px radius, a layered two-stop shadow, and `contain:layout paint`. On ≤720 px it becomes a bottom sheet spanning the viewport; toasts move to the top edge while it is up (`body.sp-open .tw`) so the two never collide.
- **Header.** Rounded gradient orb with a static brand spark (no circular loader), a bold title, and a live sub-line that names the step actually running. Right side: percentage in tabular figures and a chevron.
- **Real progress.** A 3 px track filled by `transform: scaleX()` (never `width`), driven by completed steps. The divider is held one ahead while work is in flight, so the bar cannot read 100% before the job ends; on finish it snaps to 100% and turns green.
- **Timeline.** Steps render as rows on a 1.5 px rail that fills green behind completed work; states are idle (hollow), pending (faded), active (static filled dot + warm focus halo), done (solid green check). The list scrolls after `min(44vh, 288px)` and follows the newest step — the Study Pack path emits up to 23 rows, which previously grew the pill off-screen.
- **Footer.** `n / m steps` plus an elapsed clock on a 500 ms interval that is cleared on every teardown path.
- **Interaction.** The header is a `role="button"` with `aria-expanded`; click, Enter/Space, or Escape collapses the card to a ~50 px pill (header + bar) and the choice is remembered for the session. Focus ring is inset so it cannot clip.
- **Completion hold.** Instead of vanishing on the last step, the card turns green, shows a check, prints `Complete`, and leaves after 900 ms. The removal timeout now captures its own node, so it can never delete a newer card.
- **Accessibility.** `role="group"` with an accessible name; the step line is the only `aria-live="polite"` region (the ticking clock is `aria-hidden`), so screen readers hear each step change once instead of once per half second.
- **Performance.** No circular loader animations in the generation header or timeline rows. The stage labels, static active marker, and truthful progress fill remain visible. No `backdrop-filter`, no layout-property transition.

**Verification:** `node --test tests/*.cjs` → 23 passed, 0 failed. The new functions were additionally executed against a hand-written DOM stub: 28 assertions covering mount, skeleton order, percent/divider arithmetic, idempotent `done`, completion hold and removal, collapse/re-expand/remembered state, teardown on an incomplete run, leaked-timer detection, and no-op hide. Style blocks balanced (39/39, 1085/1085, 48/48); `git diff --check` clean. Still no browser in this environment, so the visual result is reviewed by inspection rather than on screen.

### 2026-12-08 continued — Smoothness pass (`app.html`)

Reported symptom: the app felt laggy and some controls did not respond or show reliably.

**Root causes found and fixed**

1. **Startup animation destroyed live controls.** `initBlurText` wrapped every text node and reassigned `innerHTML` on `.card-title`. `#toggleBtn` (the Upload toggle) lives inside `.card-title`, so the real node was replaced after the code had already cached a reference to it. Every later `tb.style` / `tb.classList` / `tb.addEventListener` call landed on a detached node, which left the toggle permanently hidden and unclickable. It now skips any element that contains element children, which also removes a whole-page DOM rebuild from startup.
2. **Advanced-feature toggles rewrote their own `innerHTML`** on every click, destroying the `#advSelectedCount` / `#quizTypesCount` counter spans and forcing a needless layout. They now only update the counter text, and expose `role="button"`, `tabindex="0"`, `aria-expanded`, `aria-controls`, and Enter/Space support.
3. **Corrupted characters in shipped code.** Seven `U+FFFD` / `U+009D` sequences were embedded in the app, including two regexes: the extracted-text `isFormula` character class had degenerated into `v???p??s8…`, and the trailing-punctuation strip in `assessCompleteness` had become invalid-by-accident. Prompt text and two user-facing strings are also repaired. `tests/perf.cjs` now fails on any replacement or control character.
4. **Full-viewport `backdrop-filter: blur(3px)`** on the consent overlay — the single most expensive composite operation on low-end GPUs, and visually negligible over an 84%-opaque scrim. Replaced by a flat 88% scrim.
5. **Layout-animating shell transitions.** `header` transitioned `padding`/`margin` and `h1` transitioned `font-size`; both reflow the entire document and nothing needed them. Removed. `.upload-card` no longer lists `transform` in its transition (the collapse state never changes transform) and its window is shortened from 350ms to 260ms.
6. **Lite mode did not do what the docs promised.** `html.lite` only softened shadow tokens. It now stops the decorative infinite animations (`.badge`, `.splash-sheen`, `.skel`, `.sp-step.active`, `.btn.gen-active::after`, cursors), forces entrance-reveal content visible, removes the layout transitions on the upload card / advanced panels / file list / progress bar, and disables smooth scrolling.
7. **Perpetual scale pulse** on the Upload toggle re-rastered its border, label, and shadow every frame. Moved to an `::after` ring that animates only `opacity` and `transform`.
8. **Reveal safety net.** Both IntersectionObserver reveals now force their revealed state after 1.5s, so an entrance animation can never leave a card or label permanently invisible (hidden tab, zero-size box, starved frame loop, bfcache restore).

**Verification:** `node --test tests/*.cjs` → 18 passed. `git diff --check` clean. All six inline script blocks parse. Markup IDs remain unique. CSS blocks remain brace-balanced.

**Still open:** browser profiling on real hardware (no browser is available in this environment), `content-visibility` shift measurement, and live-provider streaming feel — see §4.7 and §3.3.

### 2026-12-08 continued — Smoothness pass 2: startup weight, scroll path, repeated interactions

Follow-up after the first pass: the remaining stutter was not in one place but in the load path, the scroll path, and work repeated on panels the user cannot see.

1. **Startup blocked on 644 KB of vendor JavaScript.** All five vendored libraries were `defer`red, and deferred scripts must execute before `DOMContentLoaded` — which is exactly what `init()` waited for. On a slow connection the app could be visible while its notes repository had still not initialised. Fixes:
   - `pdf.js` (313 KB, unused until a PDF is opened) is no longer a startup script; `ensurePdfJs()` injects it on demand, is called at both PDF entry points, and is permitted by the existing `script-src 'self'` CSP.
   - `init()` now runs at parse time. Every element it touches is already parsed at that point; the PDF worker is configured on demand instead.
   - `marked` and `marked.setOptions` calls are now guarded so a render path can never throw while the library is still arriving.
2. **Non-passive scroll and touch listeners.** A `window` `scroll` listener registered with `capture: true` and no `passive` flag forces main-thread scrolling for the whole page; a `document` `touchstart` listener did the same for every touch. Both only schedule work and never cancel a gesture, so both are now `{ passive: true }` (plus `touchend`).
3. **Closed panels were still painted.** `.saved-panel` and `.settings-panel` were kept mounted at `opacity: 0` above the entire app, holding up to 80 saved rows and every model chip. They are now `visibility: hidden` when closed (delayed so the close animation still plays), which removes them from the paint tree.
4. **Heavy renders happened while invisible.** The saved-notes list and the model picker were rebuilt on every save and every settings refresh whether or not the panel was on screen. Both now render on open; counts and labels stay live.
5. **Overlay listeners leaked, so the app degraded with use.** The PDF viewer installed an Escape handler and an arrow-key handler per open; only Escape removed anything, and the arrow-key handler was never removed at all — after a few PDFs, arrow keys drove dead overlays. Full-screen and saved-note overlays had the same leak on their ✕/backdrop close paths. All three now release their handlers on every close path.
6. **Smaller per-interaction work:**
   - The progress bar fills by `transform: scaleX()` instead of `width` (no relayout per frame).
   - The chat textarea autosizes at most once per frame instead of forcing a layout per keystroke.
   - The word-stagger on page-load text is capped at 360 ms; it previously ran to 1.6 s on a 20-word line, which reads as lag.
   - Card hover lifts by `translateY` instead of `scale`, which no longer re-rasterises the whole card during the transition.
   - `#toggleBtn.show-mode` and the lite-mode overrides from pass 1 are pinned by tests.

**Verification:** `node --test tests/*.cjs` → 23 passed, 0 failed. Five new guard tests cover lazy PDF loading, init not waiting on `DOMContentLoaded`, passive scroll/touch listeners, paint-skipped closed panels, and overlay listener cleanup. All six inline script blocks parse; `git diff --check` clean.

**Note on measurement:** this environment has no browser, so all of the above is reasoned from the code (documented browser behaviour for deferred scripts, passive listeners, `visibility` and paint containment) rather than from a profile. The two changes with the largest expected effect on a real low-end device are the passive scroll/touch listeners and the 313 KB removed from the startup path.

### 2026-12-08 — Documentation and architecture audit

- Audited the static site, inline modules, storage keys, API boundary, responsive rules, and tests.
- Confirmed all 10 existing tests pass.
- Created `AGENTS.md` with coding, design, security, and integration rules.
- Created `ARCHITECTURE.md` with the current monolith map and planned ES-module structure.
- Created `PROGRESS.md` with completed work, current tasks, known issues, and next-step gates.
- Made no application-code changes.
