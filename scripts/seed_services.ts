import { PrismaClient } from "@prisma/client";
import fs from "fs";

const prisma = new PrismaClient();

async function main() {
  // 1️⃣ قراءة ملف JSON
  const fileData = fs.readFileSync("scripts/data_collection.seed.json", "utf-8");
  const { services, service_documents } = JSON.parse(fileData);
  function mapService(service: any) {
    return {
      id: service.id,
      canonicalName: service.canonical_name,
      description: service.description,
      searchText: service.search_text,
      voiceText: service.voice_text,
      price: service.price,
      currency: service.currency,
      isActive: service.is_active
    };
  }

  // 2️⃣ إضافة الخدمات
  for (const service of services) {
    const exists = await prisma.service.findUnique({
      where: { id: service.id },
    });

    if (!exists) {
      await prisma.service.create({ data: mapService(service) });
      console.log(`✅ Added service: ${service.canonicalName}`);
    } else {
      console.log(`ℹ️ Service already exists: ${service.canonicalName}`);
    }
  }
  function mapDocument(doc: any) {
    return {
      id: doc.id,
      serviceId: doc.service_id,
      documentName: doc.document_name,
      documentType: doc.document_type,
      description: doc.description,
      voiceText: doc.voice_text,
      isRequired: doc.is_required,
      sortOrder: doc.sort_order
    };
  }

  // 3️⃣ إضافة المستندات المرتبطة بالخدمات
  for (const doc of service_documents) {

    const exists = await prisma.serviceDocument.findUnique({ where: { id: doc.id } });

    if (!exists) {
      await prisma.serviceDocument.create({ data: mapDocument(doc) });
    } else {
      console.log(``);
    }
  }

}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
