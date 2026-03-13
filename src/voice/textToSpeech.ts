import { getGoogleAccessToken, invalidateGoogleAccessToken } from "./googleAuth";
import { spawn } from "child_process";

const GOOGLE_TTS_URL =
  "https://texttospeech.googleapis.com/v1beta1/text:synthesize";

const PROJECT_ID = "project-5ff98d90-7eb2-4e1d-bdf";

// ⚡ In-memory TTS cache
const TTS_CACHE = new Map<string, Buffer>();
const TTS_CACHE_MAX = 50;

export async function textToSpeech(text: string): Promise<Buffer> {
  if (TTS_CACHE.has(text)) {
    console.log("[TTS] Cache hit — skipping API call");
    return TTS_CACHE.get(text)!;
  }

  const accessToken = await getGoogleAccessToken();

  const requestBody = {
    audioConfig: {
      audioEncoding: "MP3",
      pitch: 0,
      speakingRate: 1
    },
    input: {
      text: `. ${text}.`
    },
    voice: {
      languageCode: "ar-001",
      modelName: "gemini-2.5-flash-tts",
      name: "Enceladus"
    }
  };

  const response = await fetch(GOOGLE_TTS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      "x-goog-user-project": PROJECT_ID
    },
    body: JSON.stringify(requestBody)
  });

  if (!response.ok) {
    const errText = await response.text();

    console.error("[TTS] Google TTS FAILED");
    console.error("[TTS] Status:", response.status);
    console.error("[TTS] Response Body:", errText);

    if (response.status === 401 || response.status === 403) {
      invalidateGoogleAccessToken();
    }

    throw new Error("Google TTS failed");
  }

  const data = await response.json();
  const rawAudio = Buffer.from(data.audioContent, "base64");

  console.log(
    `[TTS] RAW audio from Google: ${rawAudio.length} bytes`
  );

  const audio = await prependSilence(rawAudio, 200);

  const estimatedMs = Math.round((audio.length / 16000) * 1000);

  console.log(
    `[TTS] After processing: ${audio.length} bytes (~${estimatedMs}ms)`
  );
  if (TTS_CACHE.size >= TTS_CACHE_MAX) {
    TTS_CACHE.delete(TTS_CACHE.keys().next().value as string);
  }

  TTS_CACHE.set(text, audio);

  return audio;
}

/**
 * Adds leading silence to protect the first spoken word from Android
 * MediaPlayer startup latency.
 */
function prependSilence(mp3: Buffer, ms: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {

    const ff = spawn("ffmpeg", [
      "-i", "pipe:0",
      "-af",
      [
        `adelay=${ms}:all=1`,
        "silenceremove=stop_periods=-1:stop_duration=1:stop_threshold=-60dB",
        "apad=pad_dur=0.25"
      ].join(","),
      "-map_metadata", "-1",
      "-ar", "48000",
      "-c:a", "aac",
      "-b:a", "128k",
      "-profile:a", "aac_low",
      "-f", "adts",
      "pipe:1"
    ]);
    const chunks: Buffer[] = [];

    ff.stdout.on("data", (c: Buffer) => chunks.push(c));

    ff.stderr.on("data", () => { });

    ff.on("close", (code: number) => {
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new Error(`ffmpeg silence prepend failed (exit ${code})`));
      }
    });

    ff.on("error", reject);

    ff.stdin.write(mp3);
    ff.stdin.end();
  });
}