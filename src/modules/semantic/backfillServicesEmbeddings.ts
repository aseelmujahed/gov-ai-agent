import { prisma } from "../../db/prisma.js";
import { AzureEmbeddingProvider } from "./azureEmbeddingProvider.js";

const provider = new AzureEmbeddingProvider();

async function main() {
  const services = await prisma.service.findMany({
    where: { embedding: { equals: [] } }, // ✅ بدل null
    select: {
      id: true,
      canonicalName: true,
      searchText: true,
      voiceText: true,
    },
  });

  console.log("Services missing embeddings:", services.length);

  for (const s of services) {
    const text = [s.canonicalName, s.searchText, s.voiceText]
      .filter(Boolean)
      .join(" | ");

    if (!text.trim()) {
      console.log("Skipping (empty text):", s.id);
      continue;
    }

    const embedding = await provider.embed(text);

    await prisma.service.update({
      where: { id: s.id },
      data: { embedding: embedding as any },
    });

    console.log("Embedded:", s.canonicalName, "len:", embedding.length);
  }

  console.log("✅ Embedding backfill completed");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
