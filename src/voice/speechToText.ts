import { getGoogleAccessToken, invalidateGoogleAccessToken } from "./googleAuth";

// Google Cloud Speech-to-Text v2 REST endpoint.
// The `_` recognizer ID means "inline" (no pre-created Recognizer resource needed).
const PROJECT_ID = "project-5ff98d90-7eb2-4e1d-bdf";
const GOOGLE_STT_URL =
  `https://speech.googleapis.com/v2/projects/${PROJECT_ID}/locations/global/recognizers/_:recognize`;

export async function speechToText(pcmBuffer: Buffer): Promise<string> {
  // Measure token fetch separately — on a cold start this can cost 300–500ms.
  console.time("  [STT-internal] token_fetch");
  const accessToken = await getGoogleAccessToken();
  console.timeEnd("  [STT-internal] token_fetch");

  // Google STT v2 request body.
  // We use explicit_decoding_config because the audio is raw LINEAR16 PCM
  // (s16le, no WAV header) produced by FFmpeg at 16kHz mono.
  const requestBody = {
    config: {
      explicit_decoding_config: {
        encoding: "LINEAR16",
        sample_rate_hertz: 16000,
        audio_channel_count: 1,
      },
      language_codes: ["ar-JO"],
      model: "latest_short",
    },
    // Audio content must be base64-encoded in the v2 synchronous API.
    content: pcmBuffer.toString("base64"),
  };

  console.time("  [STT-internal] http_request");
  const response = await fetch(GOOGLE_STT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      "x-goog-user-project": PROJECT_ID,
    },
    body: JSON.stringify(requestBody),
  });
  console.timeEnd("  [STT-internal] http_request");

  if (!response.ok) {
    const errText = await response.text();
    console.error("[STT] Google STT v2 FAILED");
    console.error("[STT] Status:", response.status);
    console.error("[STT] Response Body:", errText);

    // Invalidate the cached token on auth errors so the next request refreshes it.
    if (response.status === 401 || response.status === 403) {
      invalidateGoogleAccessToken();
    }

    throw new Error("Google STT v2 failed");
  }

  const data = await response.json();

  // v2 response: { results: [{ alternatives: [{ transcript, confidence }] }] }
  const transcript: string =
    data.results?.[0]?.alternatives?.[0]?.transcript ?? "";

  console.log("[STT] Google STT v2 transcript:", transcript);

  return transcript;
}
