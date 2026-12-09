/* ============================================================
   Legacy compatibility boundary for the classic app.html script.

   The pure implementation lives in core/title-generator.js. This
   bridge exposes only the narrow API the existing monolith calls;
   new modules should import the pure module directly instead.
   ============================================================ */

import {
    buildTitlePrompt,
    deriveTitle,
    generateAiTitle,
    generateFallbackTitle,
    isBadTitle,
    prepareTitle
} from './core/title-generator.js';

const api = Object.freeze({
    buildTitlePrompt,
    deriveTitle,
    generateAiTitle,
    generateFallbackTitle,
    isBadTitle,
    prepareTitle
});

window.KyroTitleGenerator = api;

if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('kyro:titlegeneratorready'));
}
