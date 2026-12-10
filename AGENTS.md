# AGENTS.md — Kyro-Workspace Rulebook

> **Status:** Active development guide
>
> **Audited:** 2026-12-08
>
> **Applies to:** All contributors and AI agents working in this repository
>
> **Related documents:** [ARCHITECTURE.md](ARCHITECTURE.md) · [PROGRESS.md](PROGRESS.md)

## 1. Mission and non-negotiable constraints

Kyro-Workspace is a **free, unlimited, local-first online class platform** for students, initially targeting Class 9 learners and low-end devices.

Every change must preserve these constraints:

1. **Static only.** The shipped product is HTML5, CSS3, and vanilla JavaScript running in the browser.
2. **$0 forever.** No paid databases, paid APIs required by the app, subscriptions, ads, or premium-only core learning features.
3. **BYOK only.** External AI services require a key supplied by the user. Never bundle a project or maintainer API key.
4. **Local-first.** Progress, notes, chats, settings, and other user data belong in `localStorage` or IndexedDB on the user's device.
5. **LEDM first.** Optimize for Low-End Devices and weak connections before desktop polish.
6. **Accessible by default.** Features must work with a keyboard, expose meaningful semantics, and respect reduced-motion preferences.
7. **No hidden backend.** There is no application server, server route, database service, or server-side proxy.

If a proposed feature cannot meet these constraints, stop and ask for direction rather than introducing infrastructure.

## 2. Allowed and prohibited technology

### Allowed

- Semantic HTML5.
- Modern CSS3, including custom properties, Grid, Flexbox, `clamp()`, and container queries where useful.
- Vanilla JavaScript using ES6+ features and native ES modules.
- Browser APIs: `fetch`, `AbortController`, `ReadableStream`, Web Crypto, IndexedDB, `localStorage`, `sessionStorage`, `requestAnimationFrame`, and `IntersectionObserver`.
- Static hosting such as GitHub Pages.
- Small, audited, vendored browser libraries already present under `vendor/`.
- Node.js or Python **only as development tools** for tests or serving static files locally. They are not part of the application runtime.

### Prohibited

- React, Vue, Angular, Svelte, Next.js, Nuxt, or any other application framework.
- Backend application code or runtimes: Node servers, Python servers, PHP, Ruby, Java, .NET, serverless functions, or edge functions.
- Firebase, Supabase, MongoDB, or any hosted database.
- Server-side API proxies or secret storage.
- Runtime CDNs for application code, styles, or fonts.
- Build-step requirements for a simple content change.
- Analytics, telemetry, advertising SDKs, session replay, or tracking cookies.
- Large client-side dependencies that undermine LEDM goals.
- Committing API keys, `.env` files, credentials, or real user data.

## 3. Understand the current repository before editing

The repository is currently a **static multi-page site with a large inline application**, not a modular `/src` project.

- `index.html` is the marketing landing page.
- `app.html` contains the application's HTML, CSS, consent UI, storage layer, API client, generation pipeline, saved-notes UI, settings, onboarding, PDF viewer, and AI assistant.
- There are currently no standalone `StorageManager.js`, `BYOKManager.js`, `NoteTaker.js`, `QuizEngine.js`, or `AIChatInterface.js` files.
- `assets/js/core/title-generator.js` is the first extracted pure ES module; `assets/js/legacy-title-bridge.js` exposes its narrow legacy compatibility API.
- `assets/js/modules/generation-feedback.js` owns the transient generation progress card and first-response skeleton; `assets/js/legacy-generation-bridge.js` exposes its narrow classic-script API.
- `assets/js/modules/extraction-feedback.js` owns the standalone local PDF progress card; `assets/js/legacy-extraction-bridge.js` exposes its narrow classic-script API. PDF parsing and file/page sequencing remain in `app.html`.
- The current storage implementation is the inline `DocuMindSave` IIFE exposed as `window.DocuMindSave`.
- The current AI assistant is an inline IIFE exposed as `window.DocuMindChat`.
- The current API/BYOK logic lives in a classic inline script and uses top-level legacy globals.

New standalone modules should be added incrementally under the planned structure in [ARCHITECTURE.md](ARCHITECTURE.md). Do not attempt a big-bang rewrite.

## 4. Coding standards

### 4.1 HTML

