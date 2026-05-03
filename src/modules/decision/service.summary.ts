import { prisma } from "../../db/prisma.js";

export type ServiceSummary = {
  id: string;
  canonicalName: string;
  voiceText: string;
};

export async function fetchServiceSummary(
  serviceId: string
): Promise<ServiceSummary | null> {
  return prisma.service.findUnique({
    where: { id: serviceId },
    select: {
      id: true,
      canonicalName: true,
      voiceText: true,
    },
  });
}