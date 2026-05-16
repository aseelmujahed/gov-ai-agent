-- AlterTable
ALTER TABLE "otp_requests" ADD COLUMN     "failed_attempts" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "otp_locked_until" TIMESTAMP(3);
