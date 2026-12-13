-- Week 9 Task 1: the tax rate per product and per document line (الضريبة لكل صنف).
-- ALL the schema of the week at once (Tasks 2 - 5 have NO migration). Only ADD COLUMN / UPDATE /
-- SET NOT NULL on the new columns / DROP NOT NULL: nothing is dropped, renamed or re-created, and no
-- old value changes.
--   1. Product.taxPercent: NOT NULL DEFAULT 0; the products that exist get the company's
--      defaultTaxPercent (0 if there is no settings row). The server never reads that setting again.
--   2. taxPercent on the 6 line tables: added nullable, every old line gets its document's
--      taxPercent, then NOT NULL (no default: the server always writes it).
--   3. The 6 headers' taxPercent become NULLABLE (no data change): the rate shared by all the
--      lines, or null when they differ (decision 4).

-- 1. Product
ALTER TABLE "Product" ADD COLUMN "taxPercent" DECIMAL(5,2) NOT NULL DEFAULT 0;
UPDATE "Product"
   SET "taxPercent" = COALESCE((SELECT "defaultTaxPercent" FROM "CompanySetting" WHERE "id" = 'company'), 0);

-- 2. the 6 line tables
ALTER TABLE "SalesQuotationLine" ADD COLUMN "taxPercent" DECIMAL(5,2);
UPDATE "SalesQuotationLine" AS l SET "taxPercent" = h."taxPercent" FROM "SalesQuotation" AS h WHERE h."id" = l."salesQuotationId";
ALTER TABLE "SalesQuotationLine" ALTER COLUMN "taxPercent" SET NOT NULL;

ALTER TABLE "SalesInvoiceLine" ADD COLUMN "taxPercent" DECIMAL(5,2);
UPDATE "SalesInvoiceLine" AS l SET "taxPercent" = h."taxPercent" FROM "SalesInvoice" AS h WHERE h."id" = l."salesInvoiceId";
ALTER TABLE "SalesInvoiceLine" ALTER COLUMN "taxPercent" SET NOT NULL;

ALTER TABLE "SalesReturnLine" ADD COLUMN "taxPercent" DECIMAL(5,2);
UPDATE "SalesReturnLine" AS l SET "taxPercent" = h."taxPercent" FROM "SalesReturn" AS h WHERE h."id" = l."salesReturnId";
ALTER TABLE "SalesReturnLine" ALTER COLUMN "taxPercent" SET NOT NULL;

ALTER TABLE "PurchaseQuotationLine" ADD COLUMN "taxPercent" DECIMAL(5,2);
UPDATE "PurchaseQuotationLine" AS l SET "taxPercent" = h."taxPercent" FROM "PurchaseQuotation" AS h WHERE h."id" = l."purchaseQuotationId";
ALTER TABLE "PurchaseQuotationLine" ALTER COLUMN "taxPercent" SET NOT NULL;

ALTER TABLE "PurchaseInvoiceLine" ADD COLUMN "taxPercent" DECIMAL(5,2);
UPDATE "PurchaseInvoiceLine" AS l SET "taxPercent" = h."taxPercent" FROM "PurchaseInvoice" AS h WHERE h."id" = l."purchaseInvoiceId";
ALTER TABLE "PurchaseInvoiceLine" ALTER COLUMN "taxPercent" SET NOT NULL;

ALTER TABLE "PurchaseReturnLine" ADD COLUMN "taxPercent" DECIMAL(5,2);
UPDATE "PurchaseReturnLine" AS l SET "taxPercent" = h."taxPercent" FROM "PurchaseReturn" AS h WHERE h."id" = l."purchaseReturnId";
ALTER TABLE "PurchaseReturnLine" ALTER COLUMN "taxPercent" SET NOT NULL;

-- 3. the 6 headers
ALTER TABLE "SalesQuotation" ALTER COLUMN "taxPercent" DROP NOT NULL;
ALTER TABLE "SalesInvoice" ALTER COLUMN "taxPercent" DROP NOT NULL;
ALTER TABLE "SalesReturn" ALTER COLUMN "taxPercent" DROP NOT NULL;
ALTER TABLE "PurchaseQuotation" ALTER COLUMN "taxPercent" DROP NOT NULL;
ALTER TABLE "PurchaseInvoice" ALTER COLUMN "taxPercent" DROP NOT NULL;
ALTER TABLE "PurchaseReturn" ALTER COLUMN "taxPercent" DROP NOT NULL;
