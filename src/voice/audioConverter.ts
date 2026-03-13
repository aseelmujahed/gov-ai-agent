import { spawn } from "child_process";

// Converts any audio format to raw 16-bit little-endian PCM at 16kHz mono.
// Output is s16le (no WAV header) — exactly what Google STT v2 LINEAR16 expects.
export function convertToPcm(buffer: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn("ffmpeg", [
      "-i", "pipe:0",
      "-ac", "1",
      "-ar", "16000",
      "-f", "s16le",   // raw PCM, no WAV header
      "pipe:1",
    ]);

    const chunks: Buffer[] = [];

    ffmpeg.stdout.on("data", (chunk) => chunks.push(chunk));
    ffmpeg.stderr.on("data", () => {}); // تجاهل لوج ffmpeg

    ffmpeg.on("close", (code) => {
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new Error("ffmpeg failed"));
      }
    });

    ffmpeg.on("error", reject);

    ffmpeg.stdin.write(buffer);
    ffmpeg.stdin.end();
  });
}
