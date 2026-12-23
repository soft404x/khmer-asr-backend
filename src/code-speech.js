import {readFileSync} from 'node:fs';
import * as ort from 'onnxruntime-node';
import {modelPaths, maxBytes} from './speech.js';
import {NEG, lexicon, search} from './digit-search.js';
import {logMel} from './features.js';

// Digits-only decoding. The same CTC model runs in-process, but the best path
// is searched only among sequences of spoken digit words (or Latin/Khmer
// digits), so a mis-heard word can only become another digit, never ភាំ.
// The result is spoken digit words; stock-code.js turns them into candidates.

const MIN_PEAK = 0.01; // below about -40 dBFS there is nothing to decode

export function createCodeSpeech() {
  const [model, tokensFile] = modelPaths();
  const tokens = readFileSync(tokensFile, 'utf8').split('\n').filter(Boolean)
    .map(line => line.slice(0, line.lastIndexOf(' ')));
  const blank = tokens.indexOf('<blk>');
  if (blank < 0) throw Error('Blank token missing');
  const nodes = lexicon(tokens);
  let session, busy = false;
  const load = () => session ??= ort.InferenceSession.create(model, {
    intraOpNumThreads: 2, graphOptimizationLevel: 'all', logSeverityLevel: 4
  });
  const fromScores = (logprobs, steps, classes) => {
    let free = 0;
    for (let t = 0; t < steps; t++) {
      let top = NEG;
      for (let c = 0; c < classes; c++) top = Math.max(top, logprobs[t * classes + c]);
      free += top;
    }
    const {ids, score} = search(logprobs, steps, classes, blank, nodes);
    const text = ids.map(id => tokens[id]).join('').replaceAll('▁', ' ').trim();
    return {text, margin: ids.length && score > NEG / 2 ? (free - score) / steps : 0};
  };
  return {
    fromScores,
    tokens,
    blank,
    load: async () => { await load(); },
    close() { session = undefined; },
    // Returns {text, margin}. margin is the per-frame score lost against the
    // unrestricted best path: near 0 for clean digits, large for other speech.
    async decode(pcm) {
      if (busy) throw Error('Busy');
      if (!Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2 || pcm.length > maxBytes)
        throw Error('Invalid PCM');
      busy = true;
      try {
        const samples = new Int16Array(pcm.length / 2);
        for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2);
        let peak = 0;
        for (let i = 0; i + 1600 <= samples.length; i += 1600) {
          let sum = 0;
          for (let j = i; j < i + 1600; j++) sum += samples[j] * samples[j];
          peak = Math.max(peak, Math.sqrt(sum / 1600) / 32768);
        }
        if (peak < MIN_PEAK) return {text: '', margin: 0};
        const {data, frames} = logMel(samples);
        if (frames < 8) return {text: '', margin: 0};
        const out = await (await load()).run({
          audio_signal: new ort.Tensor('float32', data, [1, 80, frames]),
          length: new ort.Tensor('int64', BigInt64Array.of(BigInt(frames)), [1])
        });
        const [, steps, classes] = out.logprobs.dims;
        return fromScores(out.logprobs.data, steps, classes);
      } finally { busy = false; }
    }
  };
}
