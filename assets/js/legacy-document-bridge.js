// Only this adapter knows the classic script's file list, locks and PDF reader.
// No references to the cloud transport, prompt pipeline, key or saved-notes DB.
const triggers = [...document.querySelectorAll('[data-open-lab]')];
let lab;
let watch;
let loading = false;

function allowed() {
    return window.KyroConsent?.isAccepted?.() && !document.body.classList.contains('pc-locked') &&
        typeof tryAcquireLock === 'function' &&
        typeof releaseGenLock === 'function' && typeof openPdfDoc === 'function' &&
        typeof generationFrame === 'function' && typeof dl === 'function' && typeof files !== 'undefined' &&
        typeof extractingFlag !== 'undefined' && typeof genLocked !== 'undefined';
}

async function launch() {
    if (loading || !allowed()) return;
    if (extractingFlag || genLocked) {
        toast('Wait for the current task to finish before opening the lab.', 'wa');
        return;
    }
    loading = true;
    try {
        if (!lab) {
            const { createDocumentLab } = await import('./modules/document-lab.js');
            if (!allowed() || extractingFlag || genLocked) return;
            const template = document.getElementById('documentLabTemplate');
            const dialog = template.content.firstElementChild.cloneNode(true);
            document.body.append(dialog);
            lab = createDocumentLab({
                dialog,
                modelAPI: globalThis.LanguageModel,
                acquire: () => allowed() && tryAcquireLock('Long document lab'),
                release: releaseGenLock,
                openPdf: openPdfDoc,
                language: dl,
                yieldFrame: generationFrame
            });
            // Native modal dialogs live above the rest of the page. Dismiss one
            // immediately if the existing privacy gate relocks the workspace.
            watch = new MutationObserver(() => {
                if (dialog.open && document.body.classList.contains('pc-locked')) dialog.close();
            });
            dialog.addEventListener('close', () => watch.disconnect());
        }
        watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        await lab.open(files);
    } catch {
        watch?.disconnect();
        if (typeof toast === 'function') toast('Could not open the document lab. Reload the app and try again.', 'er');
    } finally {
        loading = false;
    }
}

for (const button of triggers) button.addEventListener('click', launch);
document.getElementById('clearBtn')?.addEventListener('click', () => {
    if (lab && !extractingFlag && !genLocked) lab.reset();
});