- Use semantic elements: `header`, `nav`, `main`, `section`, `article`, `aside`, `button`, `label`, and `dialog` where appropriate.
- Maintain exactly one meaningful `<h1>` per page.
- Every input must have a programmatically associated label.
- Use native controls before ARIA. Add ARIA only when native semantics are insufficient.
- Keep DOM IDs unique and stable. Existing tests enforce uniqueness.
- Do not add inline event handlers such as `onclick="..."`.
- Do not insert untrusted HTML with `innerHTML`. Build DOM nodes or sanitize with the existing DOMPurify integration.
- Preserve skip links, landmarks, canonical metadata, and existing accessibility attributes.

### 4.2 CSS

- Use the existing design tokens in `:root`; do not introduce competing palettes.
- New component styles must use **BEM naming**: `.block`, `.block__element`, `.block--modifier`.
- Do not mass-rename legacy classes. Migrate only the component being changed.
- Prefer mobile-first `min-width` media queries for new layouts.
- Use logical properties such as `margin-inline`, `padding-block`, and `inset-inline` where practical.
- Avoid `!important` unless overriding a documented legacy constraint; explain any new use in review.
- Do not add new webfonts. New feature UI must use the system font stack defined below.
- Scope component CSS so it cannot leak into saved notes, generated Markdown, or the landing page.
- Animate only `transform` and `opacity` by default. Avoid animating `height`, `width`, `top`, `left`, `box-shadow`, and `filter`.

### 4.3 JavaScript

- New code must use native ES modules with explicit `import` and `export` statements.
- Export small, testable functions, factories, or classes. Avoid module side effects.
- Use `const` by default, `let` only when reassignment is required, and avoid `var` in new modules.
- Use strict mode through ES modules; do not add implicit globals.
- Prefer composition and dependency injection over hidden global access.
- Handle asynchronous failures explicitly. User-facing errors must be actionable and must never expose secrets or raw stack traces.
- Use `AbortController` for cancellable network work and long-running UI operations.
- Debounce expensive input work and use passive listeners for scroll/touch where appropriate.
- Do not add new `window.*` APIs unless a legacy compatibility boundary requires one. Document and test any such exception.
- Never log API keys, authorization headers, full prompts containing sensitive data, or user documents.

## 5. Integration rules for the existing monolith

### 5.1 Additive migration only

1. Add the new module under `assets/js/` without deleting working legacy code.
2. Give the module a narrow interface and inject dependencies such as storage, transport, DOM roots, and event targets.
3. Connect it through a single adapter or bootstrap file.
4. Verify feature parity with the legacy implementation.
5. Remove or disable the old implementation only in a separate, reviewable change.
6. Update tests and architecture documentation in the same change.

### 5.2 Legacy compatibility boundary

The current classic script exposes or relies on legacy names including:

- `window.DocuMindSave`
- `window.DocuMindChat`
- `window.DocuMindPipeline`
- `window.KyroConsent`
- `window.DocuMindOnboarding`
- `window.KyroTitleGenerator`
- `window.KyroGenerationFeedback`
- `window.KyroExtractionFeedback`
- `window.__SM` and `window.__RR`
- Legacy globals such as `KEY`, `API`, `MODELS`, `ACTIVE_MODEL`, `callAPI`, `files`, and `ext`

Rules:

- New modules must not reach into these globals directly except inside a dedicated legacy bridge.
- `window.KyroTitleGenerator` is the documented exception introduced by the title-generator extraction: the pure module owns all title logic, and the bridge only exposes the functions still called by classic `app.html` code. It is covered by `tests/title-generator.cjs`.
- `window.KyroGenerationFeedback` follows the same boundary for the generation progress card and first-response skeleton. The module receives its document and callbacks by injection; the bridge only exposes `createProgressController` and `createGenerationSkeleton`. It is covered by `tests/generation-feedback.cjs`.
- `window.KyroExtractionFeedback` follows the same boundary for local PDF extraction feedback. The module receives its document and teardown callback by injection; the bridge only exposes `createExtractionProgress`. PDF parsing, storage, and file state remain outside this module. It is covered by `tests/extraction-feedback.cjs`.
- The bridge must feature-detect APIs and degrade safely when a legacy feature is absent.
- Preserve existing public method names and return shapes until all callers and tests are migrated.
- Do not create a second source of truth for notes, chats, API keys, models, or generation state.
- Module scripts are deferred by default; still wait for `DOMContentLoaded` when a module needs the final document structure.

### 5.3 Event and lifecycle ownership

