import {readFileSync} from 'node:fs';
import {readAmounts} from './numbers/amounts.js';
import {hasPoint, readDecimals} from './numbers/decimals.js';
import {MAX_TEXT_LENGTH, digits, stripSeparators, toLatinDigits} from './numbers/words.js';

const MAX_CODES = 64;
const MAX_CODE_LENGTH = 32;
const MAX_RESULTS = 4;

export function stockRules(env = process.env) {
  const length = Number(env.STOCK_CODE_LENGTH || 0);
  if (!Number.isInteger(length) || length < 0 || length > MAX_CODE_LENGTH) {
    throw Error('Invalid code length');
  }
  let catalog;
  if (env.STOCK_CODES_FILE) {
    const lines = readFileSync(env.STOCK_CODES_FILE, 'utf8')
      .split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const invalid = line => !/^[0-9]{1,32}$/.test(line) || (length && line.length !== length);
    if (!lines.length || lines.some(invalid)) throw Error('Invalid stock catalog');
    catalog = new Set(lines);
  }
  return {length, catalog};
}

export function parseCode(transcript, {length = 0, catalog} = {}) {
  const response = (status, candidates = []) => ({
    transcript, status, candidates, requiresConfirmation: true
  });
  const spoken = toLatinDigits(transcript.normalize('NFC').trim().replace(/[។.!?]+$/u, ''));
  const text = stripSeparators(spoken);
  if (!text) return response('no_speech');
  if (text.length > MAX_TEXT_LENGTH) return response('unrecognized');

  const quantities = hasPoint(spoken) ? readDecimals(spoken) : readAmounts(spoken);
  if (quantities.length) return {...response('quantity'), quantities};

  // Khmer ASR spacing is unreliable. Keep both 6 and 51 for ប្រាំមួយ
  // until a configured code length or known stock list resolves the split.
  const paths = new Map([[0, new Set([''])]]);
  for (let i = 0; i < text.length; i++) {
    const prefixes = paths.get(i);
    if (!prefixes) continue;
    const options = /[0-9]/.test(text[i]) ? [[text[i], text[i]]] : digits;
    for (const [word, digit] of options) {
      if (!text.startsWith(word, i)) continue;
      const next = i + word.length;
      if (!paths.has(next)) paths.set(next, new Set());
      const dest = paths.get(next);
      for (const prefix of prefixes) {
        if (prefix.length < MAX_CODE_LENGTH) dest.add(prefix + digit);
        if (dest.size > MAX_CODES) return response('repeat_digits');
      }
    }
  }

  let values = [...(paths.get(text.length) ?? [])];
  if (!values.length) return response('unrecognized');
  if (length) {
    values = values.filter(value => value.length === length);
    if (!values.length) return response('length_mismatch');
  }
  if (catalog) {
    values = values.filter(value => catalog.has(value));
    if (!values.length) return response('not_in_catalog');
  }
  if (values.length > MAX_RESULTS) return response('repeat_digits');
  if (values.length > 1) return response('ambiguous', values);
  return response(catalog ? 'catalog_match' : 'candidate', values);
}
