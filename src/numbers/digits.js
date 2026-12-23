import {SEPARATOR, alternation, digits, toLatinDigits} from './words.js';

const gaps = new RegExp(`[${SEPARATOR}។,]+`, 'u');
const digitValues = new Map([...digits, ['ពី', '2'], ['ទី', '2']]);
const digitTokens = new RegExp(`${alternation(digits.map(([word]) => word))}|[0-9]|ទី`, 'gu');

// Digit-by-digit speech (មួយ ពីរ បី → 123), or null when anything else is in
// the span. Each separated word is read on its own, so ប្រាំ មួយ is 51 and
// ប្រាំមួយ is 6.
export function readDigits(span) {
  const read = [];
  for (const part of toLatinDigits(span).split(gaps).filter(Boolean)) {
    const tokens = part === 'ពី' ? [part] : part.match(digitTokens);
    if (tokens?.join('') !== part) return null;
    read.push(...tokens.map(token => digitValues.get(token) ?? token));
  }
  return read.join('') || null;
}
