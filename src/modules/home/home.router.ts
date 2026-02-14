import { Router } from 'express';
import { prisma } from '../../db/prisma.js';

export const homeRouter = Router();

/**
 * GET /home
 * Returns featured/popular services for home screen
 */
homeRouter.get('/', async (_req, res, next) => {
  try {
    // Get top services by appointment count
    const popularServices = await prisma.service.findMany({
      where: { isActive: true },
      include: {
        _count: {
          select: { appointments: true }
        }
      },
      orderBy: {
        appointments: {
          _count: 'desc'
        }
      },
      take: 6
    });

    const featuredServiceIds = popularServices.map(s => s.id);

    res.json({
      featuredServiceIds
    });
  } catch (err) {
    next(err);
  }
});
