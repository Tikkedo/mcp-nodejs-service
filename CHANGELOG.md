# Changelog

Todos los cambios relevantes de este paquete se documentan aquí. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el versionado, [SemVer](https://semver.org/lang/es/).

## [0.1.1] - 2026-12-10

### Añadido

- `tikkedo-mcp --help` (`-h`) muestra las opciones y variables de entorno, y `--version` (`-v`) la versión. Una opción desconocida responde con un mensaje claro en lugar de un error de Node.

## [0.1.0] - 2026-12-10

Primera publicación en npm.

### Cambiado

- Los recursos de catálogos pasan a `tikkedo://catalogs/<slug>` con nombres en inglés (por ejemplo `tikkedo://catalogs/igv-affectation`), igual que las rutas de la documentación.
- Sin `TIKKEDO_API_KEY` el servidor local arranca y lista sus herramientas; al llamarlas responden que falta la llave, sin contactar a la API.
- **Candado de producción:** con una llave `tk_live_`, emitir y anular están bloqueados por defecto. Se permiten con `TIKKEDO_MCP_ALLOW_LIVE_WRITES=true`; en modo HTTP, además con la cabecera `X-Tikkedo-Allow-Live-Writes: true` de cada cliente. `confirmar: true` se sigue exigiendo.

### Añadido

- `emitir_comprobante` acepta operaciones gratuitas y `detraction` (solo facturas).
- Herramienta `cancelar_reversion`: cancela la reversión de una retención o percepción que aún no se envió a SUNAT. Exige `confirmar: true` y respeta el candado de producción.
- `emitir_comprobante` acepta descuento por línea, `discount`, `consumptionCharge` y `reference.lines`; el titular de la respuesta explica los descuentos y el recargo.
- `emitir_comprobante` acepta `simulate` con llaves `tk_test_`; con `tk_live_` se niega sin llamar a la API, también con el permiso de producción.
- `consultar_comprobante` devuelve las líneas numeradas; `listar_series`, el tipo de comprobante y el establecimiento.
- Herramientas `emitir_retencion`, `consultar_retencion`, `emitir_percepcion` y `consultar_percepcion`, con `confirmar: true` e `idempotencyKey` para emitir. Pedir la reversión no tiene herramienta: se hace con la API o un SDK.
- Herramientas de solo lectura `consultar_ruc`, `tipo_de_cambio` y `buscar_ubigeo` (consultas del SDK `lookups`), sin `confirmar`.
- `customer.email` (opcional) en `emitir_comprobante`: cuando SUNAT acepta el comprobante, Tikkedo le envía al cliente el PDF y el XML firmado.
- Modo remoto `tikkedo-mcp --http` con el transporte Streamable HTTP de MCP en `POST /mcp` y health check en `GET /health`. La llave llega en `Authorization: Bearer` en cada petición (sin ella, `401`) y no se guarda ni se registra; cada petición usa solo su propia llave.
- Validación de `Origin` (`TIKKEDO_MCP_ALLOWED_ORIGINS`) y de `Host` en loopback, límite de 1 MiB al cuerpo y tiempos máximos por petición.
- `Dockerfile` para el modo HTTP.

## [0.1.0-interna] - 2026-11-27 (no publicada)

### Añadido

- Servidor MCP por stdio (`tikkedo-mcp`) sobre `@tikkedo/node`, configurado con `TIKKEDO_API_KEY` y `TIKKEDO_BASE_URL`. No arranca sin llave.
- Herramientas `emitir_comprobante`, `consultar_comprobante`, `listar_comprobantes`, `anular_comprobante`, `emitir_guia_remision`, `consultar_guia`, `listar_series` y `estado_sunat`.
- `confirmar: true` obligatorio para emitir y anular, e `idempotencyKey` obligatoria para emitir.
- Catálogos SUNAT de la documentación como recursos `tikkedo://catalogos/*`.
