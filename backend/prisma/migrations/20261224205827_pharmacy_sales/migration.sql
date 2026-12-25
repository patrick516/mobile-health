-- AlterTable
ALTER TABLE "facilities" ADD COLUMN     "parent_district_hospital_id" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "title" TEXT;

-- CreateTable
CREATE TABLE "pharmacy_products" (
    "id" TEXT NOT NULL,
    "facility_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "selling_price" DECIMAL(12,2) NOT NULL,
    "reorder_level" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "pharmacy_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_costs" (
    "batch_id" TEXT NOT NULL,
    "unit_cost" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "batch_costs_pkey" PRIMARY KEY ("batch_id")
);

-- CreateTable
CREATE TABLE "sales" (
    "id" TEXT NOT NULL,
    "facility_id" TEXT NOT NULL,
    "sold_by_id" TEXT NOT NULL,
    "customer_name" TEXT,
    "customer_phone" TEXT,
    "payment_method" TEXT NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_items" (
    "id" TEXT NOT NULL,
    "sale_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "unit_cost" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "sale_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_products_facility_id_name_key" ON "pharmacy_products"("facility_id", "name");

-- CreateIndex
CREATE INDEX "sales_facility_id_created_at_idx" ON "sales"("facility_id", "created_at");

-- AddForeignKey
ALTER TABLE "facilities" ADD CONSTRAINT "facilities_parent_district_hospital_id_fkey" FOREIGN KEY ("parent_district_hospital_id") REFERENCES "facilities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
