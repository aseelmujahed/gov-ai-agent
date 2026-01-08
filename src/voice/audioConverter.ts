import { spawn } from "child_process";

export function convertToPcm(buffer: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn("ffmpeg", [
      "-i", "pipe:0",
      "-ac", "1",
      "-ar", "16000",
      "-f", "wav",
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
