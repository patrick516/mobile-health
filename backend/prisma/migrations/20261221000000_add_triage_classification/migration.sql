-- iCCM/IMCI triage result stored on every sick-child visit
ALTER TABLE "visits" ADD COLUMN "triage_class" TEXT;
ALTER TABLE "visits" ADD COLUMN "triage_severity" TEXT;
ALTER TABLE "visits" ADD COLUMN "triage_reason" TEXT;
