BEGIN;

CREATE TABLE IF NOT EXISTS product_recipe_item (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES company(id),
  product_id uuid NOT NULL REFERENCES product(id),
  ingredient_product_id uuid NOT NULL REFERENCES product(id),
  quantity numeric(14, 3) NOT NULL CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_recipe_item_no_self_reference CHECK (product_id <> ingredient_product_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS product_recipe_item_product_ingredient_uq
  ON product_recipe_item (company_id, product_id, ingredient_product_id);

CREATE TABLE IF NOT EXISTS sale_stock_consumption (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES sale(id),
  product_id uuid NOT NULL REFERENCES product(id),
  quantity numeric(14, 3) NOT NULL CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS sale_stock_consumption_sale_product_uq
  ON sale_stock_consumption (sale_id, product_id);

COMMIT;
