-- Staged clinical → prescription → pharmacy flow
-- 1. Prescriptions become real: link to patient/visit, proper dosage lines
ALTER TABLE "pharmacy_requests" ADD COLUMN "member_id" TEXT;
ALTER TABLE "pharmacy_requests" ADD COLUMN "visit_id" TEXT;
ALTER TABLE "pharmacy_requests" ADD COLUMN "prescribed_at" TIMESTAMP(3);
ALTER TABLE "pharmacy_requests" ADD COLUMN "rejected_at" TIMESTAMP(3);
ALTER TABLE "pharmacy_requests" ADD COLUMN "reject_reason" TEXT;
ALTER TABLE "pharmacy_request_items" ADD COLUMN "dosage" TEXT;
ALTER TABLE "pharmacy_request_items" ADD COLUMN "frequency" TEXT;
ALTER TABLE "pharmacy_request_items" ADD COLUMN "duration" TEXT;

-- 2. Every dispensed unit is traceable to a patient and a visit
ALTER TABLE "drug_transactions" ADD COLUMN "member_id" TEXT;
ALTER TABLE "drug_transactions" ADD COLUMN "visit_id" TEXT;

CREATE INDEX "pharmacy_requests_facility_id_status_idx" ON "pharmacy_requests"("facility_id", "status");
CREATE INDEX "pharmacy_requests_member_id_idx" ON "pharmacy_requests"("member_id");
CREATE INDEX "drug_transactions_member_id_idx" ON "drug_transactions"("member_id");
CREATE INDEX "drug_transactions_facility_id_created_at_idx" ON "drug_transactions"("facility_id", "created_at");
