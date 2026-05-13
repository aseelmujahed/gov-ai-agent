import fs from "fs";
import path from "path";

export const INTENT_AUDIO_MESSAGES = {
  GREET: "أهلا ، كيف يمكنني مساعدتك؟",
  THANKS: "العفو، وإذا احتجت أي مساعدة أنا موجود بأي وقت",
  BACK_TO_SERVICE: "تمام، إذا احتجت أي مساعدة تانية، خبرني.",
} as const;

export type SupportedIntentAudio = keyof typeof INTENT_AUDIO_MESSAGES;

function resolveIntentAudioPath(intent: SupportedIntentAudio): string {
  return path.resolve(process.cwd(), "audio", "intents", `${intent}.mp3`);
}

export function getIntentPreGeneratedAudio(intent: SupportedIntentAudio): Buffer {
  const filePath = resolveIntentAudioPath(intent);

  if (!fs.existsSync(filePath)) {
    throw new Error(`[INTENT AUDIO] Missing pre-generated audio file for ${intent}: ${filePath}`);
  }

  const buffer = fs.readFileSync(filePath);
  console.log(`[INTENT AUDIO] ✅ Pre-generated audio loaded (${buffer.length} bytes): ${intent}`);
  return buffer;
}