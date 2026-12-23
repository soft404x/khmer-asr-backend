import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCodeSpeech} from '../src/code-speech.js';
import {parseCode} from '../src/stock-code.js';
import {logMel} from '../src/features.js';

const engine = createCodeSpeech();

// Model scores for a list of pieces: 2 frames per piece and 1 blank between,
// with one confusable frame where a non-digit token outranks the true piece.
function scores(pieces, {distract = false} = {}) {
  const ids = pieces.map(piece => {
    const id = engine.tokens.findIndex(token => token.replace('▁', '') === piece);
    assert.ok(id >= 0, piece);
    return id;
  });
  const wrong = engine.tokens.indexOf('ភាំ');
  assert.ok(wrong >= 0);
  const rows = [];
  const row = (best, second) => {
    const r = new Float32Array(engine.tokens.length).fill(-20);
    r[best] = -0.1;
    if (second !== undefined) r[second] = -0.7;
    rows.push(r);
  };
  ids.forEach((id, i) => {
    row(id); row(distract && i % 2 ? wrong : id, distract && i % 2 ? id : undefined);
    row(engine.blank);
  });
  const flat = new Float32Array(rows.length * engine.tokens.length);
  rows.forEach((r, i) => flat.set(r, i * engine.tokens.length));
  return [flat, rows.length, engine.tokens.length];
}

test('constrained search spells only digit words', () => {
  const spoken = [['មួ', 'យ'], ['ពី', 'រ'], ['បី'], ['បួ', 'ន']].flat();
  const clean = engine.fromScores(...scores(spoken));
  assert.equal(clean.text, 'មួយពីរបីបួន');
  assert.equal(parseCode(clean.text).candidates[0], '1234');
  assert.ok(clean.margin < 0.01);
  const noisy = engine.fromScores(...scores(spoken, {distract: true}));
  assert.equal(noisy.text, 'មួយពីរបីបួន');
  assert.ok(noisy.margin > 0.05);
});
test('repeated pieces need a blank and zeros are kept', () => {
  const r = engine.fromScores(...scores(['បី', 'បី', 'សូ', 'ន', '្', 'យ']));
  assert.equal(r.text, 'បីបីសូន្យ');
  assert.equal(parseCode(r.text).candidates[0], '330');
});
test('features: 80 bins, one frame per 10 ms', () => {
  const {frames, data} = logMel(new Int16Array(16000).fill(1000));
  assert.equal(frames, 100);
  assert.equal(data.length, 80 * 100);
  assert.ok(data.every(Number.isFinite));
});
test('silence is not decoded', async () => {
  assert.deepEqual(await engine.decode(Buffer.alloc(64000)), {text: '', margin: 0});
});
