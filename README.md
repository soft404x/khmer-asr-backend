# VTS Khmer stock-code API

Local macOS evaluation server for **one numeric stock code per utterance**. The Express service sends audio through private pipes to a warm sherpa-onnx worker. Silero filters non-speech and Sota v1 transcribes Khmer. The server keeps the raw transcript separate from suggested codes. It never modifies inventory.

## Start on this Mac

Use Node 26.15.1 LTS and npm 11.21.3. From this directory, run `npm start`. The server binds only to `127.0.0.1:3210`. Use Ctrl+C to stop it. The Flutter app still runs independently.

For a clean install on macOS with Xcode command line tools, keep the sibling Flutter project in place and run the following commands from this folder.

```sh
node scripts/check-lock.js
npm ci --ignore-scripts --no-audit
npm audit
npm audit signatures
npm run prepare:runtime
npm test
npm start
```

The runtime setup uses the pinned sherpa-onnx macOS archive from pub.dev, verifies its SHA-256 against the Flutter lockfile pin, and compiles the local C helper. Set `SHERPA_ARCHIVE` to use an existing archive offline. There is no runtime package or model download. The helper setup targets macOS only.

The server reads these files relative to the project folder or a server-side `MODEL_ROOT` with the same structure. It checks their SHA-256 digests at startup.

- `local-models/sota-v1/model.int8.onnx`
- `local-models/sota-v1/tokens.txt`
- `assets/vad/silero_vad.onnx`

