import {parseCode} from './stock-code.js';
import {convertNumbers} from './numbers/convert.js';

// Off by default: transcripts are sensitive. Enable with LOG_TRANSCRIPTS=1.
const logTranscripts = process.env.LOG_TRANSCRIPTS === '1';

export function logResult(source,result) {
  if (logTranscripts) console.log(source,JSON.stringify(result));
  return result;
}

export function previewResult(transcript) {
  return {transcript,text:convertNumbers(transcript).text};
}

// The transcript and the same text with spoken numbers converted to digits.
export function textResult(transcript) {
  const {text,numbers} = convertNumbers(transcript);
  return {transcript,text,numbers,needsReview:numbers.some(n => n.status !== 'converted')};
}

export function transcribeResult(transcript,rules) {
  return {...parseCode(transcript,rules),...textResult(transcript)};
}

// Digits-only result: the spoken digit words from the constrained decoder,
// resolved by the same rules as /v1/stock-code. code is set only when one
// reading remains, and still needs confirmation. margin is how far the audio
// is from digit words (near 0 = clean digits); it is not calibrated yet.
export function codeResult({text,margin},rules) {
  const parsed = parseCode(text,rules);
  return {
    ...parsed,
    text:convertNumbers(text).text,
    code:parsed.candidates.length === 1 ? parsed.candidates[0] : null,
    margin:Number(margin.toFixed(3))
  };
}
