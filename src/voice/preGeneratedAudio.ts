import { promises as fs } from "fs";
import path from "path";

import { getGoogleAccessToken, invalidateGoogleAccessToken } from "./googleAuth.js";

const GOOGLE_TTS_URL = "https://texttospeech.googleapis.com/v1beta1/text:synthesize";
const PROJECT_ID = "project-5ff98d90-7eb2-4e1d-bdf";

export type DocumentsAudioInput = {
  key: string;
  text: string;
};

export type StaticAudioInput = {
  key: string;
  text: string;
};

export type DocumentsAudioSummary = {
  processed: number;
  generated: string[];
  skipped: string[];
  failed: Array<{ key: string; reason: string }>;
};

type GenerateDocumentsAudioOptions = {
  outputDir: string;
  fileNameSuffix?: string;
  logger?: Pick<Console, "log" | "error">;
};

type GenerateStaticAudioOptions = {
  outputDir: string;
  fileNameSuffix?: string;
  logger?: Pick<Console, "log" | "error">;
};

const ARABIC_NUMBERS: Record<number, string> = {
  1: "واحد",
  2: "اثنين",
  3: "ثلاثة",
  4: "أربعة",
  5: "خمسة",
  6: "ستة",
  7: "سبعة",
  8: "ثمانية",
  9: "تسعة",
  10: "عشرة",
  11: "احدعش",
  12: "اثنعش",
  13: "ثلاثطعش",
  14: "اربعتعش",
  15: "خمسطعش",
  16: "ستطعش",
  17: "سبعتعش",
  18: "ثمنتعش",
  19: "تسعتعش",
  20: "عشرين",
  21: "واحد وعشرين",
  22: "اثنين وعشرين",
  23: "ثلاثة وعشرين",
  24: "أربعة وعشرين",
  25: "خمسة وعشرين",
  26: "ستة وعشرين",
  27: "سبعة وعشرين",
  28: "ثمانية وعشرين",
  29: "تسعة وعشرين",
  30: "ثلاثين",
  31: "واحد وثلاثين",
};

function numberToArabicWords(num: number): string {
  return ARABIC_NUMBERS[num] ?? num.toString();
}

function yearToArabicWords(year: number): string {
  const thousands = Math.floor(year / 1000);
  const remainder = year % 1000;

  let result = thousands === 2 ? "ألفين" : `${numberToArabicWords(thousands)} آلاف`;

  if (remainder > 0) {
    result += ` و${numberToArabicWords(remainder)}`;
  }

  return result;
}

function preprocessTextForTTS(text: string): string {
  const dateRegex = /\b(\d{4})-(\d{2})-(\d{2})\b/g;

  return text.replace(dateRegex, (_match, yearStr, monthStr, dayStr) => {
    const day = Number(dayStr);
    const month = Number(monthStr);
    const year = Number(yearStr);

    return `${numberToArabicWords(day)} ${numberToArabicWords(month)} ${yearToArabicWords(year)}`;
  });
}

async function synthesizeMp3(text: string): Promise<Buffer> {
  const accessToken = await getGoogleAccessToken();
  const processedText = preprocessTextForTTS(text);

  const response = await fetch(GOOGLE_TTS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      "x-goog-user-project": PROJECT_ID,
    },
    body: JSON.stringify({
      audioConfig: {
        audioEncoding: "MP3",
        pitch: 0,
        speakingRate: 1,
      },
      input: {
        text: processedText,
      },
      voice: {
        languageCode: "ar-001",
        modelName: "gemini-2.5-flash-tts",
        name: "Enceladus",
      },
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();

    if (response.status === 401 || response.status === 403) {
      invalidateGoogleAccessToken();
    }

    throw new Error(`Google TTS failed (${response.status}): ${errorBody}`);
  }

  const payload = (await response.json()) as { audioContent?: string };

  if (!payload.audioContent) {
    throw new Error("Google TTS returned no audioContent");
  }

  return Buffer.from(payload.audioContent, "base64");
}

function buildOutputPath(outputDir: string, key: string, fileNameSuffix: string): string {
  return path.join(outputDir, `${key}${fileNameSuffix}.mp3`);
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function generateDocumentsAudioFiles(
  services: DocumentsAudioInput[],
  options: GenerateDocumentsAudioOptions,
): Promise<DocumentsAudioSummary> {
  const logger = options.logger ?? console;
  const fileNameSuffix = options.fileNameSuffix ?? "_DOCUMENTS";

  await fs.mkdir(options.outputDir, { recursive: true });

  const summary: DocumentsAudioSummary = {
    processed: 0,
    generated: [],
    skipped: [],
    failed: [],
  };

  for (const service of services) {
    summary.processed += 1;

    const outputPath = buildOutputPath(options.outputDir, service.key, fileNameSuffix);

    logger.log(`[START] ${service.key}`);

    try {
      if (await fileExists(outputPath)) {
        logger.log(`[SKIPPED] ${service.key} -> ${outputPath}`);
        summary.skipped.push(outputPath);
        continue;
      }

const FINAL_PROMPT = "بدك أحجزلك موعد لهاي الخدمه؟";

const finalText = `${service.text.trim()} ${FINAL_PROMPT}`;

const audio = await synthesizeMp3(finalText);      await fs.writeFile(outputPath, audio, { flag: "wx" });

      logger.log(`[SUCCESS] ${service.key} -> ${outputPath}`);
      summary.generated.push(outputPath);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logger.error(`[ERROR] ${service.key} -> ${reason}`);
      summary.failed.push({ key: service.key, reason });
    }
  }

  return summary;
}

export async function generateStaticAudioFiles(
  entries: StaticAudioInput[],
  options: GenerateStaticAudioOptions,
): Promise<DocumentsAudioSummary> {
  const logger = options.logger ?? console;
  const fileNameSuffix = options.fileNameSuffix ?? "";

  await fs.mkdir(options.outputDir, { recursive: true });

  const summary: DocumentsAudioSummary = {
    processed: 0,
    generated: [],
    skipped: [],
    failed: [],
  };

  for (const entry of entries) {
    summary.processed += 1;

    const outputPath = buildOutputPath(options.outputDir, entry.key, fileNameSuffix);

    logger.log(`[START] ${entry.key}`);

    try {
      if (await fileExists(outputPath)) {
        logger.log(`[SKIPPED] ${entry.key} -> ${outputPath}`);
        summary.skipped.push(outputPath);
        continue;
      }

      const audio = await synthesizeMp3(entry.text.trim());
      await fs.writeFile(outputPath, audio, { flag: "wx" });

      logger.log(`[SUCCESS] ${entry.key} -> ${outputPath}`);
      summary.generated.push(outputPath);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logger.error(`[ERROR] ${entry.key} -> ${reason}`);
      summary.failed.push({ key: entry.key, reason });
    }
  }

  return summary;
}