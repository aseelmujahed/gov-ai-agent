/**
 * Audio File Manager
 * Handles persistent storage of generated TTS audio files with concurrent-safe naming
 * and automatic cleanup of stale files.
 */

import * as fs from 'fs';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';

const AUDIO_CACHE_DIR = path.join(process.cwd(), 'audio_cache');
const AUDIO_RETENTION_MS = 3 * 60 * 60 * 1000; // 3 hours
const CLEANUP_INTERVAL_MS = 30 * 60 * 1000; // Run cleanup every 30 minutes

// Ensure audio cache directory exists
function ensureAudioDir() {
  if (!fs.existsSync(AUDIO_CACHE_DIR)) {
    fs.mkdirSync(AUDIO_CACHE_DIR, { recursive: true });
    console.log(`[AUDIO] Cache directory created: ${AUDIO_CACHE_DIR}`);
  }
}

ensureAudioDir();

/**
 * Generates a unique, concurrent-safe filename for audio files.
 * Format: audio_<timestamp>_<uuid>.mp3
 * This ensures no collisions even with rapid parallel requests.
 */
export function generateAudioFilename(): string {
  const timestamp = Date.now();
  const uuid = uuidv4().replace(/-/g, '').slice(0, 12);
  return `audio_${timestamp}_${uuid}.mp3`;
}

/**
 * Saves an audio buffer to disk and returns the relative file path.
 * Path is suitable for serving via HTTP at /audio/{filename}
 */
export function saveAudioFile(audioBuffer: Buffer): string {
  ensureAudioDir();
  
  const filename = generateAudioFilename();
  const filePath = path.join(AUDIO_CACHE_DIR, filename);
  
  fs.writeFileSync(filePath, audioBuffer);
  console.log(`[AUDIO] Saved: ${filename} (${audioBuffer.length} bytes)`);
  
  return filename;
}

/**
 * Deletes an audio file by filename.
 * Safe to call even if file doesn't exist (idempotent).
 */
export function deleteAudioFile(filename: string): void {
  const filePath = path.join(AUDIO_CACHE_DIR, filename);
  
  // Prevent directory traversal attacks
  if (!path.resolve(filePath).startsWith(path.resolve(AUDIO_CACHE_DIR))) {
    console.warn(`[AUDIO] Attempted directory traversal: ${filename}`);
    return;
  }
  
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
    console.log(`[AUDIO] Deleted: ${filename}`);
  }
}

/**
 * Returns the full filesystem path for a given filename.
 * Useful for reading, checking existence, or passing to ffmpeg.
 */
export function getAudioFilePath(filename: string): string {
  return path.join(AUDIO_CACHE_DIR, filename);
}

/**
 * Checks if an audio file exists.
 */
export function audioFileExists(filename: string): boolean {
  return fs.existsSync(getAudioFilePath(filename));
}

/**
 * Cleans up audio files older than AUDIO_RETENTION_MS.
 * Called periodically by a background worker.
 * Returns count of deleted files.
 */
export function cleanupStaleAudioFiles(): number {
  ensureAudioDir();
  
  const now = Date.now();
  let deletedCount = 0;
  
  try {
    const files = fs.readdirSync(AUDIO_CACHE_DIR);
    
    for (const file of files) {
      if (!file.startsWith('audio_') || !file.endsWith('.mp3')) {
        continue; // Skip unrelated files
      }
      
      const filePath = path.join(AUDIO_CACHE_DIR, file);
      const stats = fs.statSync(filePath);
      const ageMs = now - stats.mtimeMs;
      
      if (ageMs > AUDIO_RETENTION_MS) {
        fs.unlinkSync(filePath);
        deletedCount++;
        console.log(`[AUDIO CLEANUP] Deleted stale file (age: ${Math.round(ageMs / 1000)}s): ${file}`);
      }
    }
    
    if (deletedCount > 0) {
      console.log(`[AUDIO CLEANUP] Removed ${deletedCount} stale audio files`);
    }
  } catch (err) {
    console.error(`[AUDIO CLEANUP] Error during cleanup:`, err);
  }
  
  return deletedCount;
}

/**
 * Starts a background worker that periodically cleans up stale audio files.
 * Call once on server startup.
 */
export function startAudioCleanupWorker(): void {
  console.log(`[AUDIO] Starting cleanup worker (interval: ${CLEANUP_INTERVAL_MS}ms)`);
  
  setInterval(() => {
    cleanupStaleAudioFiles();
  }, CLEANUP_INTERVAL_MS);
  
  // Run cleanup immediately on startup
  cleanupStaleAudioFiles();
}

/**
 * For testing/monitoring: returns stats about the audio cache.
 */
export function getAudioCacheStats(): { totalFiles: number; totalSizeBytes: number; audioDir: string } {
  ensureAudioDir();
  
  let totalSizeBytes = 0;
  let totalFiles = 0;
  
  try {
    const files = fs.readdirSync(AUDIO_CACHE_DIR);
    
    for (const file of files) {
      if (file.startsWith('audio_') && file.endsWith('.mp3')) {
        const filePath = path.join(AUDIO_CACHE_DIR, file);
        const stats = fs.statSync(filePath);
        totalSizeBytes += stats.size;
        totalFiles++;
      }
    }
  } catch (err) {
    console.error(`[AUDIO STATS] Error reading cache:`, err);
  }
  
  return {
    totalFiles,
    totalSizeBytes,
    audioDir: AUDIO_CACHE_DIR,
  };
}
