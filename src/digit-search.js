// Finds the best model path that spells only digit words.

const WORDS = ['សូន្យ', 'សូន', 'មួយ', 'ពីរ', 'បី', 'បួន', 'ប្រាំ'];
const DIGIT_CHARS = [...'0123456789០១២៣៤៥៦៧៨៩'];
export const NEG = -1e30;

// Prefix tree over vocabulary pieces: every way of spelling a digit word.
export function lexicon(tokens) {
  const pieces = new Map();
  tokens.forEach((token, id) => {
    const key = token.replace('▁', '').normalize('NFC');
    if (!key) return;
    if (!pieces.has(key)) pieces.set(key, []);
    pieces.get(key).push(id);
  });
  const spaceId = tokens.indexOf('▁');
  const nodes = [{token: -1, children: new Map(), end: true}];
  const child = (from, token) => {
    let next = nodes[from].children.get(token);
    if (next === undefined) {
      next = nodes.length;
      nodes.push({token, children: new Map(), end: false});
      nodes[from].children.set(token, next);
    }
    return next;
  };
  const spell = (word, at, node) => {
    if (at === word.length) { nodes[node].end = true; return; }
    for (let to = at + 1; to <= word.length; to++)
      for (const id of pieces.get(word.slice(at, to)) ?? []) spell(word, to, child(node, id));
  };
  for (const word of WORDS) spell(word.normalize('NFC'), 0, 0);
  for (const digit of DIGIT_CHARS) spell(digit, 0, 0);
  if (spaceId >= 0) spell('▁', 0, 0);
  if (nodes.length < 20 || nodes[0].children.size === 0) throw Error('Digit lexicon unavailable');
  return nodes;
}

// CTC Viterbi restricted to the lexicon. State i < n: node i after a blank (or
// at the start); state n + i: node i while its piece is being emitted.
export function search(logprobs, frames, classes, blank, nodes) {
  const n = nodes.length;
  const preds = Array.from({length: n}, () => []);
  nodes.forEach((node, from) => {
    const targets = new Set(node.children.values());
    if (node.end) for (const next of nodes[0].children.values()) targets.add(next);
    for (const next of targets) preds[next].push(from);
  });
  let blankScore = new Float64Array(n).fill(NEG), pieceScore = new Float64Array(n).fill(NEG);
  blankScore[0] = 0;
  const back = new Int32Array(frames * 2 * n);
  for (let t = 0; t < frames; t++) {
    const row = t * classes;
    const nextBlank = new Float64Array(n).fill(NEG), nextPiece = new Float64Array(n).fill(NEG);
    for (let i = 0; i < n; i++) {
      const keep = pieceScore[i] > blankScore[i] ? n + i : i;
      const best = keep === i ? blankScore[i] : pieceScore[i];
      if (best > NEG / 2) { nextBlank[i] = best + logprobs[row + blank]; back[t * 2 * n + i] = keep; }
    }
    for (let m = 1; m < n; m++) {
      const lp = logprobs[row + nodes[m].token];
      let best = pieceScore[m], from = n + m;
      for (const p of preds[m]) {
        if (blankScore[p] > best) { best = blankScore[p]; from = p; }
        if (p !== 0 && pieceScore[p] > best && nodes[p].token !== nodes[m].token) { best = pieceScore[p]; from = n + p; }
      }
      if (best > NEG / 2) { nextPiece[m] = best + lp; back[t * 2 * n + n + m] = from; }
    }
    blankScore = nextBlank; pieceScore = nextPiece;
  }
  let state = -1, score = NEG;
  for (let i = 0; i < n; i++) {
    if (!nodes[i].end) continue;
    if (blankScore[i] > score) { score = blankScore[i]; state = i; }
    if (i && pieceScore[i] > score) { score = pieceScore[i]; state = n + i; }
  }
  if (state < 0) return {ids: [], score: NEG};
  const ids = [];
  for (let t = frames - 1; t >= 0; t--) {
    const from = back[t * 2 * n + state];
    if (state >= n && from !== state) ids.push(nodes[state - n].token);
    state = from;
  }
  return {ids: ids.reverse(), score};
}
