BEGIN;

-- Cantidades de peso se normalizan a kg y las de volumen a L.
CREATE TEMP TABLE product_unit_conversion ON COMMIT DROP AS
SELECT
  id AS product_id,
  CASE
    WHEN lower(trim(unit)) IN ('g', 'gramo', 'gramos', 'kg', 'kilogramo', 'kilogramos') THEN 'peso'
    WHEN lower(trim(unit)) IN ('ml', 'mililitro', 'mililitros', 'l', 'litro', 'litros') THEN 'volumen'
  END AS canonical_unit,
  CASE
    WHEN lower(trim(unit)) IN ('g', 'gramo', 'gramos', 'ml', 'mililitro', 'mililitros') THEN 0.001::numeric
    ELSE 1::numeric
  END AS factor
FROM product
WHERE lower(trim(unit)) IN (
  'g', 'gramo', 'gramos', 'kg', 'kilogramo', 'kilogramos',
  'ml', 'mililitro', 'mililitros', 'l', 'litro', 'litros'
);

UPDATE stock AS s
SET current_quantity = round(s.current_quantity * c.factor, 3),
    minimum_quantity = round(s.minimum_quantity * c.factor, 3),
    maximum_quantity = CASE WHEN s.maximum_quantity IS NULL THEN NULL ELSE round(s.maximum_quantity * c.factor, 3) END
FROM product_unit_conversion AS c
WHERE s.product_id = c.product_id;

UPDATE inventory_movement AS m
SET quantity = round(m.quantity * c.factor, 3),
    previous_quantity = round(m.previous_quantity * c.factor, 3),
    new_quantity = round(m.new_quantity * c.factor, 3)
FROM product_unit_conversion AS c
WHERE m.product_id = c.product_id;

UPDATE purchase_detail AS d
SET quantity = round(d.quantity * c.factor, 3),
    received_quantity = round(d.received_quantity * c.factor, 3),
    unit_cost = round(d.unit_cost / c.factor, 2)
FROM product_unit_conversion AS c
WHERE d.product_id = c.product_id;

UPDATE sale_detail AS d
SET quantity = round(d.quantity * c.factor, 3),
    unit_price = round(d.unit_price / c.factor, 2)
FROM product_unit_conversion AS c
WHERE d.product_id = c.product_id;

UPDATE sale_stock_consumption AS consumption
SET quantity = round(consumption.quantity * c.factor, 3)
FROM product_unit_conversion AS c
WHERE consumption.product_id = c.product_id;

UPDATE product_recipe_item AS recipe
SET quantity = round(
  recipe.quantity
  * coalesce((SELECT ingredient.factor FROM product_unit_conversion AS ingredient WHERE ingredient.product_id = recipe.ingredient_product_id), 1)
  / coalesce((SELECT parent.factor FROM product_unit_conversion AS parent WHERE parent.product_id = recipe.product_id), 1),
  3
)
WHERE recipe.ingredient_product_id IN (SELECT product_id FROM product_unit_conversion)
   OR recipe.product_id IN (SELECT product_id FROM product_unit_conversion);

UPDATE product AS p
SET unit = c.canonical_unit,
    sale_price = round(p.sale_price / c.factor, 2)
FROM product_unit_conversion AS c
WHERE p.id = c.product_id;

COMMIT;
