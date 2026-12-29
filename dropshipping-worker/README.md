# Worker Fastrax → Neura ERP

Scheduler que mantiene sincronizado el catálogo del ERP Neura con la API
DropShipping de Fastrax. Corre 4 tareas (más 2 de pedidos, apagadas por defecto):

| Job | Frecuencia default | Qué hace |
|---|---|---|
| **stock-precio** | cada 30 min | Trae op 98 y refresca `stock_actual` y `precio_venta` de todos los productos. ~5s por corrida. |
| **catalogo** | 03:00 diario | Trae op 4 + op 2 → upsert nombre, descripción, marca, categoría, stock y precio para ~4.6k SKUs. ~5 min. |
| **categorias-fotos** | 03:30 diario | Reasigna foto representativa a cada categoría con producto activo. ~5s. |
| **imagenes** | 04:00 domingos | Trae op 3 por SKU + img=1..10 → sube a Supabase Storage (portada + galería). ~30-60 min. |
| **pedidos-erp** | cada minuto | `send-pedidos-erp.ts`: envía a Fastrax (op 12) los pedidos que un usuario mandó desde el ERP con "Pedir a Fastrax" y sigue su estado (op 13). Sin pedidos en cola no envía nada. |
| **control** | 05:30 diario | `verificar-sync.ts`: compara stock y precios contra Fastrax, revisa nombres, categorías, características e imágenes (prueba que abran). Solo lee. Con `ALERTA_WEBHOOK_URL` avisa cuando encuentra problemas. |

El catálogo solo desactiva productos de Fastrax (SKU numérico) que ya no vengan; los propios
de Neura (SKU con letras) no se tocan. También completa las características vacías.

**Pedidos (apagado por defecto).** Con `FASTRAX_PEDIDOS_AUTO=1` se suman dos tareas:
`pedidos-fastrax` (cada 5 min, envía a Fastrax los pedidos del Market sin enviar: son pedidos
reales al proveedor) y `estado-fastrax` (cada 10 min, trae su estado).

Todos se pueden sobre-escribir con variables `CRON_*` (ver `.env.example`).

## Deploy en Coolify

1. En Coolify → **New Resource** → **Public Repository** (o conectar GitHub).
2. Rama: `main` (o la que uses).
3. **Build Pack**: Dockerfile.
4. **Dockerfile Path**: `dropshipping-worker/Dockerfile`.
5. **Base Directory**: `/` (la raíz del repo — el Dockerfile necesita leer `src/` y `scripts/`).
6. **Variables de entorno** (⚙️ Environment Variables): copiar de `.env.example` y completar:
   - `FASTRAX_URL`, `FASTRAX_COD`, `FASTRAX_PAS`
   - `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`
   - (opcional) `CRON_STOCK`, `CRON_CATALOGO`, `CRON_IMAGENES`, `CRON_CAT_FOTOS`
7. **Port**: no se expone ninguno (es un worker, no HTTP).
8. Deploy. El log en Coolify muestra el heartbeat cada 1 hora y cada corrida de cada job.

**⚠ Importante — IP whitelist en Fastrax**: la URL de producción de Fastrax
chequea IP de origen. La IP pública del servidor donde Coolify levante este
container debe estar autorizada por Fastrax, si no las llamadas devuelven
`estatus=5`.

## Desarrollo local

```bash
cd dropshipping-worker
npm install
cp .env.example .env
# completar credenciales en .env
npm start
```

## Correr un job ad-hoc (fuera de cron)

```bash
npm run once:stock       # stock + precio ahora mismo
npm run once:catalogo    # catálogo completo
npm run once:imagenes    # galería
npm run once:categorias-fotos
```
