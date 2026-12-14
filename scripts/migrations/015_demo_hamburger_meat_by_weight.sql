-- Corrige el insumo ficticio TEST-ING-009 creado para la empresa demo Premium.
-- Cada medallón representa 120 g: 24 unidades = 2,88 kg y mínimo 20 = 2,4 kg.
-- También normaliza movimientos, compras, ventas y recetas asociadas.
BEGIN;

DO $$
DECLARE
  target_product_id uuid;
  conversion_factor numeric := 0.12;
BEGIN
  SELECT p.id
    INTO target_product_id
    FROM product p
    WHERE p.company_id = (
      SELECT u.company_id
        FROM "user" u
        WHERE (lower(u.email) = 'premium@premium.com'
           OR lower(u.username) = 'premium@premium.com')
          AND u.deleted_at IS NULL
        ORDER BY u.created_at ASC
        LIMIT 1
    )
      AND p.sku = 'TEST-ING-009'
      AND p.name = 'Medallón de carne 120 g'
      AND p.product_type = 'RAW_MATERIAL'
      AND p.unit = 'unidad'
    FOR UPDATE;

  IF target_product_id IS NOT NULL THEN
    UPDATE stock
       SET current_quantity = round(current_quantity * conversion_factor, 3),
           minimum_quantity = round(minimum_quantity * conversion_factor, 3),
           maximum_quantity = CASE
             WHEN maximum_quantity IS NULL THEN NULL
             ELSE round(maximum_quantity * conversion_factor, 3)
           END
     WHERE product_id = target_product_id;

    UPDATE inventory_movement
       SET quantity = round(quantity * conversion_factor, 3),
           previous_quantity = round(previous_quantity * conversion_factor, 3),
           new_quantity = round(new_quantity * conversion_factor, 3)
     WHERE product_id = target_product_id;

    UPDATE purchase_detail
       SET quantity = round(quantity * conversion_factor, 3),
           received_quantity = round(received_quantity * conversion_factor, 3),
           unit_cost = round(unit_cost / conversion_factor, 2)
     WHERE product_id = target_product_id;

    UPDATE sale_detail
       SET quantity = round(quantity * conversion_factor, 3),
           unit_price = round(unit_price / conversion_factor, 2)
     WHERE product_id = target_product_id;

    UPDATE sale_stock_consumption
       SET quantity = round(quantity * conversion_factor, 3)
     WHERE product_id = target_product_id;

    UPDATE product_recipe_item
       SET quantity = round(quantity * conversion_factor, 3)
     WHERE ingredient_product_id = target_product_id;

    UPDATE product
       SET unit = 'peso',
           sale_price = round(sale_price / conversion_factor, 2)
     WHERE id = target_product_id;
  ELSE
    RAISE NOTICE 'No se encontró el insumo de prueba pendiente de conversión; no se modificaron datos.';
  END IF;
END $$;

COMMIT;
