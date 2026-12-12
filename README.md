<div align="center">

<img src="Branding/Logo%20horizontal%20curved.png" alt="Quantivelle logo" width="560">

# Kyro-Workspace

**A local-first AI study workspace for turning PDFs into summaries, notes, quizzes and flashcards.**

<a href="https://quantivelle.github.io/Kyro-Workspace/"><img src="Branding/launch-button.svg" alt="Open Kyro-Workspace" width="300"></a>

[Open the live site](https://quantivelle.github.io/Kyro-Workspace/) · [How it works](#how-it-works) · [Run locally](#run-locally) · [Privacy](#privacy--security)

<sub>No Kyro account · Local PDF extraction · Choose your AI provider keys</sub>

</div>

---

## Your document, your study plan

Kyro-Workspace is a browser-based learning tool for working with PDF text. Add a document, choose how you want to study, and generate material you can review and save locally. The application is static: there is no build step or Kyro backend.

| Start with | Create | Revisit |
| :--- | :--- | :--- |
| One or more PDFs | Summaries, notes and explanations | Locally saved notes and chat |
| A question or topic | Quizzes and flashcards | Search, folders, tags and pins |
| A longer reading session | Study packs and learning paths | An inline PDF viewer |

### Built for active learning

- **Understand:** summaries, document Q&A and plain-English explanations.
- **Practice:** quizzes, flashcards, exam-focused analysis and comparison tables.
- **Organize:** locally saved notes with search, folders, tags and pinning.
- **Explore:** an AI assistant, text-selection actions and optional self-review.

> **Best results:** use English PDFs with selectable text. Image-only scans may not yield usable text; OCR is not included. Hindi documents are currently declined. AI responses can be incomplete or inaccurate, so check important results against the source.

## Get started

1. Open the [live site](https://quantivelle.github.io/Kyro-Workspace/) and select **Launch Tool**.
2. Review the privacy notice and add one or more PDFs.
3. Add the key(s) for providers you want to use: [OpenRouter](https://openrouter.ai/keys), Google Gemini or [Requesty](https://app.requesty.ai/api-keys). Enter them in Settings or onboarding and refresh each model list. Requesty shows only models whose current catalog prices are explicitly $0.
4. Extract the document. Then use the existing Summary, Q&A, Notes, Quiz, Simplify or Study Pack generation controls. Configured providers are routed automatically; no separate processing mode or button is needed.

Provider pricing, access and quotas vary by account and can change. Kyro uses conservative model envelopes, local rolling quota estimates and optional user-entered account limits; these are not live guarantees. Check provider pricing and limits before use.

## How it works

1. **Extract locally.** pdf.js reads your PDF in the browser. The PDF file itself is not uploaded by Kyro-Workspace.
2. **Generate from the existing controls.** When provider keys are configured, generation options automatically use the study pipeline: it plans up to 17 owned parts, sends each only to its assigned provider (Gemini, Requesty or OpenRouter), then merges locally with zero AI merge calls. If the full document does not fit available input/output budgets, planning stops before requests begin.
3. **Read and save.** Extraction, planning, validation, deterministic merging and reusable checkpoints stay in the browser. Study content is saved in IndexedDB until discarded or cleared; provider quota estimates are local. Gemini, Requesty and OpenRouter keys are stored in browser localStorage; Gemini/Requesty keys are saved only after you choose “Save key on this device”.

An internet connection is required to load the hosted site and use AI generation. Once the page is loaded, you can review local content without an AI connection; offline loading after a reload is not guaranteed.

## Privacy & security

- PDF binaries are processed locally; extracted text, prompts and contextual overlap are sent directly to the specific provider whose key you configured. Providers apply their own retention policies.
- All provider keys are stored in browser localStorage. Gemini and Requesty keys are saved only after explicit action and can be cleared in Settings. Browser storage is not encrypted; use a trusted device.
- Study checkpoints, original extracted text, refined parts, metadata and outputs are stored in IndexedDB. Discard sessions or use **Settings → Clear All Data** to remove local copies and quota estimates; this cannot erase provider-side records.
- The app uses DOMPurify to sanitize rendered content and a Content Security Policy to restrict resource loading. No application-level analytics are included.
- Model lists are fetched directly from the selected provider only when refreshed or needed for a generation; catalog requests do not include PDF text. Hosting and external services receive normal network information, such as your IP address.

Read the [privacy policy](privacy.html) before using sensitive documents.

## Run locally

Requires a modern browser with JavaScript enabled and Python 3, or any static HTTP server.

```bash
git clone https://github.com/Quantivelle/Kyro-Workspace.git
cd Kyro-Workspace
python3 -m http.server 8080
```

Open **http://localhost:8080/**. A local HTTP server is recommended for PDF worker and font loading. AI features still need an internet connection and a key for the provider you enable.

## Project map

```text
index.html       Landing page
app.html         Browser application
assets/js/       Extracted ES modules and legacy compatibility bridges
privacy.html     Privacy policy
license.html     License information
trademarks.html  Trademark guidelines
legal.css        Shared legal-page styles
Branding/        Logo assets and self-hosted fonts
vendor/          Vendored third-party libraries and resources
tests/           Node.js regression and page checks
```

The app uses [pdf.js](https://mozilla.github.io/pdf.js/), [Marked](https://github.com/markedjs/marked), [KaTeX](https://katex.org/) and [DOMPurify](https://github.com/cure53/DOMPurify). Libraries and fonts are served from the repository rather than a runtime CDN; see [vendor credits](vendor/CREDITS.md) for third-party details.

## Development checks

With Node.js installed, run:

```bash
node --test tests/*.cjs
```

These checks cover regression cases and page structure; they do not replace browser, accessibility or live provider testing. For indexing, submit the [sitemap](https://quantivelle.github.io/Kyro-Workspace/sitemap.xml) through your search-engine webmaster tools. A project-site `robots.txt` is not the origin-root robots file; root configuration requires control of the GitHub Pages user site or a custom domain.

## License & trademarks

The project code is available under the [Apache License 2.0](LICENSE); third-party components retain their own licenses. **Quantivelle**, **Kyro-Workspace** and the Quantivelle logo are trademarks of Quantivelle and are not granted by the code license. See the [trademark guidelines](trademarks.html).
