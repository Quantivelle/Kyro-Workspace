import { CONFIG } from './constants.js';

export function isGroqReduced(now = new Date(), storage = globalThis.localStorage) {
  let forced = false;
  try { forced = storage?.getItem(CONFIG.GROQ_REDUCED_MANUAL_KEY) === '1'; } catch { /* storage can be unavailable */ }
  return forced || new Date(now).getTime() >= Date.parse(CONFIG.GROQ_REDUCED_ACTIVATION_ISO);
}

export function getProviderForSlot(slotIndex, now = new Date(), storage) {
  const index = Number(slotIndex);
  if (!Number.isInteger(index) || index < 0 || index >= CONFIG.TOTAL_PARTS_CAP) throw new RangeError('Slot index must be between 0 and 16.');
  if (index < 2) return 'openrouter';
  if (index < (isGroqReduced(now, storage) ? 4 : 7)) return 'groq';
  return 'gemini';
}
