// One bounded, little-endian PCM16 clip per request. No filenames or
// transcripts are logged. stdout is a length-prefixed UTF-8 protocol.
#include <stdio.h>
#include <string.h>
#include "c-api.h"

enum { RATE = 16000, MAX_SAMPLES = 16 * RATE, MAX_TEXT = 65536 };
static int16_t pcm[MAX_SAMPLES];
static float samples[MAX_SAMPLES];
static char text[MAX_TEXT];

int main(int argc, char **argv) {
  if (argc != 4) return 1;
  SherpaOnnxOfflineRecognizerConfig config = {0};
  config.feat_config.sample_rate = RATE;
  config.feat_config.feature_dim = 80;
  config.model_config.nemo_ctc.model = argv[1];
  config.model_config.tokens = argv[2];
  config.model_config.provider = "cpu";
  config.model_config.num_threads = 2;
  config.decoding_method = "greedy_search";
  const SherpaOnnxOfflineRecognizer *asr = SherpaOnnxCreateOfflineRecognizer(&config);
  if (!asr) return 2;

  SherpaOnnxVadModelConfig cfg = {0};
  cfg.silero_vad.model = argv[3];
  cfg.silero_vad.threshold = 0.65f;
  cfg.silero_vad.min_speech_duration = 0.24f;
  cfg.silero_vad.min_silence_duration = 0.65f;
  cfg.silero_vad.max_speech_duration = 16;
  cfg.silero_vad.window_size = 512;
  cfg.sample_rate = RATE;
  cfg.num_threads = 1;
  cfg.provider = "cpu";
  const SherpaOnnxVoiceActivityDetector *vad = SherpaOnnxCreateVoiceActivityDetector(&cfg, 20);
  if (!vad) return 3;
  uint32_t n = 0;
  if (fwrite(&n, 4, 1, stdout) != 1 || fflush(stdout)) return 4;
  while (fread(&n, 4, 1, stdin) == 1) {
    if (!n || n > MAX_SAMPLES || fread(pcm, 2, n, stdin) != n) return 5;
    SherpaOnnxVoiceActivityDetectorReset(vad);
    for (uint32_t i = 0; i < n; i++) samples[i] = pcm[i] / 32768.0f;
    for (uint32_t i = 0; i < n; i += 512)
      SherpaOnnxVoiceActivityDetectorAcceptWaveform(vad, samples + i, n-i < 512 ? n-i : 512);
    SherpaOnnxVoiceActivityDetectorFlush(vad);
    uint32_t used = 0;
    while (!SherpaOnnxVoiceActivityDetectorEmpty(vad)) {
      const SherpaOnnxSpeechSegment *part = SherpaOnnxVoiceActivityDetectorFront(vad);
      if (!part) return 6;
      if (part->n >= RATE / 4) {
        const SherpaOnnxOfflineStream *s = SherpaOnnxCreateOfflineStream(asr);
        if (!s) return 7;
        SherpaOnnxAcceptWaveformOffline(s, RATE, part->samples, part->n);
        SherpaOnnxDecodeOfflineStream(asr, s);
        const SherpaOnnxOfflineRecognizerResult *result = SherpaOnnxGetOfflineStreamResult(s);
        if (!result || !result->text) return 8;
        size_t len = strlen(result->text);
        if (len >= MAX_TEXT - used) return 9;
        if (used && len) text[used++] = ' ';
        memcpy(text + used, result->text, len);
        used += len;
        SherpaOnnxDestroyOfflineRecognizerResult(result);
        SherpaOnnxDestroyOfflineStream(s);
      }
      SherpaOnnxDestroySpeechSegment(part);
      SherpaOnnxVoiceActivityDetectorPop(vad);
    }
    if (fwrite(&used, 4, 1, stdout) != 1 || fwrite(text, 1, used, stdout) != used || fflush(stdout)) return 10;
  }
  SherpaOnnxDestroyVoiceActivityDetector(vad);
  SherpaOnnxDestroyOfflineRecognizer(asr);
  return 0;
}
