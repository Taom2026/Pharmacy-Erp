-- TOM Pharmacy ERP — Migration 0008: Advanced Medicine Packaging, Unit Conversion & Multi-Unit Sales
-- Safe additive migration preserving all existing products, stock balances, invoices, and accounting records.

ALTER TABLE product_units ADD COLUMN unit_name TEXT;
ALTER TABLE product_units ADD COLUMN unit_name_ar TEXT;
ALTER TABLE product_units ADD COLUMN contains_count INTEGER NOT NULL DEFAULT 1 CHECK (contains_count > 0);
ALTER TABLE product_units ADD COLUMN barcode TEXT;
ALTER TABLE product_units ADD COLUMN purchase_price_minor INTEGER NOT NULL DEFAULT 0 CHECK (purchase_price_minor >= 0);
ALTER TABLE product_units ADD COLUMN sale_price_minor INTEGER NOT NULL DEFAULT 0 CHECK (sale_price_minor >= 0);
ALTER TABLE product_units ADD COLUMN purchase_price_overridden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE product_units ADD COLUMN sale_price_overridden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE product_units ADD COLUMN is_sellable INTEGER NOT NULL DEFAULT 1;
ALTER TABLE product_units ADD COLUMN is_purchasable INTEGER NOT NULL DEFAULT 1;
ALTER TABLE product_units ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

ALTER TABLE products ADD COLUMN base_unit_name TEXT;
ALTER TABLE products ADD COLUMN default_purchase_unit_id TEXT;
ALTER TABLE products ADD COLUMN default_sale_unit_id TEXT;

ALTER TABLE sales_lines ADD COLUMN unit_id TEXT;
ALTER TABLE sales_lines ADD COLUMN unit_name TEXT;
ALTER TABLE sales_lines ADD COLUMN unit_qty INTEGER;
ALTER TABLE sales_lines ADD COLUMN conversion_factor INTEGER NOT NULL DEFAULT 1 CHECK (conversion_factor > 0);
ALTER TABLE sales_lines ADD COLUMN unit_sale_price_minor INTEGER;

ALTER TABLE stock_movements ADD COLUMN unit_name TEXT;
ALTER TABLE stock_movements ADD COLUMN unit_qty INTEGER;
ALTER TABLE stock_movements ADD COLUMN conversion_factor INTEGER;

CREATE INDEX IF NOT EXISTS idx_product_units_barcode ON product_units (barcode) WHERE barcode IS NOT NULL AND barcode <> '';
CREATE INDEX IF NOT EXISTS idx_product_units_product_order ON product_units (product_id, sort_order);