The model files are git-ignored (`/local-models/`, `*.onnx`) and are not committed. Review [Sota's preview terms](https://huggingface.co/muyleanging/Sota-ASR-Khmer-26M-ONNX) and obtain commercial rights before using the model in production. See also [Silero VAD](https://github.com/snakers4/silero-vad) and [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx).

## Stock codes

Ask the speaker to say one digit at a time. Use a short pause, especially between 5 and the next digit. Avoid prices, quantities and introductory words. Use a string in Flutter and in the database so zeros are retained.

```sh
curl -s http://127.0.0.1:3210/v1/stock-code \
  -H 'Content-Type: application/json' \
  --data '{"text":"សូន្យ សូន្យ មួយ ពីរ ប្រាំ"}'
```

```json
{"transcript":"សូន្យ សូន្យ មួយ ពីរ ប្រាំ","status":"candidate","candidates":["00125"],"requiresConfirmation":true}
```

Optional settings are read at startup.

- Set `STOCK_CODE_LENGTH=5` only if **every** stock code has five digits. The default allows 1–32 digits.
- Set `STOCK_CODES_FILE` to a private UTF-8 file outside the project containing one ASCII digit string per line. Avoid exporting names, prices or other inventory details. Restart to reload. Invalid catalog entries fail startup.
- Set `PORT` to change the local port. An optional server-side `ASR_KEY` of at least 32 characters enables bearer authentication for HTTP and WebSocket requests. Provision it through a secret manager. Do not embed a service key in Flutter.

Khmer digits, Western digits, and Khmer digit words are accepted. Spacing is unreliable. For example, ប្រាំមួយ may be 6 or 5 followed by 1. Missing digits are never padded. The server uses only exact catalog matches and makes no nearest-neighbor substitutions.

| Status | Client behavior |
| --- | --- |
| candidate / catalog_match | Display the candidate and require confirmation, even for an exact match. |
| ambiguous | Ask the user to select from the returned alternatives or repeat. |
| length_mismatch / not_in_catalog | Ask for another attempt or manual entry. |
| no_speech / unrecognized / repeat_digits | Request clearer digits. No stock code is selected. |

A misheard digit can be another valid code. Always show the matched item for confirmation before acting. Treat transcripts as sensitive plain text.

## Digits-only mode

Use this when the user is entering a stock code or any digit string. It runs the same model in-process through `onnxruntime-node`, but the decoder may only produce spoken digit words (សូន្យ… ប្រាំបួន) or Latin/Khmer digits, so a mis-heard digit becomes another digit and never an unrelated word. It does not use sherpa-onnx.

- `POST /v1/code` takes raw PCM like `/v1/transcribe` and returns `{transcript, text, code, status, candidates, requiresConfirmation, margin}`. `transcript` is the spoken digit words and `text` is the digits. `code` is set only when one reading remains. `ប្រាំមួយ` stays ambiguous (6 or 51) unless `STOCK_CODE_LENGTH` or a catalog settles it, the same as `/v1/stock-code`. Always confirm the code.
- `/v1/code/live` is the WebSocket variant: partials are `{type, transcript, text}` and the final is the `/v1/code` response with `type: "final"`.
- `margin` is the score per frame lost against unrestricted decoding. Clean digits should be near 0. A 4-second English sentence gave about 3.3, because it was forced into digit words. It is not calibrated on Khmer digit recordings yet, so no cutoff is applied. Measure it on real clips before rejecting on it.
- Audio below about -40 dBFS returns empty text. There is no voice-activity trimming, so keep recordings short.
- The audio features are computed in `src/features.js`. They were tuned against the model, and on one English clip they gave a clearly better transcript than the frontend that sherpa-onnx uses. Re-check that on Khmer before relying on it.

`onnxruntime-node` has an install script for optional Linux GPU binaries. It never runs here (`ignore-scripts=true`), and the macOS arm64 binary ships in the package. `scripts/check-lock.js` allows that one package. `global-agent` is pinned to 4.1.10 through `overrides` because 4.1.11 was less than a week old when added.

## Audio

Use signed 16-bit little-endian PCM, mono, 16 kHz, without WAV headers. Limit each utterance to 16 seconds (512,000 bytes). This matches the Flutter recorder format.

- `GET /health` checks HTTP availability.
- `POST /v1/transcribe` takes raw PCM with `Content-Type: application/octet-stream` and returns the same JSON shape as the text endpoint.
- Connect a native client to `ws://127.0.0.1:3210/v1/live`. Send 100 ms binary messages (3,200 bytes each), then a text message containing exactly `stop`. Live messages carry only `transcript` and `text`: the transcript with spoken numbers replaced by Latin digits, both amounts (មួយពាន់ប្រាំរយ → 1500) and digit-by-digit speech (សូន្យ សូន្យ មួយ ពីរ ប្រាំ → 00125). A single digit word stays as spoken (មួយ also means "a"), and ambiguous or malformed amounts are left as spoken and listed in the final message's `numbers` with `suggestions`. Amounts may mix numerals and words (15ពាន់ → 15000) and use teens (ប្រាំដណ្តប់ → 15), halves (បីពាន់កន្លះ → 3500) and billions (មួយពាន់លាន). Spoken decimals use ចុច between number words (ដប់ចុចប្រាំ → 10.5, មួយចុចប្រាំលាន → 1500000), so values in `numbers` and `quantities` can contain a decimal point. Decimals already written as numerals, such as 1.5លាន, are left unchanged. Partial messages have `type: "partial"`; replace the draft each time. The final message has `type: "final"` and also `numbers` and `needsReview`. There is no separate stock-code response in live mode. Close after each utterance. The session expires after 35 seconds and automatically finalizes at 16 seconds of audio.
- The live endpoint reprocesses the bounded audio about once per second. A single worker serves this local trial. It skips busy previews. Retry HTTP 503 or WebSocket 1013 with backoff. Do not treat a dropped connection as a result.

For a public or synthetic fixture already converted to the required format, set `PUBLIC_KM_PCM` when running `npm test` to include a non-stock Khmer clip over both transports. Tests use local ephemeral ports. They do not access a microphone.

## Boundaries

No audio or transcripts are written to disk or logged by the service by default. For local debugging only, start with `LOG_TRANSCRIPTS=1 npm start` to print each final result to the console. Keep request logging disabled in any proxy. Local processes can access the default loopback server. Browser origins are rejected. For a paired Android device use a targeted ADB reverse tunnel only after selecting the device. Do not expose this development server directly to the internet. For deployment add authenticated HTTPS/WSS ingress, user access controls, rate limits, capacity planning and audio privacy review.

Keep the lockfile under review. Install hooks are disabled. Registry signatures, integrity checks and advisory scans reduce risk without proving a package safe. npm audit covers npm advisories, not the native runtime or the model. Review those separately before release.