- Each feature owns one set of event listeners for its controls.
- Do not bind duplicate document-level listeners for the same concern.
- Return or expose a `destroy()`/cleanup method for dynamically mounted modules.
- Use `AbortController` signal-based listener cleanup where supported.
- Avoid polling. Prefer events, promises, and explicit state transitions.
- Keep UI state, persisted state, and network state separate.

### 5.4 Storage compatibility

- Preserve existing storage keys and record shapes during migration.
- Storage changes must be versioned, idempotent, and recoverable.
- Never call `localStorage.clear()`; this origin may host other projects on GitHub Pages.
- Continue clearing only Kyro-owned keys and the explicit legacy keys documented in [ARCHITECTURE.md](ARCHITECTURE.md).
- IndexedDB remains the primary notes store; `localStorage` is the documented fallback.
- Do not store PDFs, extracted documents, or large generated outputs in `localStorage` unless size and quota behavior are explicitly tested.

### 5.5 Content Security Policy

- The current CSP permits inline script/style for the legacy monolith and allows connections only to `https://openrouter.ai`.
- New modules must be external files loaded from `self`.
- Do not weaken the CSP to make a feature work.
- Adding an API provider, image host, font host, worker host, or frame source requires a reviewed CSP update plus privacy/documentation updates.
- Do not add remote code loading or `eval`.

## 6. Design rules

### 6.1 Color palette

Reuse the existing high-contrast palette through CSS custom properties:

| Purpose | Token | Value | Rule |
| :--- | :--- | :--- | :--- |
| Primary text | `--tx1` | `#171e19` | Default text and icons |
| Secondary text | `--tx2` | `#4d5651` | Supporting text; maintain AA contrast |
| Page background | `--bg` | `#ffffff` | Default surface |
| Subtle background | `--bg2` / `--bg3` | `#f8f9fa` / `#f1f3f2` | Panels and grouped content |
| Accent | `--ac1` | `#ffe17c` | Highlights and primary actions |
| Text on accent | `--on-accent` | `#171e19` | Required for accent buttons |
| Success | `--ok` | `#047857` | Pair with text/icon, not color alone |
| Warning | `--warn` | `#b45309` | Pair with text/icon, not color alone |
| Error | `--err` | `#dc2626` | Pair with text/icon, not color alone |

- Body text must meet WCAG AA contrast: at least 4.5:1 for normal text and 3:1 for large text.
- Never use yellow as text on white.
- Do not communicate status through color alone.

### 6.2 Typography

New feature UI must use system fonts to avoid additional bandwidth:

```css
font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
  "Noto Sans Devanagari", sans-serif;
```

Use a system monospace stack for code and formulas when a monospace face is required.

The repository already contains self-hosted Satoshi, Anton, and JetBrains Mono assets. Those are grandfathered for current branding and legacy layout; do not add more font files or expand their use without an explicit performance review.

### 6.3 Responsive breakpoints

New layouts must be mobile-first and tested at ultra-low resolutions.

| Range | Required behavior |
| :--- | :--- |
| Default to 359px | Single column, no horizontal page scroll, controls remain usable |
| 360–599px | Compact mobile spacing; panels may become full-width sheets |
| 600–967px | Two columns only when content remains readable |
| 968–1199px | Standard desktop workspace |
| 1200px+ | Optional wider workspace with a readable maximum line length |

The legacy app currently uses breakpoints including 520px, 600px, 640px, and 968px. Preserve existing behavior unless the active task explicitly revises responsive layout rules.

## 7. LEDM performance and accessibility rules

- Ship no framework runtime and no runtime CDN dependency.
- Keep initial HTML, CSS, and JavaScript as small as practical.
- Lazy-load non-critical assets and features.
- Avoid large images, videos, blur effects, and continuous animation.
- Honor `prefers-reduced-motion` and the existing `html.lite` mode.
- In lite mode, reduce or disable shadows, transforms, blur, and nonessential animation.
- Use `content-visibility` and containment only with stable intrinsic sizing; verify that they do not cause layout shifts.
- Cap rendered list length or paginate/virtualize large collections. The existing saved-notes UI renders at most 80 items.
- Do not use `will-change` broadly; apply it only to a small number of actively animated elements.
- Maintain touch targets of at least 44×44 CSS pixels for new controls where layout permits.
- Ensure visible focus states and logical keyboard order.
- Announce asynchronous status changes through restrained `aria-live` regions.
- Test keyboard-only operation, zoom to 200%, and narrow viewports before completion.

## 8. BYOK and security rules

### 8.1 Key handling

