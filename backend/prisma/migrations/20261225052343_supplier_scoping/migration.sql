-- AlterTable
ALTER TABLE "drug_suppliers" ADD COLUMN     "facility_id" TEXT;

-- AddForeignKey
ALTER TABLE "drug_suppliers" ADD CONSTRAINT "drug_suppliers_facility_id_fkey" FOREIGN KEY ("facility_id") REFERENCES "facilities"("id") ON DELETE SET NULL ON UPDATE CASCADE;
