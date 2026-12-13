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
3. Add your own [OpenRouter API key](https://openrouter.ai/keys) in Settings to use cloud AI features. An OpenRouter account may be required.
4. Extract the document text, select a mode and generate your study material.

The app is free to use. OpenRouter offers free models, but availability and rate limits can change, and paid models or usage may incur charges under your OpenRouter account. Check the selected model and provider pricing before use.

### Try the Long document lab (experimental)

From Upload or Notes, open **Long document lab**. Select **Try a sample → Review sources** to see how a later correction changes a worked example. With your own English text PDFs, choose:

- **Source review** to read the PDF text in order, not a summary. The lab hides recognized page labels and repeated margins from the reading. Open **Original passage** to see any hidden text or the wording before a correction. No AI or key is needed.
- **On-device AI notes** to use a compatible, already installed browser `LanguageModel`. Each PDF is handled separately. Choose a study format, then optionally tell the model how to explain each passage.

| AI study format | What to expect |
| :--- | :--- |
| **Detailed notes** (default) | If a draft misses details, the model can try shorter groups of statements. **Source wording** marks text it reproduced rather than rephrased. Expand **Coded row** to inspect compacted observations. |
| **Concise notes** | Fewer retries. **Condition and measurements only** means a passage was only partly covered. |
| **Self-check questions** | Best for standalone facts. Try answering before opening **Show answer**. Examples that use earlier definitions stay as explained notes. Processing one statement at a time can take much longer. |

**Short passages** groups a few whole sentences, up to about 700 characters, into each note and joins PDF line wraps. It is slower because there are more passes, and it is meant for a small installed model that leaves whole pages without a note. The notes carry less context than page-sized notes and often repeat the source wording. It is unavailable in source review.

With **On-device AI notes** and **Exact topic** blank, the lab can use a term explicitly defined earlier in the same PDF. For example, if a lesson says “A green tag means the sample needs 5 minutes of light unless sealed”, a later note about Sample A can explain what its green tag means for that sample. A supported correction to the definition also triggers a recheck of the dependent note. Use **Next linked note** and expand **Earlier definition** to compare with the source. This works with a limited set of English statements, not all references or implied rules.

For either mode, enter a word or phrase such as `evaporation` in **Exact topic** to limit results to sentences naming it. Use **Next match** to move between results. Other passages still count for corrections and checks. This is a literal filter, not a search for synonyms or implied references. Leave the field blank for the whole document.

Open **Chapters & pages** to see each chapter or unit the app could locate, its physical PDF page range and which categories of result it contains. Labels are navigation only: they are not evidence, are not added to AI notes and never skip a page. A chapter page is marked **Estimated** when it came from printed page numbers rather than a real heading; a contents row or a single number is not treated as a chapter. Use **Go** with a physical PDF page to jump, **Next unmarked** to reopen the next released note waiting for your check, and **View PDF page** to compare one block with the original page. That viewer draws one page at a time with no links or form fields and releases it when you close it or move on.

Use **Next issue** for failed checks and **Next limited note** for partial coverage. AI drafts stay out of the study text until final checks finish. Flagged or unchecked drafts are withheld; the app does not fill in missing answers from the source. **Token counts** separates input from released text and identifies source matches. It does not measure originality or accuracy.

**Download notes** (AI) or **Download text** (source review) keeps study material separate from the audit and ends with the review summary: chapters, page counts, warnings and your own marks. Check **Include originals, evidence and checks** for the full report. If nothing can be shown, only the report is available.

After an AI job finishes, **Your check for this block** lets you mark each released note as a clear explanation, accurate facts only, missing an important detail or incorrect. "Clear, accurate explanation" is unavailable when the note repeats the source wording. A mark only labels that block in the reader and the download; it cannot release a withheld draft, clear a flag or change the notes. Marks stay in this tab and are cleared by a new run, closing the lab or reloading.

The lab flags two kinds of page risk for checking in the PDF: characters touching words (a sign of damaged text) and formulas spread over several lines (a fraction or sign may be flattened). A run of separator control characters between lines is ignored. These are page-level heuristics; they can miss errors or point at pages that are fine.

The lab uses multiple local passes for one job, not unlimited single-pass inference. No document is sent to a provider. The checks can miss errors, so compare important claims against the PDF. Chapter detection needs readable text and depends on icons, scans and damaged characters, so verify boundaries before trusting a chapter label. Short passages raise the number of blocks that produce a note, but a very small model may still copy the source instead of explaining it. Images, diagrams and scanned pages are not read or described; the page viewer is for your comparison only. Download before a new run or reload: results stay in this tab, not Saved Notes. See [architecture and limitations](ARCHITECTURE.md#55-long-document-lab-experimental) and [what the model tests measured](PROGRESS.md#7-change-log).

## How it works

1. **Extract locally.** pdf.js reads your PDF in the browser. The PDF file itself is not uploaded by Kyro-Workspace.
2. **Generate with your key.** When you use a cloud AI feature, extracted text, your prompts and relevant chat context are sent directly to OpenRouter. Long content may be truncated.
3. **Read and save.** Responses are rendered as Markdown with math support. Notes and settings are stored in your browser, using IndexedDB with a localStorage fallback for notes.

An internet connection is required to load the hosted site and use cloud AI generation. Once the page is loaded, you can review local content without an AI connection; offline loading after a reload is not guaranteed.

## Privacy & security

- Your PDF file is processed locally; cloud AI requests send document text and prompts to OpenRouter and its providers, subject to their policies.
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

Open **http://localhost:8080/**. A local HTTP server is recommended for PDF worker and font loading. Cloud AI features still need an internet connection and an OpenRouter API key.

## Project map

```text
index.html       Landing page
app.html         Browser application
assets/css/      Scoped component styles
assets/js/       Browser ES modules and legacy compatibility bridges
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

With Node.js 22 or later installed, run:

```bash
node --test tests/*.cjs
```

These checks cover important regression cases and page structure; they do not replace browser, accessibility or live OpenRouter testing. For indexing, submit the [sitemap](https://quantivelle.github.io/Kyro-Workspace/sitemap.xml) through your search-engine webmaster tools. A project-site `robots.txt` is not the origin-root robots file; root configuration requires control of the GitHub Pages user site or a custom domain.

## License & trademarks

The project code is available under the [Apache License 2.0](LICENSE); third-party components retain their own licenses. **Quantivelle**, **Kyro-Workspace** and the Quantivelle logo are trademarks of Quantivelle and are not granted by the code license. See the [trademark guidelines](trademarks.html).
