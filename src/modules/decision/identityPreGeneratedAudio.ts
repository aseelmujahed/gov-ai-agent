import fs from "fs";
import path from "path";

const IDENTITY_SERVICE_IDS = new Set([
  "ISSUE_ID_FIRST_TIME",
  "ISSUE_ID_DAMAGED",
  "ISSUE_ID_LOST",
  "ISSUE_ID_PRISONER",
  "ISSUE_ID_REUNIFICATION",
  "ID_APPENDIX",
]);

export function resolveIdentityDocumentsAudioUrl(serviceId: string | undefined): string | null {
  if (!serviceId || !IDENTITY_SERVICE_IDS.has(serviceId)) {
    return null;
  }

  const fileName = `${serviceId}_DOCUMENTS.mp3`;
  const filePath = path.resolve(process.cwd(), "audio", "identity", fileName);

  if (fs.existsSync(filePath)) {
    console.log(`PREGENERATED AUDIO HIT: ${serviceId}`);
    return `/audio/identity/${fileName}`;
  }

  console.log(`PREGENERATED AUDIO MISS → fallback to TTS: ${serviceId}`);
  return null;
}

/**
 * Returns the pre-generated documents audio as a Buffer for an identity service.
 *
 * ONLY valid for "required documents" (DOCUMENTS) inquiry responses.
 * Returns null if:
 *  - serviceId is not an identity service
 *  - The audio file does not exist on disk → caller must fall back to TTS
 *
 * Silent failure is NOT allowed: missing files are logged as warnings.
 */
export function getIdentityDocumentsAudio(serviceId: string): Buffer | null {
  if (!IDENTITY_SERVICE_IDS.has(serviceId)) {
    return null;
  }

  const fileName = `${serviceId}_DOCUMENTS.mp3`;
  const filePath = path.resolve(process.cwd(), "audio", "identity", fileName);

  if (!fs.existsSync(filePath)) {
    console.warn(`[IDENTITY AUDIO] ⚠️ File missing — fallback to TTS: ${filePath}`);
    return null;
  }

  try {
    const buffer = fs.readFileSync(filePath);
    console.log(`[IDENTITY AUDIO] ✅ Pre-generated audio loaded (${buffer.length} bytes): ${serviceId}`);
    return buffer;
  } catch (err) {
    console.error(`[IDENTITY AUDIO] ❌ Failed to read file — fallback to TTS: ${filePath}`, err);
    return null;
  }
}

/**
 * Returns the pre-generated combined documents+price audio as a Buffer for an identity service.
 *
 * ONLY valid for "BOTH" (documents + price) inquiry responses.
 * File naming convention: <SERVICE_ID>_DOCS_PRICE.mp3
 * Returns null if:
 *  - serviceId is not an identity service
 *  - The audio file does not exist on disk → caller must fall back to TTS
 *
 * NEVER reuses the documents-only (_DOCUMENTS.mp3) audio for this response.
 */
export function getIdentityDocsPriceAudio(serviceId: string): Buffer | null {
  if (!IDENTITY_SERVICE_IDS.has(serviceId)) {
    return null;
  }

  const fileName = `${serviceId}_DOCS_PRICE.mp3`;
  const filePath = path.resolve(process.cwd(), "audio", "identity", fileName);

  if (!fs.existsSync(filePath)) {
    console.warn(`[IDENTITY AUDIO] ⚠️ DOCS_PRICE file missing — fallback to TTS: ${filePath}`);
    return null;
  }

  try {
    const buffer = fs.readFileSync(filePath);
    console.log(`[IDENTITY AUDIO] ✅ DOCS_PRICE audio loaded (${buffer.length} bytes): ${serviceId}`);
    return buffer;
  } catch (err) {
    console.error(`[IDENTITY AUDIO] ❌ Failed to read DOCS_PRICE file — fallback to TTS: ${filePath}`, err);
    return null;
  }
}

/**
 * Returns true if the given serviceId belongs to the identity service group.
 */
export function isIdentityService(serviceId: string | undefined): boolean {
  return !!serviceId && IDENTITY_SERVICE_IDS.has(serviceId);
}