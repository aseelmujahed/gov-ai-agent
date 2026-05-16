import { spawn } from "child_process";

import { getGoogleAccessToken, invalidateGoogleAccessToken } from "./googleAuth";
import { getPreGeneratedStaticTtsAudio } from "./preGeneratedStaticTts.js";
import { normalizeTtsText } from "./staticTtsCatalog.js";
import { saveAudioFile } from "../modules/audio/audioFileManager";

const GOOGLE_TTS_URL =
  "https://texttospeech.googleapis.com/v1beta1/text:synthesize";

const PROJECT_ID = "project-5ff98d90-7eb2-4e1d-bdf";

// ⚡ In-memory TTS cache
const TTS_CACHE = new Map<string, Buffer>();
const TTS_CACHE_MAX = 50;

// Arabic number words for conversion
const ARABIC_NUMBERS: Record<number, string> = {
  1: 'واحد',
  2: 'اثنين',
  3: 'ثلاثة',
  4: 'أربعة',
  5: 'خمسة',
  6: 'ستة',
  7: 'سبعة',
  8: 'ثمانية',
  9: 'تسعة',
  10: 'عشرة',
  11: 'احدعش',
  12: 'اثنعش',
  13: 'ثلاثطعش',
  14: 'اربعتعش',
  15: 'خمسطعش',
  16: 'ستطعش',
  17: 'سبعتعش',
  18: 'ثمنتعش',
  19: 'تسعتعش',
  20: 'عشرين',
  21: 'واحد وعشرين',
  22: 'اثنين وعشرين',
  23: 'ثلاثة وعشرين',
  24: 'أربعة وعشرين',
  25: 'خمسة وعشرين',
  26: 'ستة وعشرين',
  27: 'سبعة وعشرين',
  28: 'ثمانية وعشرين',
  29: 'تسعة وعشرين',
  30: 'ثلاثين',
  31: 'واحد وثلاثين'
};
function numberToArabicWords(num: number): string {
  return ARABIC_NUMBERS[num] || num.toString();
}

function yearToArabicWords(year: number): string {
  // Simple implementation for years like 2026
  const thousands = Math.floor(year / 1000);
  const remainder = year % 1000;
  
  let result = '';
  if (thousands === 2) {
    result = 'ألفين';
  } else {
    result = `${numberToArabicWords(thousands)} آلاف`;
  }
  
  if (remainder > 0) {
    result += ` و${numberToArabicWords(remainder)}`;
  }
  
  return result;
}

/**
 * Preprocesses text to convert date strings to Arabic words for better pronunciation
 */
function preprocessTextForTTS(text: string): string {
  // Convert dates from YYYY-MM-DD to Arabic words: day month year
  const dateRegex = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
  return text.replace(dateRegex, (match, yearStr, monthStr, dayStr) => {
    const day = Number(dayStr);
    const month = Number(monthStr);
    const year = Number(yearStr);
    
    const dayWords = numberToArabicWords(day);
    const monthWords = numberToArabicWords(month);
    const yearWords = yearToArabicWords(year);
    
    return `${dayWords} ${monthWords} ${yearWords}`;
  });
}

export async function textToSpeech(text: string): Promise<Buffer> {
  const cacheKey = normalizeTtsText(text);

  const preGeneratedAudio = await getPreGeneratedStaticTtsAudio(cacheKey);
  if (preGeneratedAudio) {
    return preGeneratedAudio;
  }

  if (TTS_CACHE.has(cacheKey)) {
    console.log(`[TTS CACHE HIT] ${cacheKey}`);
    return TTS_CACHE.get(cacheKey)!;
  }

  console.log(`[TTS CACHE MISS] ${cacheKey}`);

  const accessToken = await getGoogleAccessToken();

  // Preprocess text for dates
  const processedText = preprocessTextForTTS(cacheKey);

  const requestBody = {
    audioConfig: {
      audioEncoding: "MP3",
      pitch: 0,
      speakingRate: 1
    },
    input: {
      text: processedText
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

  TTS_CACHE.set(cacheKey, audio);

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

/**
 * Generates TTS audio and returns a URL to the audio file.
 * This avoids large JSON payloads with base64-encoded audio.
 * 
 * Architecture:
 * 1. Generate TTS audio buffer (same as before)
 * 2. Save buffer to disk with unique filename
 * 3. Return audioUrl: "http://SERVER/audio/{filename}"
 * 4. Frontend downloads/streams from URL instead of parsing base64
 * 5. Background cleanup worker removes old files after 3 hours
 */
export async function textToSpeechUrl(text: string, baseUrl: string): Promise<string> {
  // Generate TTS audio (existing logic)
  const audioBuffer = await textToSpeech(text);
  
  // Save to disk with unique filename
  const filename = saveAudioFile(audioBuffer);
  
  // Return the audio URL
  const audioUrl = `${baseUrl}/audio/${filename}`;
  
  console.log(`[TTS→URL] Audio saved and URL generated: ${audioUrl} (${audioBuffer.length} bytes)`);
  
  return audioUrl;
}