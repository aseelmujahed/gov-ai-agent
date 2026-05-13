import { readFile } from "fs/promises";

import {
  findStaticTtsAudioEntry,
  resolveStaticTtsAudioPath,
} from "./staticTtsCatalog.js";

const PREGENERATED_STATIC_AUDIO_CACHE = new Map<string, Buffer>();
const PREGENERATED_STATIC_AUDIO_LOADS = new Map<string, Promise<Buffer | null>>();

export async function getPreGeneratedStaticTtsAudio(text: string): Promise<Buffer | null> {
  const entry = findStaticTtsAudioEntry(text);

  if (!entry) {
    return null;
  }

  const cachedAudio = PREGENERATED_STATIC_AUDIO_CACHE.get(entry.key);

  if (cachedAudio) {
    console.log(`[TTS PREGENERATED] ${entry.key} -> memory cache`);
    return cachedAudio;
  }

  const pendingLoad = PREGENERATED_STATIC_AUDIO_LOADS.get(entry.key);
  if (pendingLoad) {
    return pendingLoad;
  }

  const loadPromise = loadStaticAudioEntry(entry.key);
  PREGENERATED_STATIC_AUDIO_LOADS.set(entry.key, loadPromise);

  try {
    return await loadPromise;
  } finally {
    PREGENERATED_STATIC_AUDIO_LOADS.delete(entry.key);
  }
}

async function loadStaticAudioEntry(entryKey: string): Promise<Buffer | null> {
  const filePath = resolveStaticTtsAudioPath(entryKey);

  try {
    const audio = await readFile(filePath);
    PREGENERATED_STATIC_AUDIO_CACHE.set(entryKey, audio);
    console.log(`[TTS PREGENERATED] ${entryKey} -> ${filePath}`);
    return audio;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      console.warn(
        `[TTS PREGENERATED] Missing asset for ${entryKey} at ${filePath}; falling back to live TTS.`,
      );
      return null;
    }

    console.error(
      `[TTS PREGENERATED] Failed to load ${entryKey} at ${filePath}; falling back to live TTS.`,
      error,
    );
    return null;
  }
}