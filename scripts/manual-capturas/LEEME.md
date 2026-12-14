# Capturas del manual (/manual)

Herramientas para sacar las capturas de `public/guias/neura` desde producción, en SOLO LECTURA.

- `login.cjs <carpeta perfil>`: abre una ventana para que la persona inicie sesión (la sesión queda en `perfil/`, que no se sube).
- `vocab.cjs`: arma `vocab.json` con todo texto escrito en el código; lo que no está ahí se considera dato real y se difumina.
- `correr.cjs <pasos.json>`: corre los pasos (ir, clic, auto = difuminar, medir = posición de cada botón, foto). Corta todo pedido que no sea GET.
- `marcas.cjs`: junta las posiciones medidas en `marcas-t1.json`.
- `publicar.cjs <carpeta>`: pasa las capturas a webp y actualiza `src/lib/manual/marcas.json`.
- `t1.json`, `t1b.json`: pasos de la tanda 1 (Proyectos, Tableros, Producción, QA Center, Gestión de clientes).

Las rutas internas de los scripts apuntan a la carpeta donde se corrieron; ajustarlas antes de reusar.