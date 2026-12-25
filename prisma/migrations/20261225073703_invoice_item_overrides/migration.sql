-- AlterTable
ALTER TABLE "invoice_items" ADD COLUMN     "gst_overridden" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "price_overridden" BOOLEAN NOT NULL DEFAULT false;
