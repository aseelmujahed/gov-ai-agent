import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import { prisma } from '../../db/prisma.js';
import { requireUser } from '../../middlewares/auth.js';
import { validateBody } from '../../middlewares/validate.js';
import { HttpError } from '../../middlewares/errorHandler.js';

export const appointmentsRouter = Router();

// =========================
// CREATE APPOINTMENT
// =========================
const CreateAppointmentSchema = z.object({
  serviceId: z.string().min(1), // مثل DRIVING_LICENSE_REPLACEMENT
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
      if (!svc || !svc.isActive) {
        return next(new HttpError(404, 'Service not found'));
      }

      // ✅ تحقق مسبق (قبل create)
      const existing = await prisma.appointment.findUnique({
  where: {
    userId_serviceId_unique: {
      userId,
      serviceId
    }
  }
});


      if (existing) {
        return next(
          new HttpError(
            409,
            'لقد قمت بحجز موعد لهذه الخدمة مسبقًا، لا يمكنك الحجز أكثر من مرة لنفس الخدمة.'
          )
        );
      }

      const dt = new Date(date);

      const appointment = await prisma.appointment.create({
        data: {
          id: crypto.randomUUID(),
          userId,
          serviceId,
          appointmentDate: dt,
          appointmentTime: dt
        }
      });

      res.status(201).json({ appointment });
    } catch (err) {
      next(err);
    }
  }
);


// =========================
// LIST MY APPOINTMENTS
// =========================
appointmentsRouter.get('/me', requireUser, async (req, res, next) => {
  try {
    const userId = (req as any).user.userId as string;

    // وقت "الآن" من Postgres
    const [{ now }] = await prisma.$queryRaw<{ now: Date }[]>`
      SELECT NOW() as now
    `;

    const [upcoming, past] = await Promise.all([
      prisma.appointment.findMany({
        where: {
          userId,
          appointmentDate: { gte: now }
        },
        include: {
          service: { select: { canonicalName: true } }
        },
        orderBy: { appointmentDate: 'asc' }
      }),
      prisma.appointment.findMany({
        where: {
          userId,
          appointmentDate: { lt: now }
        },
        include: {
          service: { select: { canonicalName: true } }
        },
        orderBy: { appointmentDate: 'desc' }
      })
    ]);

    res.json({
      now,
      upcoming,
      past
    });
  } catch (err) {
    next(err);
  }
});

// =========================
// RESCHEDULE (DATE/TIME ONLY)
// =========================
const RescheduleSchema = z.object({
  date: z.string().datetime()
});

appointmentsRouter.patch(
  '/:id',
  requireUser,
  validateBody(RescheduleSchema),
  async (req, res, next) => {
    try {
      const userId = (req as any).user.userId as string;
      const id = req.params.id;

      const existing = await prisma.appointment.findUnique({ where: { id } });
      if (!existing) return next(new HttpError(404, 'Appointment not found'));
      if (existing.userId !== userId) return next(new HttpError(403, 'Forbidden'));

      const dt = new Date(req.body.date);

      const appointment = await prisma.appointment.update({
        where: { id },
        data: {
          appointmentDate: dt,
          appointmentTime: dt
        }
      });

      return res.json({ appointment });
    } catch (err) {
      next(err);
    }
  }
);

// =========================
// CANCEL = DELETE APPOINTMENT
// =========================
appointmentsRouter.delete('/:id', requireUser, async (req, res, next) => {
  try {
    const userId = (req as any).user.userId as string;
    const id = req.params.id;

    const existing = await prisma.appointment.findUnique({ where: { id } });
    if (!existing) return next(new HttpError(404, 'Appointment not found'));
    if (existing.userId !== userId) return next(new HttpError(403, 'Forbidden'));

    await prisma.appointment.delete({ where: { id } });

    return res.status(204).send();
  } catch (err) {
    next(err);
  }
});
