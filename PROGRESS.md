# PROGRESS.md — Kyro-Workspace Build Log

> **Last audited:** 2026-12-08
>
> **Project phase:** Ongoing build — stabilization, incremental modularization, and LEDM refinement
>
> **Application code changed in this update:** None
>
> **Related documents:** [AGENTS.md](AGENTS.md) · [ARCHITECTURE.md](ARCHITECTURE.md)

## 1. Status summary

Kyro-Workspace is a working static web application with local PDF extraction, AI-generated study material, saved notes, settings, onboarding, and a floating AI assistant.

The current implementation is functional but concentrated in `app.html`. The next phase is not a rewrite. It is a careful extraction of storage, BYOK, note-taking, and chat behavior into native ES modules while preserving existing features and data.

### Baseline verification

- `node --test tests/*.cjs` passes: **10 tests passed, 0 failed**.
- The working tree was clean before this documentation update.
- No application behavior was changed while creating the architecture documents.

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

**Current state:** lite mode and reduced-motion handling already exist, but the stylesheet still contains effects that can trigger avoidable repaints.

Next work:

- Audit animations affecting `height`, `width`, `top`, `left`, `filter`, and `box-shadow`.
- Replace layout-affecting animation with `transform` and `opacity` where possible.
- Reduce or disable blur, glow, and continuous motion in `html.lite`.
- Verify `content-visibility` intrinsic sizing does not increase layout shift.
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

### 2026-12-08 — Documentation and architecture audit

- Audited the static site, inline modules, storage keys, API boundary, responsive rules, and tests.
- Confirmed all 10 existing tests pass.
- Created `AGENTS.md` with coding, design, security, and integration rules.
- Created `ARCHITECTURE.md` with the current monolith map and planned ES-module structure.
- Created `PROGRESS.md` with completed work, current tasks, known issues, and next-step gates.
- Made no application-code changes.
