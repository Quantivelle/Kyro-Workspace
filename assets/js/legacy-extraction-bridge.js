/* Narrow compatibility boundary for the classic app.html script. */
import { createExtractionProgress } from './modules/extraction-feedback.js';

window.KyroExtractionFeedback = Object.freeze({
    createExtractionProgress
});

if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('kyro:extractionfeedbackready'));
}
