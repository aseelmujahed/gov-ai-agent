import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { validateBody } from '../../middlewares/validate.js';
import { HttpError } from '../../middlewares/errorHandler.js';
// import { DeterministicHashEmbedding } from '../semantic/embeddingProvider.js';
// import { semanticSearchServices } from '../semantic/semanticSearch.js';

export const servicesRouter = Router();

// =========================
// GET /services
// =========================
servicesRouter.get('/', async (_req, res) => {
  const services = await prisma.service.findMany({
    where: { isActive: true },
    select: {
      id: true,
      canonicalName: true,
      description: true,
      voiceText: true,
      isActive: true,
      createdAt: true,
      updatedAt: true
    },
    orderBy: { createdAt: 'desc' }
  });

  res.json({ services });
});

// =========================
// GET /services/semantic-search?q=...
// =========================
// servicesRouter.get('/semantic-search', async (req, res, next) => {
//   try {
//     const q = String(req.query.q ?? '').trim();
//     if (!q) return next(new HttpError(400, 'Missing query param: q'));

//     const provider = new DeterministicHashEmbedding(128);
//     const results = await semanticSearchServices({ query: q, provider, topK: 5 });

//     const threshold = 0.35; // tune later
//     const best = results[0] ?? null;

//     res.json({
//       query: q,
//       threshold,
//       best,
//       results,
//       needsClarification: best ? best.score < threshold : true
//     });
//   } catch (err) {
//     next(err);
//   }
// });

// =========================
// GET /services/:id  (returns service + documents)
// =========================
servicesRouter.get('/:id', async (req, res, next) => {
  try {
    const id = req.params.id;

    const svc = await prisma.service.findUnique({
      where: { id },
      include: {
        documents: {
          // ✅ correct field name in Prisma schema
          orderBy: { sortOrder: 'asc' }
        }
      }
    });

    if (!svc || !svc.isActive) return next(new HttpError(404, 'Service not found'));
    res.json({ service: svc });
  } catch (err) {
    next(err);
  }
});

// =========================
// (Optional) GET /services/:id/documents (documents only)
// =========================
servicesRouter.get('/:id/documents', async (req, res, next) => {
  try {
    const serviceId = req.params.id;

    const svc = await prisma.service.findUnique({
      where: { id: serviceId },
      include: {
        documents: { orderBy: { sortOrder: 'asc' } }
      }
    });

    if (!svc || !svc.isActive) return next(new HttpError(404, 'Service not found'));

    res.json({
      serviceId: svc.id,
      serviceName: svc.canonicalName,
      documents: svc.documents
    });
  } catch (err) {
    next(err);
  }
});

// =========================
// Helper: endpoint to create service quickly for dev (remove in prod)
// POST /services/_dev/create
// =========================

// id is REQUIRED in Prisma model (Service.id has no @default), so we accept it.
// If not provided, we generate a safe ID (DEV convenience).
const CreateServiceSchema = z.object({
  id: z.string().min(2).optional(), // e.g. DRIVING_LICENSE_REPLACEMENT
  canonicalName: z.string().min(2),
  description: z.string().min(2),
  voiceText: z.string().min(1).optional()
});

function makeDevServiceId(input: string) {
  // Simple slug-ish generator (DEV only)
  const base = input
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^\w\u0600-\u06FF]+/g, '') // keep letters/numbers/_ and Arabic range
    .toUpperCase();

  // add suffix to avoid collisions
  const suffix = Math.random().toString(16).slice(2, 6).toUpperCase();
  return `${base || 'SERVICE'}_${suffix}`;
}

servicesRouter.post('/_dev/create', validateBody(CreateServiceSchema), async (req, res, next) => {
  try {
    const { canonicalName, description } = req.body;
    const voiceText = req.body.voiceText ?? canonicalName;

    // ✅ ensure we always have an id
    const id = (req.body.id?.trim() ? String(req.body.id).trim() : makeDevServiceId(canonicalName));

    const searchText = `${canonicalName}\n${description}`;

    // const provider = new DeterministicHashEmbedding(128);
    // const embedding = await provider.embed(searchText);

    const service = await prisma.service.create({
      data: { id, canonicalName, description, voiceText, searchText }
    });

    res.status(201).json({ service });
  } catch (err: any) {
    // Handle unique constraint nicely (id or canonicalName)
    // Prisma error code for unique constraint is usually P2002
    if (err?.code === 'P2002') {
      return next(new HttpError(409, 'Service id or canonicalName already exists'));
    }
    next(err);
  }
});
