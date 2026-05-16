-- Migration: add_reschedule_count
ALTER TABLE "appointments" ADD COLUMN "reschedule_count" INTEGER NOT NULL DEFAULT 0;
