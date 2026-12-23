import {
  HALF, SEPARATOR, contractions, digitWord, placeWord, scales, small, stripSeparators, toLatinDigits
} from './words.js';

// Khmer amounts are built from digit words (ប្រាំមួយ = 5+1), tens (ដប់, ម្ភៃ…)
// and places (រយ, ពាន់, ម៉ឺន, សែន, លាន), optionally mixed with numerals
// (15ពាន់). Text counts as an amount only when all of it parses exactly.

const MAX_RESULTS = 4;
const MAX_WALK_STEPS = 20000;
const MILLION = 1e6;
const splitNumerals = new RegExp(`[0-9][${SEPARATOR}]+[0-9]`, 'u');

// Every exact reading of text as an amount. At least one tens or place word is
// required, so digit-by-digit stock codes are never read as amounts.
export function readAmounts(text) {
  const latin = toLatinDigits(text);
  // Joining separate numerals (5 10 ពាន់) would invent a number.
  return splitNumerals.test(latin) ? [] : parse(stripSeparators(latin));
}

function parse(text) {
  const found = new Set();
  let steps = 0;

  // total: completed big places; section: completed hundreds below the next big
  // place; part: current tens/digits; last: kind of the previous word ('' after
  // a big place, 'n' accepts no more digits, 'x' ends the amount, 'm' follows a
  // multiplied million); prev: previous big place (places must strictly
  // decrease); words: a non-digit word was used; trail: place that a lone final
  // digit may abbreviate (ពីរពាន់ប្រាំ = 2005 or 2500).
  function walk(i, state) {
    if (found.size > MAX_RESULTS || ++steps > MAX_WALK_STEPS) return;
    const {total, section, part, last, prev, words, trail} = state;
    const step = (length, changes) => walk(i + length, {...state, ...changes});

    if (i === text.length) {
      if (!words) return;
      found.add(String(total + section + part));
      if (trail && section === 0 && part < 10) found.add(String(total + part * trail / 10));
      return;
    }
    if (last === 'x') return;

    const numeral = text.slice(i).match(/^[1-9][0-9]*/)?.[0];
    if (numeral) {
      const value = Number(numeral);
      if (numeral.length === 1) {
        if (last !== 'd' && last !== 'n') step(1, {part: part + value, last: 'd'});
      } else if (section + part === 0 && (last === '' || last === 'm') && value < prev) {
        step(numeral.length, {part: value, last: 'n', trail: 0});
      }
      return;
    }
    for (const [word, value, kind] of small) {
      if (!text.startsWith(word, i)) continue;
      if (kind === 'd') {
        if (last !== 'd' && last !== 'n') step(word.length, {part: part + value, last: 'd'});
      } else if (kind === 't') {
        if (!['d', 't', 'n'].includes(last)) {
          step(word.length, {part: part + value, last: 't', words: true, trail: 0});
        }
      } else if (kind === 'n') {
        if (last === 'd' && part < 10) {
          step(word.length, {part: part + value, last: 'n', words: true, trail: 0});
        }
      } else if (section === 0 && part < 10) {
        step(word.length, {section: (part || 1) * 100, part: 0, last: 'h', words: true, trail: 0});
      }
    }
    for (const [word, value] of scales) {
      if (!text.startsWith(word, i)) continue;
      const next = {section: 0, part: 0, last: '', prev: value, words: true, trail: value};
      const amount = (section + part || 1) * value;
      if (value < prev && amount < prev) step(word.length, {...next, total: total + amount});
      // មួយពាន់លាន, មួយពាន់ប្រាំរយលាន: the thousands count millions. A digit just
      // before លាន is refused: 5000 then 2 million is two numbers.
      if (value === MILLION && total && prev < MILLION && (last === '' || last === 'h')) {
        step(word.length, {...next, total: (total + section) * value, last: 'm'});
      }
    }
    // Half of the place just spoken: ពីរពាន់កន្លះ = 2500.
    if (text.startsWith(HALF, i)) {
      if (last === 'h') step(HALF.length, {part: 50, last: 'x'});
      else if (last === '' && total) step(HALF.length, {section: prev / 2, last: 'x', trail: 0});
    }
  }

  walk(0, {total: 0, section: 0, part: 0, last: '', prev: Infinity, words: false, trail: 0});
  return [...found].filter(value => Number.isSafeInteger(Number(value)));
}

const tensByDigit = new Map(small.filter(row => row[2] === 't').map(([word, value]) => [value, word]));
const digitValues = new Map(small.filter(row => row[2] === 'd').map(([word, value]) => [word, value]));
const digitTens = new RegExp(`(${digitWord})សិប`, 'gu');
// ពី or ទី heard for ពីរ: before a place word, or ទី between number words.
const cutTwo = new RegExp(`ពី(?=${placeWord})|(?<!^)ទី(?!$)`, 'gu');
// A repeated digit before a place word: ប្រាំប្រាំរយ → ប្រាំរយ.
const stutter = new RegExp(`(${digitWord})\\1(?=${placeWord})`, 'gu');
// Thousands dropped in speech: មួយប្រាំរយ → មួយពាន់ប្រាំរយ.
const implicitThousand = new RegExp(`^(${digitWord})(?=(?:${digitWord})រយ)`, 'u');

// Likely recognizer mistakes, tried only after the exact reading fails. The
// results are suggestions the client must confirm.
export function suggestAmounts(run) {
  const latin = toLatinDigits(run);
  if (splitNumerals.test(latin)) return [];
  const text = stripSeparators(latin);
  let fixed = text;
  for (const [from, to] of contractions) fixed = fixed.replaceAll(from, to);
  fixed = fixed.replace(cutTwo, 'ពីរ')
    .replace(digitTens, (_, word) => tensByDigit.get(digitValues.get(word) * 10));
  const collapsed = fixed.replace(stutter, '$1');
  const variants = new Set([fixed, collapsed, collapsed.replace(implicitThousand, '$1ពាន់')]);
  variants.delete(text);
  return [...new Set([...variants].flatMap(readAmounts))];
}
