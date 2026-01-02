import { prisma } from '../../db/prisma.js';
import { cosineSimilarity } from './cosine.js';
export async function semanticSearchServices(opts) {
    const { query, provider, topK = 5 } = opts;
    const qvec = await provider.embed(query);
    const services = await prisma.service.findMany({
        where: { isActive: true },
        select: { id: true, canonicalName: true, embedding: true }
    });
    const scored = services
        .filter((s) => Array.isArray(s.embedding) && s.embedding.length === qvec.length)
        .map((s) => ({
        serviceId: s.id,
        canonicalName: s.canonicalName,
        score: cosineSimilarity(qvec, s.embedding)
    }))
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
    return scored;
}
