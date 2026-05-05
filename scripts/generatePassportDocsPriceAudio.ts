/**
 * generatePassportDocsPriceAudio.ts
 *
 * Generates pre-generated audio files for all passport services that contain:
 *   1. Required documents (voiceText)
 *   2. Service price in natural Arabic
 *   3. Booking prompt ("بدك أحجزلك موعد لهاي الخدمه؟") — appended automatically by generateDocumentsAudioFiles
 *
 * Output: audio/passport/<SERVICE_ID>_DOCS_PRICE.mp3
 *
 * Usage:
 *   npm run audio:passport-docs-price
 *   npm run audio:passport-docs-price -- --output ./custom/path
 */

import path from "path";

import { PrismaClient } from "@prisma/client";

import {
  generateDocumentsAudioFiles,
  type DocumentsAudioInput,
} from "../src/voice/preGeneratedAudio.js";

const prisma = new PrismaClient();

// ─── Service keys ────────────────────────────────────────────────────────────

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

// ─── CLI options ─────────────────────────────────────────────────────────────

type CliOptions = {
  outputDir: string;
};

function parseArgs(argv: string[]): CliOptions {
  let outputDir = path.resolve(process.cwd(), "audio", "passport");

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];

    if (arg === "--output") {
      if (!next) throw new Error("Missing value for --output");
      outputDir = path.resolve(process.cwd(), next);
      i += 1;
    }
  }

  return { outputDir };
}

// ─── Price formatter ─────────────────────────────────────────────────────────

/**
 * Formats a price for natural Arabic TTS pronunciation.
 *   - null / 0  → "مجانية"
 *   - 100       → "مية شيكل"    (TTS reads "100" as "مية")
 *   - 100.5     → "مية ونص شيكل"
 *
 * NOTE: Google Gemini TTS reads Arabic numerals correctly.
 * We still convert .5 fractions so TTS doesn't say "نقطة خمسة".
 */
function formatPriceArabic(price: number | null | undefined): string {
  if (price == null || price === 0) return "مجانية";

  const whole = Math.floor(price);
  const fraction = price - whole;

  // Half-shekel case: "N ونص شيكل"
  if (Math.abs(fraction - 0.5) < 0.001) {
    return `${whole} ونص شيكل`;
  }

  // Whole amount: let TTS handle pronunciation of the numeral
  return `${price} شيكل`;
}

// ─── Document text builder ────────────────────────────────────────────────────

function buildDocumentsText(
  documents: Array<{ voiceText: string; isRequired: boolean }>,
): string {
  const required = documents.filter((d) => d.isRequired);
  const source = required.length > 0 ? required : documents;

  if (source.length === 0) {
    throw new Error("No documents found for service");
  }

  return source
    .map((d) => d.voiceText.trim())
    .filter(Boolean)
    .join(" ");
}

// ─── Full text builder (docs + price) ────────────────────────────────────────

/**
 * Builds the combined docs+price text for TTS synthesis.
 *
 * The booking prompt ("بدك أحجزلك موعد لهاي الخدمه؟") is NOT included here —
 * it is appended automatically by generateDocumentsAudioFiles.
 *
 * Final synthesized text will be:
 *   "{docsText} رسوم الخدمة هي {priceText}. بدك أحجزلك موعد لهاي الخدمه؟"
 */
function buildDocsPriceText(
  documents: Array<{ voiceText: string; isRequired: boolean }>,
  price: number | null | undefined,
): string {
  const docsText = buildDocumentsText(documents);
  const priceText = formatPriceArabic(price);

  if (priceText === "مجانية") {
    return `${docsText} رسوم الخدمة مجانية.`;
  }

  return `سعر الخدمة ${priceText}.\nوالمستندات المطلوبة هي: ${docsText}`;
}

// ─── DB loader ───────────────────────────────────────────────────────────────

async function loadPassportServicesFromDb(): Promise<DocumentsAudioInput[]> {
  const services = await prisma.service.findMany({
    where: {
      id: { in: [...PASSPORT_SERVICE_KEYS] },
      isActive: true,
    },
    select: {
      id: true,
      price: true,
      documents: {
        where: { isRequired: true },
        orderBy: { sortOrder: "asc" },
        select: {
          voiceText: true,
          isRequired: true,
        },
      },
    },
  });

  const servicesById = new Map(services.map((s) => [s.id, s]));

  const missingKeys = PASSPORT_SERVICE_KEYS.filter((k) => !servicesById.has(k));
  if (missingKeys.length > 0) {
    throw new Error(`Missing passport services in database: ${missingKeys.join(", ")}`);
  }

  return PASSPORT_SERVICE_KEYS.map((key) => {
    const service = servicesById.get(key);
    if (!service) throw new Error(`Missing passport service: ${key}`);

    const priceValue =
      service.price != null ? Number(service.price) : null;

    return {
      key,
      text: buildDocsPriceText(service.documents, priceValue),
    };
  });
}

// ─── Summary printer ─────────────────────────────────────────────────────────

function printSummary(summary: {
  processed: number;
  generated: string[];
  skipped: string[];
  failed: Array<{ key: string; reason: string }>;
}): void {
  console.log("\n=== Docs+Price Audio Summary ===");
  console.log(`Total services processed : ${summary.processed}`);
  console.log(`Generated                : ${summary.generated.length}`);
  console.log(`Skipped (already exists) : ${summary.skipped.length}`);
  console.log(`Failed                   : ${summary.failed.length}`);

  if (summary.generated.length > 0) {
    console.log("\nGenerated paths:");
    for (const p of summary.generated) console.log("  ✅", p);
  }

  if (summary.skipped.length > 0) {
    console.log("\nSkipped paths:");
    for (const p of summary.skipped) console.log("  ⏭️ ", p);
  }

  if (summary.failed.length > 0) {
    console.log("\nFailures:");
    for (const f of summary.failed) console.log(`  ❌ ${f.key}: ${f.reason}`);
  }
}

// ─── Entry point ─────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  console.log("🎙️  Generating Passport DOCS+PRICE audio files...");
  console.log(`📂 Output directory: ${options.outputDir}`);

  const services = await loadPassportServicesFromDb();

  console.log(`\n📋 Services to process: ${services.length}`);
  for (const s of services) {
    console.log(`  • ${s.key}`);
    console.log(`    "${s.text.slice(0, 80)}..."`);
  }

  const summary = await generateDocumentsAudioFiles(services, {
    outputDir: options.outputDir,
    fileNameSuffix: "_DOCS_PRICE",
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
