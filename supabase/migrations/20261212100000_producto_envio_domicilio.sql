-- Ventas → Pedidos → "Cobrar en caja": el costo de envío entra en la venta (y en la factura) como
-- una línea del producto "Envío a domicilio" (SKU ENVIO). Es un servicio: Caja no le mueve stock
-- (src/lib/erp2/caja.ts) y no se publica en la web. Solo Neura tiene Pedidos por ahora.
INSERT INTO neura.productos (empresa_id, nombre, sku, precio_venta, costo_promedio, stock_actual, stock_minimo, unidad_medida, activo, publicado_web)
SELECT '9fd29108-4b0f-4faf-9eee-c509f6227d47'::uuid, 'Envío a domicilio', 'ENVIO', 0, 0, 0, 0, 'Servicio', true, false
WHERE NOT EXISTS (
  SELECT 1 FROM neura.productos WHERE empresa_id = '9fd29108-4b0f-4faf-9eee-c509f6227d47'::uuid AND sku = 'ENVIO'
);
