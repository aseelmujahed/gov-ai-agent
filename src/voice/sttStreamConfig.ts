// sttStreamConfig.ts
// Centralized configuration for Google Cloud Speech-to-Text Streaming API (v1 gRPC)

export const STT_STREAM_CONFIG = {
  config: {
    encoding: "LINEAR16" as const,
    sampleRateHertz: 16000,
    languageCode: "ar-JO",
    alternativeLanguageCodes: ["ar"],
    model: "latest_short",
    useEnhanced: true,
    enableAutomaticPunctuation: true,
    audioChannelCount: 1,
    metadata: {
      interactionType: "VOICE_COMMAND",
      microphoneDistance: "NEARFIELD",
      originalMediaType: "AUDIO",
      recordingDeviceType: "SMARTPHONE",
    },
  },
  // ── Key latency settings ──────────────────────────────────────────────────
  //
  // singleUtterance: true
  //   Google runs its own VAD. Once it detects end-of-speech it emits
  //   END_OF_SINGLE_UTTERANCE, then immediately finalizes.
  //   Without this, Google keeps waiting for more audio and re-emits
  //   the same partial every time silence chunks arrive.
  //
  // enableVoiceActivityEvents: true
  //   Emits SPEECH_ACTIVITY_BEGIN and SPEECH_ACTIVITY_END events so the
  //   backend can react instantly (call recognizeStream.end()) instead of
  //   waiting for the full gRPC stream to time out.
  //
  interimResults: true,     // still receive partials while speaking
  singleUtterance: true,    // Google self-detects end-of-speech → finalizes fast
  enableVoiceActivityEvents: true, // get SPEECH_ACTIVITY_END event

  // Max duration a single STT stream can be open before Google closes it.
  // With singleUtterance:true this is rarely hit (Google ends it on its own).
  MAX_STREAM_DURATION_MS: 55_000,
};

// Short Arabic phrases that should trigger an immediate frontend-stop
export const SHORT_PHRASE_SHORTCUTS = [
  "نعم", "لا", "أيوه", "ايوه", "آه", "اه", "أه",
  "موافق", "صح", "غلط", "بدي", "ما بدي",
  "تمام", "ماشي", "حسناً", "حسنا", "شكراً", "شكرا",
];
