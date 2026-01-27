/*
  Warnings:

  - Added the required column `category` to the `services` table without a default value. This is not possible if the table is not empty.
  - Added the required column `categoryKey` to the `services` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "services" ADD COLUMN     "category" TEXT NOT NULL,
ADD COLUMN     "categoryKey" TEXT NOT NULL;
