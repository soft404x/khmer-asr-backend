// Khmer number vocabulary and text helpers shared by the number parsers.

// Normalize the Khmer word (first element) of each table row to NFC.
const nfc = rows => rows.map(([word, ...rest]) => [word.normalize('NFC'), ...rest]);

export const MAX_TEXT_LENGTH = 512;

// Only isolated digits. Never infer a digit by dropping an unknown syllable.
export const digits = nfc([
  ['សូន្យ', '0'], ['សូន', '0'], ['មួយ', '1'], ['ពីរ', '2'], ['បី', '3'],
  ['បួន', '4'], ['ប្រាំ', '5'], ['ប្រាំមួយ', '6'], ['ប្រាំពីរ', '7'],
  ['ប្រាំបី', '8'], ['ប្រាំបួន', '9']
]);

// Words below one thousand. Kinds: d = digit, t = tens, h = hundred,
// n = teen suffix (ប្រាំដណ្តប់ = 15, written with either subscript).
export const small = nfc([
  ...digits.filter(([, digit]) => digit !== '0').map(([word, digit]) => [word, Number(digit), 'd']),
  ['ដប់', 10, 't'], ['ម្ភៃ', 20, 't'], ['សាមសិប', 30, 't'], ['សែសិប', 40, 't'],
  ['ហាសិប', 50, 't'], ['ហុកសិប', 60, 't'], ['ចិតសិប', 70, 't'], ['ប៉ែតសិប', 80, 't'],
  ['កៅសិប', 90, 't'], ['រយ', 100, 'h'], ['ដណ្តប់', 10, 'n'], ['ដណ្ដប់', 10, 'n']
]);
export const scales = nfc([['លាន', 1e6], ['សែន', 1e5], ['ម៉ឺន', 1e4], ['ពាន់', 1e3]]);
export const HALF = 'កន្លះ'.normalize('NFC');
export const POINT = 'ចុច';

// The recognizer often merges syllables, e.g. មួយពាន់ → មួន.
export const contractions = [['មួន', 'មួយពាន់']]
  .map(pair => pair.map(word => word.normalize('NFC')));

// Regex alternation of the given words, longest first.
export const alternation = words => [...words].sort((a, b) => b.length - a.length).join('|');
export const digitWord = alternation(small.filter(row => row[2] === 'd').map(([word]) => word));
export const placeWord = alternation(['រយ', ...scales.map(([word]) => word)]);

// Whitespace and zero-width characters that carry no meaning in Khmer text.
export const SEPARATOR = '\\s\\u200b\\u200c\\u200d\\ufeff';
const separators = new RegExp(`[${SEPARATOR}]+`, 'gu');
export const stripSeparators = text => text.replace(separators, '');
export const toLatinDigits = text =>
  text.replace(/[០-៩]/gu, digit => String(digit.charCodeAt(0) - 0x17e0));
