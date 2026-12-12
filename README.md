<div align="center">

<img src="Branding/Logo%20horizontal%20curved.png" alt="Quantivelle logo" width="560">

# Kyro-Workspace

**A local-first AI study workspace for turning PDFs into summaries, notes, quizzes and flashcards.**

<a href="https://quantivelle.github.io/Kyro-Workspace/"><img src="Branding/launch-button.svg" alt="Open Kyro-Workspace" width="300"></a>

[Open the live site](https://quantivelle.github.io/Kyro-Workspace/) · [How it works](#how-it-works) · [Run locally](#run-locally) · [Privacy](#privacy--security)

<sub>No Kyro account · Local PDF extraction · Your own OpenRouter API key</sub>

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
3. Add your own [OpenRouter API key](https://openrouter.ai/keys) in Settings to use AI features. An OpenRouter account may be required.
4. Extract the document text, select a mode and generate your study material.

The app is free to use. OpenRouter offers free models, but availability and rate limits can change, and paid models or usage may incur charges under your OpenRouter account. Check the selected model and provider pricing before use.

## How it works

1. **Extract locally.** pdf.js reads your PDF in the browser. The PDF file itself is not uploaded by Kyro-Workspace.
2. **Generate with your key.** When you use an AI feature, extracted text, your prompts and relevant chat context are sent directly to OpenRouter. Long content may be truncated.
3. **Read and save.** Responses are rendered as Markdown with math support. Notes and settings are stored in your browser, using IndexedDB with a localStorage fallback for notes.

An internet connection is required to load the hosted site and use AI generation. Once the page is loaded, you can review local content without an AI connection; offline loading after a reload is not guaranteed.

## Privacy & security

- Your PDF file is processed locally; AI requests send document text and prompts to OpenRouter and its providers, subject to their policies.
- Your API key is stored in browser localStorage and sent to OpenRouter to authenticate requests. Keep your device and browser profile secure.
- Notes and chat data are stored locally. Clearing browser site data can remove them; **Settings → Clear All Data** removes Kyro's stored data after confirmation.
- The app uses DOMPurify to sanitize rendered content and a Content Security Policy to restrict resource loading. No application-level analytics are included.
- The app also requests model information from OpenRouter. Hosting and external services receive normal network information, such as your IP address.

Read the [privacy policy](privacy.html) before using sensitive documents.

## Run locally

Requires a modern browser with JavaScript enabled and Python 3, or any static HTTP server.

```bash
git clone https://github.com/Quantivelle/Kyro-Workspace.git
cd Kyro-Workspace
python3 -m http.server 8080
```

Open **http://localhost:8080/**. A local HTTP server is recommended for PDF worker and font loading. AI features still need an internet connection and an OpenRouter API key.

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

These checks cover important regression cases and page structure; they do not replace browser, accessibility or live OpenRouter testing. For indexing, submit the [sitemap](https://quantivelle.github.io/Kyro-Workspace/sitemap.xml) through your search-engine webmaster tools. A project-site `robots.txt` is not the origin-root robots file; root configuration requires control of the GitHub Pages user site or a custom domain.

## License & trademarks

This project is licensed under Apache-2.0. Tool modules are independently authored; see [ATTRIBUTION.md](ATTRIBUTION.md) for attribution status and third-party notices. Third-party components retain their own licenses. **Quantivelle**, **Kyro-Workspace** and the Quantivelle logo are trademarks of Quantivelle and are not granted by the code license. See the [trademark guidelines](trademarks.html).

## Multi-provider Study Pipeline

The standalone [Study Pipeline](pipeline.html) accepts pasted or text-file study material, stores its part queue and results in IndexedDB, and exports a Markdown study document plus a small metadata-only JSON index. It uses direct browser-to-provider requests with user-owned credentials; keys are stored in browser `localStorage` under `kyro.openrouterKey`, `kyro.groqKey`, and `kyro.geminiKey`. The Groq reduced-mode override is `kyro.forceGroqReduced`. Treat this page as an experimental addition; provider model availability and free quotas are not guaranteed.

### Rate limits change over time

Free-tier quotas and model availability are provider-controlled and can change without notice. The pipeline's planned routing assumes the following reference limits and a Groq change on **2026-12-14**; check each provider's current console before running a large job:

| Provider | Before 2026-12-14 | From 2026-12-14 |
| --- | --- | --- |
| OpenRouter `:free` | 20 RPM / 50 RPD (potentially 1,000 RPD after $10 credit) | unchanged |
| Groq | 30 RPM / 1,000 RPD / 8,000 TPM | 10 RPM / 100 RPD / 8,000 TPM |
| Gemini Flash-Lite | 15 RPM / 500 RPD / 250K TPM | unchanged |
| Gemma | 30 RPM / 14,400 RPD | unchanged |
| Slot routing | 2 OpenRouter / 5 Groq / 10 Gemini | 2 OpenRouter / 2 Groq / 13 Gemini-family |

The 17-part maximum does not change at the date boundary. OpenRouter's free daily request allowance can be a sharp limit, and provider free-tier terms are not a service-level guarantee. The application never supplies keys; keep them private, monitor usage, and do not submit material you are not permitted to send to those providers.

The tool modules are independently written and do not bundle third-party tool code. No specific MIT-licensed source project was identified in the build instructions; see [ATTRIBUTION.md](ATTRIBUTION.md). Browser clipboard, local file selection, and cross-origin website fetching depend on browser permissions and the target site's CORS policy. The web scraper's optional AllOrigins fallback is a third-party service and should not be used for sensitive URLs.
