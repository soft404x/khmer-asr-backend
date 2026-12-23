import {readAmounts} from './amounts.js';
import {readDigits} from './digits.js';
import {POINT, SEPARATOR} from './words.js';

// Spoken decimals: ដប់ចុចប្រាំ = 10.5, មួយចុចពីរប្រាំ = 1.25. A big place at the
// end scales the whole number: មួយចុចប្រាំលាន = 1500000.
const scaleZeros = {'ពាន់': 3, 'ម៉ឺន': 4, 'សែន': 5, 'លាន': 6, 'ពាន់លាន': 9};
const GAP = `[${SEPARATOR}]*`;
const scaleSuffix = new RegExp(`^(.+?)(ពាន់${GAP}លាន|ពាន់|ម៉ឺន|សែន|លាន)$`.normalize('NFC'), 'su');
const gaps = new RegExp(`[${SEPARATOR}]+`, 'gu');
const zerosByScale = new Map(Object.entries(scaleZeros).map(([word, zeros]) => [word.normalize('NFC'), zeros]));
const cutTwo = /^(?:ពី|ទី)$/u;

export const hasPoint = text => text.includes(POINT);

// Every exact reading of text as a decimal, as strings that keep trailing
// zeros. Empty when either side is missing or unclear.
export function readDecimals(text) {
  const sides = text.split(POINT).map(side => side.trim());
  // A cut ពីរ standing alone is too weak to be a whole side of a number.
  if (sides.length !== 2 || sides.some(side => cutTwo.test(side))) return [];
  const [, spokenFraction, scale = ''] = sides[1].match(scaleSuffix) ?? [null, sides[1]];
  const zeros = zerosByScale.get(scale.replace(gaps, '')) ?? 0;

  const whole = readDigits(sides[0]);
  const wholes = (whole === null ? readAmounts(sides[0]) : [whole])
    .filter(value => /^(?:0|[1-9][0-9]*)$/.test(value) && (!zeros || Number(value) < 1000));
  // The fraction is digits (ពីរប្រាំ) or a two-digit number (ម្ភៃប្រាំ).
  const digits = readDigits(spokenFraction);
  const fractions = digits === null
    ? readAmounts(spokenFraction).filter(value => value.length === 2) : [digits];
  return wholes.flatMap(value => fractions.map(fraction => shift(value, fraction, zeros)));
}

// Move the decimal point right on the digits themselves, avoiding float errors.
function shift(whole, fraction, zeros) {
  if (!zeros) return `${whole}.${fraction}`;
  const padded = fraction.padEnd(zeros, '0');
  const integer = (whole + padded.slice(0, zeros)).replace(/^0+(?=[0-9])/, '');
  const rest = padded.slice(zeros);
  return rest ? `${integer}.${rest}` : integer;
}
