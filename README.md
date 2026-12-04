# @tikkedo/mcp

Servidor [MCP](https://modelcontextprotocol.io) de [Tikkedo](https://docs.tikkedo.com) para emitir y consultar comprobantes electrónicos SUNAT (Perú) desde Claude Desktop, Claude Code, Cursor y cualquier cliente MCP.

Está construido sobre el SDK oficial [`@tikkedo/node`](https://github.com/Tikkedo/sdk-nodejs-library) y funciona por stdio (local, por defecto) o como servidor remoto por HTTP (Streamable HTTP).

> Mientras `@tikkedo/node` no esté publicado en npm, este paquete lo referencia con `file:../sdk-nodejs-library`. Al publicarse, la dependencia pasa a una versión semver (`^0.1.0`).

## Requisitos

- Node.js 18 o superior.
- Una llave de API de Tikkedo. Usa una llave **`tk_test_`** (sandbox) para probar: los comprobantes van a la beta de SUNAT y no tienen valor fiscal.

## Instalación

`@tikkedo/mcp` **todavía no está publicado en npm**: no lo instales con `npx` ni `npm`; si aparece ahí un paquete con ese nombre antes de que esta nota desaparezca, no es nuestro. Mientras tanto, compílalo desde el código:

```bash
git clone https://github.com/Tikkedo/sdk-nodejs-library.git
git clone https://github.com/Tikkedo/mcp-nodejs-service.git
(cd sdk-nodejs-library && npx -y pnpm@10.12.1 install --frozen-lockfile && npx -y pnpm@10.12.1 build)
cd mcp-nodejs-service && npx -y pnpm@10.12.1 install --frozen-lockfile && npx -y pnpm@10.12.1 build
```

En los ejemplos, reemplaza `/ruta/a` por la carpeta donde lo clonaste.

## Configuración

| Variable | Obligatoria | Descripción |
|---|---|---|
| `TIKKEDO_API_KEY` | Sí | Llave `tk_test_…` (sandbox) o `tk_live_…` (producción). Sin ella solo se listan las herramientas: al llamarlas responden que falta. |
| `TIKKEDO_BASE_URL` | No | Por defecto `https://api.tikkedo.com`. |
| `TIKKEDO_MCP_ALLOW_LIVE_WRITES` | No | `true` permite emitir y anular con llaves `tk_live_` (ver [Seguridad](#seguridad)). Por defecto, bloqueado. |

El servidor nunca escribe la llave en sus registros.

### Claude Code

```bash
claude mcp add tikkedo --env TIKKEDO_API_KEY=tk_test_xxxxxxxx -- node /ruta/a/mcp-nodejs-service/dist/cli.js
```

### Claude Desktop

En `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/`, Windows: `%APPDATA%\Claude\`):

```json
{
  "mcpServers": {
    "tikkedo": {
      "command": "node",
      "args": ["/ruta/a/mcp-nodejs-service/dist/cli.js"],
      "env": { "TIKKEDO_API_KEY": "tk_test_xxxxxxxx" }
    }
  }
}
```

### Cursor

En `~/.cursor/mcp.json` (global) o `.cursor/mcp.json` (proyecto):

```json
{
  "mcpServers": {
    "tikkedo": {
      "command": "node",
      "args": ["/ruta/a/mcp-nodejs-service/dist/cli.js"],
      "env": { "TIKKEDO_API_KEY": "tk_test_xxxxxxxx" }
    }
  }
}
```

No subas estos archivos a un repositorio con la llave dentro.

## Servidor remoto (HTTP)

Además del modo stdio, el servidor puede atender por HTTP con el transporte Streamable HTTP de MCP:

```bash
tikkedo-mcp --http --port 8094            # escucha en 127.0.0.1:8094
tikkedo-mcp --http --host 0.0.0.0 --port 8094
```

- Endpoint MCP: `POST /mcp`. Health check: `GET /health`.
- **Autenticación por petición.** Cada petición debe traer la cabecera `Authorization: Bearer tk_test_…` (o `tk_live_…`); esa llave es la que se usa para llamar a la API de Tikkedo al atender la petición. Sin cabecera, o con un formato inválido, el servidor responde `401`. En este modo `TIKKEDO_API_KEY` no se usa.
- **Aislamiento.** El servidor no guarda estado: arma un servidor MCP por petición con la llave de esa petición, de modo que la llave de un cliente nunca se usa para otro. Las llaves no se escriben en disco ni en los registros.
- **Seguridad.** El cuerpo de la petición se limita a 1 MiB y las peticiones tienen tiempo máximo. Se valida la cabecera `Origin`: si está presente debe figurar en `TIKKEDO_MCP_ALLOWED_ORIGINS` (lista separada por comas); al escuchar en `127.0.0.1` o `localhost` se aceptan además los orígenes locales y se exige una cabecera `Host` local, como protección contra DNS rebinding.
- Las herramientas que emiten o anulan siguen exigiendo `confirmar: true`.

| Variable | Obligatoria | Descripción |
|---|---|---|
| `TIKKEDO_BASE_URL` | No | Por defecto `https://api.tikkedo.com`. |
| `TIKKEDO_MCP_ALLOW_LIVE_WRITES` | No | `true` permite emitir y anular con llaves `tk_live_` (ver [Seguridad](#seguridad)). Por defecto, bloqueado. |
| `TIKKEDO_MCP_ALLOWED_ORIGINS` | No | Orígenes de navegador permitidos, por ejemplo `https://app.ejemplo.com`. Los clientes nativos no envían `Origin`. |
| `PORT` | No | Puerto si no se pasa `--port` (por defecto `8094`). |

> El servidor remoto público ya está en línea (sandbox): `https://mcp.tikkedo.com/mcp`. También puedes usar el modo local o levantar tu propia instancia.

### Modo local por HTTP

```bash
pnpm build
node dist/cli.js --http --port 8094
```

### Claude Code

```bash
claude mcp add --transport http tikkedo http://localhost:8094/mcp --header "Authorization: Bearer tk_test_xxxxxxxx"
```

O en `.mcp.json`:

```json
{
  "mcpServers": {
    "tikkedo": {
      "type": "http",
      "url": "http://localhost:8094/mcp",
      "headers": { "Authorization": "Bearer tk_test_xxxxxxxx" }
    }
  }
}
```

La `url` del despliegue remoto es `https://mcp.tikkedo.com/mcp`.

### Claude Desktop

Claude Desktop agrega servidores remotos desde **Configuración → Conectores**. Para usar uno con cabecera `Authorization` desde `claude_desktop_config.json`, puede usarse el puente [`mcp-remote`](https://www.npmjs.com/package/mcp-remote):

```json
{
  "mcpServers": {
    "tikkedo": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "http://localhost:8094/mcp", "--header", "Authorization:${TIKKEDO_AUTH}"],
      "env": { "TIKKEDO_AUTH": "Bearer tk_test_xxxxxxxx" }
    }
  }
}
```

### Docker

Mientras `@tikkedo/node` no esté publicado, el contexto de build es la carpeta que contiene este repositorio y `sdk-nodejs-library` lado a lado:

```bash
docker build -f mcp-nodejs-service/Dockerfile -t tikkedo-mcp .
docker run --rm -p 8094:8094 tikkedo-mcp
```

La imagen escucha en `0.0.0.0:8094`. Al exponerla en internet, sírvela detrás de HTTPS: la llave viaja en cada petición.

## Herramientas

| Herramienta | Qué hace | Confirmación |
|---|---|---|
| `emitir_comprobante` | Emite una factura (01), boleta (03), nota de crédito (07) o nota de débito (08), con descuentos, recargo al consumo o las líneas del comprobante que modifica la nota. `simulate`, solo con `tk_test_`. | `confirmar: true` e `idempotencyKey` |
| `consultar_comprobante` | Estado actual de un comprobante por su `id`, con sus líneas. | — |
| `listar_comprobantes` | Lista con filtros (estado, tipo, número, RUC, fechas); hasta 50 por página. | — |
| `anular_comprobante` | Pide la baja ante SUNAT (hasta 7 días después de la emisión). | `confirmar: true` |
| `emitir_guia_remision` | Emite una guía remitente (09) o transportista (31). | `confirmar: true` e `idempotencyKey` |
| `consultar_guia` | Estado actual de una guía por su `id`. | — |
| `emitir_retencion` | Emite un comprobante de retención (20). | `confirmar: true` e `idempotencyKey` |
| `consultar_retencion` | Estado actual de una retención por su `id`. | — |
| `emitir_percepcion` | Emite un comprobante de percepción (40). | `confirmar: true` e `idempotencyKey` |
| `consultar_percepcion` | Estado actual de una percepción por su `id`. | — |
| `cancelar_reversion` | Cancela la reversión de una retención o percepción que aún no se envió a SUNAT. | `confirmar: true` |
| `listar_series` | Series de un RUC con el último número, el siguiente, el tipo y el establecimiento. | — |
| `estado_sunat` | Estado de los servicios de SUNAT y de la API, con incidentes abiertos. | — |
| `consultar_ruc` | Razón social, estado, condición y domicilio de un RUC (padrón de SUNAT). | — |
| `tipo_de_cambio` | Tipo de cambio del dólar de SUNAT (compra y venta) en una fecha; por defecto, hoy. | — |
| `buscar_ubigeo` | Código de ubigeo del INEI por nombre de distrito, provincia o departamento, o por el inicio del código. | — |

Las respuestas traen lo esencial (número, estado, totales, respuesta de SUNAT) y los enlaces al XML, CDR y PDF. Esos enlaces requieren la cabecera `Authorization` con tu llave.

## Recursos

Los catálogos SUNAT de la documentación se publican como recursos de solo lectura, para que el asistente elija los códigos correctos:

`tikkedo://catalogos/afectacion-igv`, `documentos-de-identidad`, `documentos-relacionados-gre`, `modalidad-de-traslado`, `monedas`, `motivos-de-nota`, `motivos-de-traslado`, `tipo-de-operacion`, `tipos-de-comprobante` y `unidades-de-medida`.

## Seguridad

- **Candado de producción.** Con una llave `tk_live_`, las herramientas que emiten o anulan están bloqueadas por defecto y no llaman a la API, aunque el asistente envíe `confirmar: true`: ese valor lo escribe el modelo; el permiso, solo tú. En modo local se activa con `TIKKEDO_MCP_ALLOW_LIVE_WRITES=true` en la configuración del servidor (solo ese valor exacto). En modo HTTP hacen falta los dos: esa variable en el servidor y la cabecera `X-Tikkedo-Allow-Live-Writes: true` en tu cliente MCP. Las consultas y el sandbox no cambian. El candado limita las herramientas del MCP: no reduce los permisos de la llave, así que un asistente que tenga tu llave y acceso a la terminal podría llamar a la API directamente.
- **Confirmación explícita.** Emitir y anular crean o modifican documentos fiscales que no se pueden borrar: un comprobante emitido solo se anula o se corrige con una nota. Por eso esas herramientas exigen `confirmar: true`; el servidor responde con error si falta. El asistente debe mostrarte los datos y esperar tu aprobación antes de llamarlas.
- **Idempotencia obligatoria.** Las emisiones exigen una `idempotencyKey` que identifique la venta (por ejemplo, `pedido-1042`). Si el asistente repite la llamada con la misma llave y el mismo cuerpo, la API devuelve el comprobante original en lugar de emitir otro.
- **Sandbox primero.** Configura una llave `tk_test_` hasta validar el flujo completo. Con una llave `tk_live_` cada emisión es un comprobante real ante SUNAT; el servidor lo indica en sus instrucciones al asistente. Hoy la emisión en producción responde `403 PRODUCTION_NOT_ENABLED`.
- **Validación.** Cada herramienta valida sus parámetros con el mismo contrato de la API antes de llamarla.

## Desarrollo

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
TIKKEDO_API_KEY=tk_test_… node dist/cli.js
```

Para inspeccionarlo: `npx @modelcontextprotocol/inspector node dist/cli.js`.

En modo HTTP: `node dist/cli.js --http` y conecta el inspector a `http://localhost:8094/mcp` con la cabecera `Authorization`.

## Licencia

[MIT](./LICENSE)
