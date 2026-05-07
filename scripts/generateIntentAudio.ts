import path from "path";

import {
  generateStaticAudioFiles,
  type StaticAudioInput,
} from "../src/voice/preGeneratedAudio.js";
import { INTENT_AUDIO_MESSAGES } from "../src/modules/decision/intentPreGeneratedAudio.js";

type CliOptions = {
  outputDir: string;
};

function parseArgs(argv: string[]): CliOptions {
  let outputDir = path.resolve(process.cwd(), "audio", "intents");

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === "--output") {
      if (!next) {
        throw new Error("Missing value for --output");
      }
      outputDir = path.resolve(process.cwd(), next);
      index += 1;
    }
  }

  return { outputDir };
}

function buildInputs(): StaticAudioInput[] {
  return Object.entries(INTENT_AUDIO_MESSAGES).map(([key, text]) => ({
    key,
    text,
  }));
}

function printSummary(summary: {
  processed: number;
  generated: string[];
  skipped: string[];
  failed: Array<{ key: string; reason: string }>;
}): void {
  console.log("\n=== Summary ===");
  console.log(`Total intents processed: ${summary.processed}`);
  console.log(`Generated files: ${summary.generated.length}`);
  console.log(`Skipped files: ${summary.skipped.length}`);
  console.log(`Failed: ${summary.failed.length}`);

  for (const filePath of summary.generated) {
    console.log(filePath);
  }

  for (const filePath of summary.skipped) {
    console.log(filePath);
  }

  for (const failure of summary.failed) {
    console.log(`${failure.key}: ${failure.reason}`);
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const summary = await generateStaticAudioFiles(buildInputs(), {
    outputDir: options.outputDir,
  });

  printSummary(summary);

  if (summary.failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  const reason = error instanceof Error ? error.message : String(error);
  console.error(`[FATAL] ${reason}`);
  process.exitCode = 1;
});