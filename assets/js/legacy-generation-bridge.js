/* Narrow compatibility boundary for the classic app.html script. */
import {
    createGenerationSkeleton,
    createProgressController
} from './modules/generation-feedback.js';

window.KyroGenerationFeedback = Object.freeze({
    createGenerationSkeleton,
    createProgressController
});

if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('kyro:generationfeedbackready'));
}
