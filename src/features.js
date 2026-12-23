// Log-mel features for the NeMo CTC model (16 kHz mono, 80 mel bins). The
// options mirror NeMo's preprocessor so the frontend can be matched to the
// recognizer that sherpa-onnx runs.
const RATE = 16000;

// Tuned against the model: Kaldi-style framing (as sherpa-onnx), 25 ms periodic
// Hann window, 0.97 pre-emphasis, Slaney mels and per-feature normalization.
// On a real English clip this gave 12% character error against the true text,
// where the stock sherpa-onnx frontend gave a clearly worse transcript.
export const defaults = {
  nFft: 512, win: 400, hop: 160, mels: 80, preemph: 0.97,
  guard: 2 ** -24, normalize: 'per_feature', slaney: true, center: true,
  framing: 'kaldi', symmetric: false, logFloor: false
};

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

const hz2mel = (f, slaney) => !slaney ? 2595 * Math.log10(1 + f / 700)
  : f < 1000 ? f / (200 / 3) : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27);
const mel2hz = (m, slaney) => !slaney ? 700 * (10 ** (m / 2595) - 1)
  : m < 15 ? m * (200 / 3) : 1000 * Math.exp((m - 15) * (Math.log(6.4) / 27));

const cache = new Map();
function bank(o) {
  const key = `${o.nFft}/${o.mels}/${o.slaney}`;
  if (cache.has(key)) return cache.get(key);
  const bins = o.nFft / 2 + 1;
  const lo = hz2mel(0, o.slaney), hi = hz2mel(RATE / 2, o.slaney);
  const pts = Array.from({length: o.mels + 2}, (_, i) => mel2hz(lo + (hi - lo) * i / (o.mels + 1), o.slaney));
  const rows = [];
  for (let m = 0; m < o.mels; m++) {
    const row = new Float64Array(bins);
    for (let k = 0; k < bins; k++) {
      const f = k * RATE / o.nFft;
      const up = (f - pts[m]) / (pts[m + 1] - pts[m]);
      const down = (pts[m + 2] - f) / (pts[m + 2] - pts[m + 1]);
      row[k] = Math.max(0, Math.min(up, down)) * (o.slaney ? 2 / (pts[m + 2] - pts[m]) : 1);
    }
    rows.push(row);
  }
  cache.set(key, rows);
  return rows;
}

// pcm: Int16Array. Returns {data: Float32Array [mels * frames], frames}.
export function logMel(pcm, options = {}) {
  const o = {...defaults, ...options};
  const n = pcm.length;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = pcm[i] / 32768;
  const kaldi = o.framing === 'kaldi';
  // librosa: centered frames, reflect pad, whole-signal pre-emphasis.
  // kaldi: sherpa-onnx style (snip_edges=false), per-frame pre-emphasis.
  if (!kaldi && o.preemph) for (let i = n - 1; i > 0; i--) x[i] -= o.preemph * x[i - 1];
  const frames = kaldi ? Math.floor((n + (o.hop >> 1)) / o.hop)
    : o.center ? 1 + Math.floor(n / o.hop) : Math.max(0, 1 + Math.floor((n - o.win) / o.hop));
  const reflect = i => {
    if (kaldi) { if (i < 0) i = -i - 1; if (i >= n) i = 2 * n - 1 - i; } else {
      if (i < 0) i = -i; if (i >= n) i = 2 * (n - 1) - i;
    }
    return i >= 0 && i < n ? x[i] : 0;
  };
  const div = o.symmetric ? o.win - 1 : o.win;
  const window = Float64Array.from({length: o.win}, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / div));
  const rows = bank(o);
  const bins = o.nFft / 2 + 1;
  const out = new Float32Array(o.mels * frames);
  const re = new Float64Array(o.nFft), im = new Float64Array(o.nFft), power = new Float64Array(bins);
  const frame = new Float64Array(o.win);
  for (let t = 0; t < frames; t++) {
    re.fill(0); im.fill(0);
    const start = kaldi ? t * o.hop + (o.hop >> 1) - (o.win >> 1)
      : o.center ? t * o.hop - o.nFft / 2 + ((o.nFft - o.win) >> 1) : t * o.hop;
    for (let i = 0; i < o.win; i++) frame[i] = reflect(start + i);
    if (kaldi && o.preemph) {
      for (let i = o.win - 1; i > 0; i--) frame[i] -= o.preemph * frame[i - 1];
      frame[0] -= o.preemph * frame[0];
    }
    for (let i = 0; i < o.win; i++) re[i] = frame[i] * window[i];
    fft(re, im);
    for (let k = 0; k < bins; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    for (let m = 0; m < o.mels; m++) {
      let sum = 0;
      for (let k = 0; k < bins; k++) sum += rows[m][k] * power[k];
      out[m * frames + t] = o.logFloor ? Math.log(Math.max(sum, 1.1920929e-7)) : Math.log(sum + o.guard);
    }
  }
  if (o.normalize === 'per_feature' && frames > 1) {
    for (let m = 0; m < o.mels; m++) {
      let mean = 0;
      for (let t = 0; t < frames; t++) mean += out[m * frames + t];
      mean /= frames;
      let v = 0;
      for (let t = 0; t < frames; t++) v += (out[m * frames + t] - mean) ** 2;
      const std = Math.sqrt(v / (frames - 1)) + 1e-5;
      for (let t = 0; t < frames; t++) out[m * frames + t] = (out[m * frames + t] - mean) / std;
    }
  }
  return {data: out, frames};
}
