import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import { prisma } from '../../db/prisma.js';
import { requireUser } from '../../middlewares/auth.js';
import { validateBody } from '../../middlewares/validate.js';
import { HttpError } from '../../middlewares/errorHandler.js';

export const appointmentsRouter = Router();

const CreateAppointmentSchema = z.object({
  // عندك Service.id عبارة عن String منطقي مثل DRIVING_LICENSE_REPLACEMENT
  // مش UUID، لذلك لازم يكون string عادي
  serviceId: z.string().min(1),
  // ISO date/time string
  date: z.string().datetime()
});

appointmentsRouter.post(
  '/',
  requireUser,
  validateBody(CreateAppointmentSchema),
  async (req, res, next) => {
    try {
      const userId = (req as any).user.userId as string;
      const { serviceId, date } = req.body;

      const svc = await prisma.service.findUnique({ where: { id: serviceId } });
      if (!svc || !svc.isActive) return next(new HttpError(404, 'Service not found'));

      const dt = new Date(date);

      const appt = await prisma.appointment.create({
        data: {
          id: crypto.randomUUID(), // لأن Appointment.id @id بدون default بالـ schema
          userId,
          serviceId,
          appointmentDate: dt,
          appointmentTime: dt
        }
      });

      res.status(201).json({ appointment: appt });
    } catch (err) {
      next(err);
    }
  }
);

appointmentsRouter.get('/me', requireUser, async (req, res, next) => {
  try {
    const userId = (req as any).user.userId as string;

    const appointments = await prisma.appointment.findMany({
      where: { userId },
      include: { service: { select: { canonicalName: true } } },
      orderBy: { appointmentDate: 'desc' }
    });

    res.json({ appointments });
  } catch (err) {
    next(err);
  }
});

const PatchAppointmentSchema = z.object({
  date: z.string().datetime().optional(),
  status: z.enum(['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED']).optional()
});

appointmentsRouter.patch(
  '/:id',
  requireUser,
  validateBody(PatchAppointmentSchema),
  async (req, res, next) => {
    try {
      const userId = (req as any).user.userId as string;
      const id = req.params.id;

      const existing = await prisma.appointment.findUnique({ where: { id } });
      if (!existing) return next(new HttpError(404, 'Appointment not found'));
      if (existing.userId !== userId) return next(new HttpError(403, 'Forbidden'));

      const update: any = {};

      if (req.body.date) {
        const dt = new Date(req.body.date);
        update.appointmentDate = dt;
        update.appointmentTime = dt;
      }
      if (req.body.status) update.status = req.body.status;

      const appt = await prisma.appointment.update({ where: { id }, data: update });
      res.json({ appointment: appt });
    } catch (err) {
      next(err);
    }
  }
);

appointmentsRouter.patch('/:id/cancel', requireUser, async (req, res, next) => {
  try {
    const userId = (req as any).user.userId as string;
    const id = req.params.id;

    const existing = await prisma.appointment.findUnique({ where: { id } });
    if (!existing) return next(new HttpError(404, 'Appointment not found'));
    if (existing.userId !== userId) return next(new HttpError(403, 'Forbidden'));

    const appt = await prisma.appointment.update({
      where: { id },
      data: { status: 'CANCELLED' }
    });

    res.json({ appointment: appt });
  } catch (err) {
    next(err);
  }
});
