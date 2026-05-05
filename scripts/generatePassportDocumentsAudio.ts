import path from "path";
import { promises as fs } from "fs";

import { PrismaClient } from "@prisma/client";

import {
  generateDocumentsAudioFiles,
  type DocumentsAudioInput,
} from "../src/voice/preGeneratedAudio.js";

const prisma = new PrismaClient();

const PASSPORT_SERVICE_KEYS = [
  "ISSUE_DIPLOMATIC_PASSPORT",
  "ISSUE_PASSPORT_FIRST_TIME_OVER_18",
  "ISSUE_PASSPORT_FIRST_TIME_UNDER_18",
  "PASSPORT_REPLACE_DAMAGED",
  "PASSPORT_REPLACE_EXPIRED",
  "PASSPORT_REPLACE_LOST",
  "RENEW_PASSPORT",
  "RENEW_PASSPORT_UNDER_18",
  "RENEW_PASSPORT_VALID_MORE_THAN_6_MONTHS",
] as const;

type CliOptions = {
  inputPath?: string;
  outputDir: string;
};

function parseArgs(argv: string[]): CliOptions {
  let inputPath: string | undefined;
  let outputDir = path.resolve(process.cwd(), "audio", "passport");

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === "--input") {
      if (!next) {
        throw new Error("Missing value for --input");
      }
      inputPath = path.resolve(process.cwd(), next);
      index += 1;
      continue;
    }

    if (arg === "--output") {
      if (!next) {
        throw new Error("Missing value for --output");
      }
      outputDir = path.resolve(process.cwd(), next);
      index += 1;
      continue;
    }
  }

  return { inputPath, outputDir };
}

function buildDocumentsText(documents: Array<{ voiceText: string; isRequired: boolean }>): string {
  const requiredDocuments = documents.filter((document) => document.isRequired);
  const source = requiredDocuments.length > 0 ? requiredDocuments : documents;

  if (source.length === 0) {
    throw new Error("No documents found for service");
  }

  return source.map((document) => document.voiceText.trim()).filter(Boolean).join(" ");
}

async function readServicesFromJson(inputPath: string): Promise<DocumentsAudioInput[]> {
  const raw = await fs.readFile(inputPath, "utf8");
  const parsed = JSON.parse(raw) as unknown;

  if (!Array.isArray(parsed)) {
    throw new Error("Input JSON must be an array of { key, text }");
  }

  return parsed.map((item, index) => {
    if (!item || typeof item !== "object") {
      throw new Error(`Invalid item at index ${index}`);
    }

    const key = "key" in item ? item.key : undefined;
    const text = "text" in item ? item.text : undefined;

    if (typeof key !== "string" || !key.trim()) {
      throw new Error(`Invalid key at index ${index}`);
    }

    if (typeof text !== "string" || !text.trim()) {
      throw new Error(`Invalid text at index ${index}`);
    }

    return {
      key: key.trim(),
      text: text.trim(),
    };
  });
}

async function loadPassportServicesFromDb(): Promise<DocumentsAudioInput[]> {
  const services = await prisma.service.findMany({
    where: {
      id: {
        in: [...PASSPORT_SERVICE_KEYS],
      },
      isActive: true,
    },
    select: {
      id: true,
      documents: {
        where: {
          isRequired: true,
        },
        orderBy: {
          sortOrder: "asc",
        },
        select: {
          voiceText: true,
          isRequired: true,
        },
      },
    },
  });

  const servicesById = new Map(services.map((service) => [service.id, service]));
  const missingKeys = PASSPORT_SERVICE_KEYS.filter((key) => !servicesById.has(key));

  if (missingKeys.length > 0) {
    throw new Error(`Missing passport services in database: ${missingKeys.join(", ")}`);
  }

  return PASSPORT_SERVICE_KEYS.map((key) => {
    const service = servicesById.get(key);

    if (!service) {
      throw new Error(`Missing passport service: ${key}`);
    }

    return {
      key,
      text: buildDocumentsText(service.documents),
    };
  });
}

function printSummary(summary: {
  processed: number;
  generated: string[];
  skipped: string[];
  failed: Array<{ key: string; reason: string }>;
}): void {
  console.log("\n=== Summary ===");
  console.log(`Total services processed: ${summary.processed}`);
  console.log(`Generated الملفات: ${summary.generated.length}`);
  console.log(`Skipped الملفات: ${summary.skipped.length}`);
  console.log(`Failed: ${summary.failed.length}`);

  if (summary.generated.length > 0) {
    console.log("Generated paths:");
    for (const filePath of summary.generated) {
      console.log(filePath);
    }
  }

  if (summary.skipped.length > 0) {
    console.log("Skipped paths:");
    for (const filePath of summary.skipped) {
      console.log(filePath);
    }
  }

  if (summary.failed.length > 0) {
    console.log("Failures:");
    for (const failure of summary.failed) {
      console.log(`${failure.key}: ${failure.reason}`);
    }
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const services = options.inputPath
    ? await readServicesFromJson(options.inputPath)
    : await loadPassportServicesFromDb();

  const summary = await generateDocumentsAudioFiles(services, {
    outputDir: options.outputDir,
    fileNameSuffix: "_DOCUMENTS",
  });

  printSummary(summary);

  if (summary.failed.length > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`[FATAL] ${reason}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });