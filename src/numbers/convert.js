import {readAmounts, suggestAmounts} from './amounts.js';
import {hasPoint, readDecimals} from './decimals.js';
import {readDigits} from './digits.js';
import {
  HALF, MAX_TEXT_LENGTH, POINT, SEPARATOR, alternation, contractions, digitWord, digits, placeWord, scales,
  small
} from './words.js';

// The recognizer puts ។ or , between digit words (មួយ។ពី។បី).
const GAP = `[${SEPARATOR}។,]*`;
// A word directly after a subscript sign or before a dependent vowel or sign
// belongs to a longer word: រយៈ ("period") is not រយ (100).
const START = '(?<!\\u17d2)';
const END = '(?![\\u17b6-\\u17d3])';
const NUMERAL = '[0-9០-៩]';
const numberWord = alternation([...small, ...scales, ...contractions, ...digits].map(([word]) => word));
const WORD = START + `(?:${[
  // The recognizer sometimes cuts ពីរ to ពី. It is read as 2 only as a separate
  // word inside a digit run; before a place word it only leads to a suggestion.
  // ពីរយប់ ("two nights") is excluded.
  `ពី(?=${GAP}(?:${placeWord})${END}(?!ប់))`,
  numberWord,
  // Whole numerals only, and never part of a decimal such as 1.5.
  `(?<!${NUMERAL}\\.?)${NUMERAL}+(?!\\.?${NUMERAL})`,
  '(?<![\\u1780-\\u17d3])ពី(?![\\u1780-\\u17d3])',
  // ទី ("the", ordinal marker) is also written for ពីរ in the middle of a digit
  // run: មួយទីបីបួន → 1234. At the edges of a run it is kept.
  'ទី',
  `(?<=(?:${digitWord})${GAP})សិប`,
  `(?<=(?:${placeWord})${GAP})${HALF}`
].join('|')})` + END;
// ចុច is a decimal point only directly between number words, since it also means
// "press": ចុចពីរដង is "press twice".
const SPACE = `[${SEPARATOR}]*`;
const POINT_WORD = `${SPACE}${POINT}(?!${SPACE}(?:${digitWord})${SPACE}ដង)${SPACE}`;
const spanPattern = new RegExp(`${WORD}(?:(?:${POINT_WORD}|${GAP})${WORD})*`, 'gu');

const hasValue = new RegExp(`${digitWord}|ដប់|ម្ភៃ|សិប|សូន|${NUMERAL}`, 'u');
const hasAmountWord = new RegExp(`${placeWord}|ដប់|ដណ្តប់|ម្ភៃ|សិប|មួន`, 'u');

// Convert the numbers between ។ and , separately.
function convertPieces(run, numbers) {
  return run.split(/([។,]\s*)/u)
    .map((piece, i) => i % 2 ? piece : convertRun(piece, numbers)).join('');
}

// Convert one run of number words. Returns its new text and appends what was
// found to numbers. Anything unclear or ambiguous stays as spoken.
function convertRun(run, numbers) {
  if (!hasValue.test(run)) return run;
  const convertedTo = value => {
    numbers.push({source: run, value, status: 'converted'});
    return value;
  };
  const decimal = hasPoint(run);
  if (decimal && /[។,]/u.test(run)) return convertPieces(run, numbers);
  if (!decimal && !hasAmountWord.test(run)) {
    const value = readDigits(run);
    // A lone word stays as spoken (មួយ also means "a").
    return value === null || value.length < 2 ? run : convertedTo(value);
  }

  const values = decimal ? readDecimals(run) : readAmounts(run);
  if (values.length === 1) return convertedTo(values[0]);
  if (values.length > 1) {
    numbers.push({source: run, value: null, status: 'ambiguous', suggestions: values});
    return run;
  }

  // Punctuation is either a pause inside one amount or a break between two.
  // Split only when the whole run cannot be a single amount.
  if (/[។,]/u.test(run)) {
    const joined = run.replace(/[។,]/gu, ' ');
    const suggestions = [...new Set([...readAmounts(joined), ...suggestAmounts(joined)])];
    if (!suggestions.length) return convertPieces(run, numbers);
    numbers.push({source: run, value: null, status: 'unclear', suggestions});
    return run;
  }
  numbers.push({source: run, value: null, status: 'unclear', suggestions: decimal ? [] : suggestAmounts(run)});
  return run;
}

// Replace spoken numbers inside free text with Latin digits: amounts
// (មួយពាន់ប្រាំរយ → 1500), decimals (ដប់ចុចប្រាំ → 10.5) and digit-by-digit runs.
export function convertNumbers(transcript) {
  const text = transcript.normalize('NFC');
  const numbers = [];
  if (text.length > MAX_TEXT_LENGTH) return {text, numbers};
  const converted = text.replace(spanPattern, span => {
    const [, lead = '', run, tail = ''] = span.match(/^(ទី)?(.*?)(ទី)?$/su);
    return lead + convertRun(run, numbers) + tail;
  });
  return {text: converted, numbers};
}
