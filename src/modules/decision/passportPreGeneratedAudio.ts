import fs from "fs";
import path from "path";

const PASSPORT_SERVICE_IDS = new Set([
  "ISSUE_DIPLOMATIC_PASSPORT",
  "ISSUE_PASSPORT_FIRST_TIME_OVER_18",
  "ISSUE_PASSPORT_FIRST_TIME_UNDER_18",
  "PASSPORT_REPLACE_DAMAGED",
  "PASSPORT_REPLACE_EXPIRED",
  "PASSPORT_REPLACE_LOST",
  "RENEW_PASSPORT",
  "RENEW_PASSPORT_UNDER_18",
  "RENEW_PASSPORT_VALID_MORE_THAN_6_MONTHS",
]);

export function resolvePassportDocumentsAudioUrl(serviceId: string | undefined): string | null {
  if (!serviceId || !PASSPORT_SERVICE_IDS.has(serviceId)) {
    return null;
  }

  const fileName = `${serviceId}_DOCUMENTS.mp3`;
  const filePath = path.resolve(process.cwd(), "audio", "passport", fileName);

  if (fs.existsSync(filePath)) {
    console.log(`PREGENERATED AUDIO HIT: ${serviceId}`);
    return `/audio/passport/${fileName}`;
  }

  console.log(`PREGENERATED AUDIO MISS → fallback to TTS: ${serviceId}`);
  return null;
}

/**
 * Returns the pre-generated documents audio as a Buffer for a passport service.
 *
 * ONLY valid for "required documents" (DOCUMENTS) inquiry responses.
 * Returns null if:
 *  - serviceId is not a passport service
 *  - The audio file does not exist on disk → caller must fall back to TTS
 *
 * Silent failure is NOT allowed: missing files are logged as warnings.
 */
export function getPassportDocumentsAudio(serviceId: string): Buffer | null {
  if (!PASSPORT_SERVICE_IDS.has(serviceId)) {
    return null;
  }

  const fileName = `${serviceId}_DOCUMENTS.mp3`;
  const filePath = path.resolve(process.cwd(), "audio", "passport", fileName);

  if (!fs.existsSync(filePath)) {
    console.warn(`[PASSPORT AUDIO] ⚠️ File missing — fallback to TTS: ${filePath}`);
    return null;
  }

  try {
    const buffer = fs.readFileSync(filePath);
    console.log(`[PASSPORT AUDIO] ✅ Pre-generated audio loaded (${buffer.length} bytes): ${serviceId}`);
    return buffer;
  } catch (err) {
    console.error(`[PASSPORT AUDIO] ❌ Failed to read file — fallback to TTS: ${filePath}`, err);
    return null;
  }
}

/**
 * Returns the pre-generated combined documents+price audio as a Buffer for a passport service.
 *
 * ONLY valid for "BOTH" (documents + price) inquiry responses.
 * File naming convention: <SERVICE_ID>_DOCS_PRICE.mp3
 * Returns null if:
 *  - serviceId is not a passport service
 *  - The audio file does not exist on disk → caller must fall back to TTS
 *
 * NEVER reuses the documents-only (_DOCUMENTS.mp3) audio for this response.
 */
export function getPassportDocsPriceAudio(serviceId: string): Buffer | null {
  if (!PASSPORT_SERVICE_IDS.has(serviceId)) {
    return null;
  }

  const fileName = `${serviceId}_DOCS_PRICE.mp3`;
  const filePath = path.resolve(process.cwd(), "audio", "passport", fileName);

  if (!fs.existsSync(filePath)) {
    console.warn(`[PASSPORT AUDIO] ⚠️ DOCS_PRICE file missing — fallback to TTS: ${filePath}`);
    return null;
  }

  try {
    const buffer = fs.readFileSync(filePath);
    console.log(`[PASSPORT AUDIO] ✅ DOCS_PRICE audio loaded (${buffer.length} bytes): ${serviceId}`);
    return buffer;
  } catch (err) {
    console.error(`[PASSPORT AUDIO] ❌ Failed to read DOCS_PRICE file — fallback to TTS: ${filePath}`, err);
    return null;
  }
}

/**
 * Returns true if the given serviceId belongs to the passport service group.
 */
export function isPassportService(serviceId: string | undefined): boolean {
  return !!serviceId && PASSPORT_SERVICE_IDS.has(serviceId);
}
