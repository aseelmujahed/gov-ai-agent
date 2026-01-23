/*
  Warnings:

  - The `document_type` column on the `service_documents` table would be dropped and recreated. This will lead to data loss if there is data in the column.

*/
-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('FORM', 'PHOTO', 'IDENTITY', 'CERTIFICATE', 'REPORT', 'DECLARATION', 'PASSPORT', 'OTHER');

-- AlterTable
ALTER TABLE "service_documents" DROP COLUMN "document_type",
ADD COLUMN     "document_type" "DocumentType";
