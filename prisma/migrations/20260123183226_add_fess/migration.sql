-- CreateTable
CREATE TABLE "service_fees" (
    "id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "description" TEXT,
    "amount" DECIMAL(65,30) NOT NULL,
    "currency" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_fees_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "service_fees_service_id_idx" ON "service_fees"("service_id");

-- AddForeignKey
ALTER TABLE "service_fees" ADD CONSTRAINT "service_fees_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;
