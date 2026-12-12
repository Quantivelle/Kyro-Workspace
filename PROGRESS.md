# PROGRESS.md — Kyro-Workspace Build Log

> **Last audited:** 2026-12-12
>
> **Project phase:** Ongoing build — stabilization, incremental modularization, and LEDM refinement
>
> **Application code changed in this update:** Yes — replaced Groq with Requesty’s free, zero-priced chat catalog and router (see §16)
>
> **Related documents:** [AGENTS.md](AGENTS.md) · [ARCHITECTURE.md](ARCHITECTURE.md)

## 1. Status summary

Kyro-Workspace is a working static web application with local PDF extraction, AI-generated study material, saved notes, settings, onboarding, and a floating AI assistant.

The current implementation is functional but still mostly concentrated in `app.html`; the saved-note title generator, generation-feedback controller, and PDF extraction-feedback controller are the first concerns extracted into native ES modules with narrow legacy bridges. The next phase is not a rewrite. It is a careful extraction of storage, BYOK, note-taking, and chat behavior into native ES modules while preserving existing features and data.

### Baseline verification

- Baseline before the multi-provider feature: **59 tests passed, 0 failed**. Current verification is recorded in §14.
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

## 3. Current tasks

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

## 5. Next steps

1. **Wait for user instruction before beginning application code.**
2. When approved, start with the `NoteTaker` module and its storage integration.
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

## 14. 2026-12-12 — Approved multi-provider study pipeline

Built the browser-only provider-aware study pipeline and integrated it with the existing generation choices. Provider keys determine destinations; the user does not need a separate study-mode switch. OpenRouter remains available as a configured provider.

- Added native ES modules for conservative token planning, paragraph/heading boundaries and Markdown table/code/display-math protection; contiguous owned ranges never exceed 17 assignments. Plans preflight input, output and optional account budgets before any request; impossible documents fail without truncation.
- Added direct, allowlisted Gemini Flash-Lite, Groq GPT-OSS 20B and OpenRouter `openrouter/free` transports. Each part receives fresh instructions and owned text plus read-only context; queues are sequential per provider and parallel across providers, with a global max of three. No routine probes, streaming or automatic AI retries in this workflow.
- Responses are validated for `finish_reason`, metadata, structure, formulas/numbers and recoverable source before in-place checkpoint replacement. Local assembly produces ordered Markdown, section links, TOC, formula index and metadata-derived concept connections without boundary/master-map requests. Very large source sections use exact-line targeted additions while preserving original content.
- Added SHA-256 local matching, reusable refined parts, study-format workload jobs, targeted question context selection, IndexedDB jobs/index, rolling per-provider quota estimates, manual account caps, cooldown feedback and resume/discard controls. Legacy OpenRouter generation now uses the same local quota tracker. Gemini/Groq keys are memory-only.
- Integrated processing with existing extraction, generation buttons, Study Pack, chat, cancellation/status panel and Clear All Data. Policy v3, privacy, landing page, README, architecture and llms.txt disclose provider destinations, IndexedDB persistence, key handling and provider retention/limit caveats.
- Model IDs and context ceilings were cross-checked against the LiteLLM public catalog on 2026-12-12. Account-specific quotas, real API credentials, model availability by region and live provider calls remain unverified; no provider probes were sent.
- Added dedicated study pipeline and provider tests. Browser smoke-test attempt was blocked because the bundled Chromium executable cannot launch in this container (`libnspr4.so` unavailable); no browser rendering or live-provider acceptance test has completed.

**Final verification at initial implementation:** `node --test tests/*.cjs` → 77 passed, 0 failed; browser rendering and live provider requests were not verified.

## 15. 2026-12-12 — Groq request sizing and persistent provider keys

- Capped Groq working context at 8,192 estimated tokens and new sections at 1,500; a provider size rejection persists a smaller retry cap and pending saved sections are split on resume, without dropping source text.
- Gemini and Groq API keys can be explicitly saved to browser `localStorage`, are restored into Settings/onboarding on reload, and are removed by their Clear controls or Clear All Data. Policy consent was bumped to v5 and now discloses that browser storage is not encrypted.
- Updated privacy, onboarding, README, architecture, and `llms.txt` storage disclosures; added tests for key persistence wiring, Groq sizing, and actionable oversize errors.

**Verification:** `node --test tests/*.cjs` → 87 passed, 0 failed; study modules and bridge pass `node --check`; `git diff --check` is clean. No live Groq request was made, so provider-specific size behavior remains unverified in a real account.

## 16. 2026-12-12 — Replace Groq with Requesty free models

- Replaced the Groq provider UI and transport with Requesty's OpenAI-compatible router. Requesty's authenticated `/v1/models` catalog is filtered to chat entries with explicit zero input and output pricing; paid or unpriced models are excluded.
- Added `nvidia/nemotron-3-super-120b-a12b` as the initial free-model choice when it appears in the key-filtered catalog. Catalog pricing, organization-wide free request limits and model availability are provider-controlled and can change.
- Added Requesty API-key links, CSP access, persistence, provider-routing, and privacy/consent disclosure. Old saved Groq keys are removed; incomplete saved Groq work is retargeted only after a Requesty key is configured, leaving source text local until resume.
- Added tests for Requesty's free-only model filtering, router transport, and legacy-session migration.

**Verification:** `node --test tests/*.cjs` → 90 passed, 0 failed; study modules and bridge pass `node --check`; `git diff --check` is clean. No live Requesty credentials or provider calls were used.