- Users may paste keys only into password inputs with an explicit show/hide control.
- Never place a key in a URL, query string, source file, screenshot, commit, error message, console log, analytics event, or localStorage-like debug dump.
- Send keys only over HTTPS and only in the `Authorization` header to the intended provider.
- Keep the list of provider endpoints explicit and allowlisted.
- Clear in-memory key state when the user clears the key.
- Provide a clear user action for deleting the key and all local data.
- Do not validate a key by displaying or logging it.

### 8.2 Encryption at rest

The current implementation stores the OpenRouter key in plaintext `localStorage` under `documind_api_key_v2`. This is a known limitation, not an acceptable final security model.

New `BYOKManager` work must:

1. Prefer Web Crypto (`crypto.subtle`) with AES-GCM when available.
2. Generate a random, non-extractable `CryptoKey` and keep it in IndexedDB.
3. Store only ciphertext and a random IV/nonce in persistent storage.
4. Use a unique nonce for every encryption operation.
5. Never hardcode an encryption key or derive it from a public constant.
6. If Web Crypto is unavailable, prefer session-only storage or an explicit, honest warning; do not claim the key is encrypted.
7. Document that encryption at rest does not protect against XSS or a compromised browser profile.

### 8.3 User-provided content and AI output

- Treat PDFs, prompts, notes, chats, and AI responses as untrusted input.
- Sanitize rendered Markdown/HTML with DOMPurify before insertion.
- Do not render raw AI HTML.
- Keep KaTeX and Markdown rendering scoped to output containers.
- Avoid sending more document text than the feature needs; truncate deliberately and tell the user when content is omitted.
- Never promise that AI output is accurate. Encourage verification against source material.

## 9. Data persistence rules

- Use IndexedDB for structured or growing datasets such as notes.
- Use `localStorage` for small settings, flags, model selection, and compatibility fallbacks.
- Use `sessionStorage` only for explicitly temporary state.
- All persisted records need stable IDs and timestamps where relevant.
- Validate parsed storage data before use; corrupted JSON must not crash the app.
- Handle quota errors, blocked IndexedDB, private browsing, and unavailable storage gracefully.
- Keep storage access behind a repository/service interface so UI components do not depend on a specific backend.

## 10. “Do Not Touch” list

### Never hand-edit

- `vendor/**`, including minified libraries, PDF workers, KaTeX assets, and font resources.
- Files under `Branding/fonts/**`.
- Generated or vendored license files inside `vendor/`.

### Strict review required before changes

- `app.html` CSP and security headers.
- The consent gate and `window.KyroConsent` behavior.
- `DocuMindSave` storage schema, IndexedDB version, fallback keys, and migration behavior.
- `documind_api_key_v2` handling and any key migration.
- `callAPI`, model fallback logic, streaming/abort behavior, and response sanitization.
- The unified generation pipeline and `window.DocuMindPipeline` public API.
- Existing public integration APIs: `DocuMindSave`, `DocuMindChat`, `DocuMindPipeline`, `DocuMindOnboarding`.
- `tests/**`; changes require equivalent or stronger coverage and an explanation.
- `privacy.html`, `license.html`, `trademarks.html`, `robots.txt`, `sitemap.xml`, and `llms.txt`; legal or behavioral changes must remain synchronized.
- Canonical metadata, structured data, and branding consistency enforced by `tests/pages.cjs`.

## 11. Testing and definition of done

Before calling a change complete:

1. Run `node --test tests/*.cjs`.
2. Run `git diff --check`.
3. Test the changed flow in a browser at a narrow mobile viewport and a desktop viewport.
4. Test keyboard operation and reduced-motion/lite behavior where relevant.
5. Verify that no unrelated local storage is cleared.
6. Verify that API failures do not expose keys or raw provider payloads.
7. Update [PROGRESS.md](PROGRESS.md) and, when structure or data flow changes, [ARCHITECTURE.md](ARCHITECTURE.md).

For storage, AI transport, sanitization, or module-extraction work, add automated regression coverage. Existing tests are a floor, not a substitute for browser and accessibility testing.

## 12. Agent workflow

1. Read this file, [ARCHITECTURE.md](ARCHITECTURE.md), and [PROGRESS.md](PROGRESS.md).
2. Inspect the current implementation before proposing changes.
3. Keep the scope narrow and avoid unrelated refactors.
4. Preserve legacy behavior through adapters until parity is proven.
5. Ask before changing security policy, storage schemas, provider endpoints, legal pages, or the static-only constraint.
6. Do not begin a new feature phase until the user explicitly requests it.
