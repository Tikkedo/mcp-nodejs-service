# @tikkedo/mcp

Servidor [MCP](https://modelcontextprotocol.io) de [Tikkedo](https://docs.tikkedo.com) para emitir y consultar comprobantes electrónicos SUNAT (Perú) desde Claude Desktop, Claude Code, Cursor y cualquier cliente MCP.

Está construido sobre el SDK oficial [`@tikkedo/node`](https://github.com/Tikkedo/sdk-nodejs-library) y usa el transporte stdio.

> Mientras `@tikkedo/node` no esté publicado en npm, este paquete lo referencia con `file:../sdk-nodejs-library`. Al publicarse, la dependencia pasa a una versión semver (`^0.1.0`).

## Requisitos

- Node.js 18 o superior.
- Una llave de API de Tikkedo. Usa una llave **`tk_test_`** (sandbox) para probar: los comprobantes van a la beta de SUNAT y no tienen valor fiscal.

## Configuración

| Variable | Obligatoria | Descripción |
|---|---|---|
| `TIKKEDO_API_KEY` | Sí | Llave `tk_test_…` (sandbox) o `tk_live_…` (producción). Sin ella el servidor no arranca. |
| `TIKKEDO_BASE_URL` | No | Por defecto `https://api.tikkedo.com`. |

El servidor nunca escribe la llave en sus registros.

### Claude Code

```bash
claude mcp add tikkedo --env TIKKEDO_API_KEY=tk_test_xxxxxxxx -- npx -y @tikkedo/mcp
```

### Claude Desktop

En `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/`, Windows: `%APPDATA%\Claude\`):

```json
{
  "mcpServers": {
    "tikkedo": {
      "command": "npx",
      "args": ["-y", "@tikkedo/mcp"],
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
      "command": "npx",
      "args": ["-y", "@tikkedo/mcp"],
      "env": { "TIKKEDO_API_KEY": "tk_test_xxxxxxxx" }
    }
  }
}
```

No subas estos archivos a un repositorio con la llave dentro.

## Herramientas

| Herramienta | Qué hace | Confirmación |
|---|---|---|
| `emitir_comprobante` | Emite una factura (01), boleta (03), nota de crédito (07) o nota de débito (08). | `confirmar: true` e `idempotencyKey` |
| `consultar_comprobante` | Estado actual de un comprobante por su `id`. | — |
| `listar_comprobantes` | Lista con filtros (estado, tipo, número, RUC, fechas); hasta 50 por página. | — |
| `anular_comprobante` | Pide la baja ante SUNAT (hasta 7 días después de la emisión). | `confirmar: true` |
| `emitir_guia_remision` | Emite una guía remitente (09) o transportista (31). | `confirmar: true` e `idempotencyKey` |
| `consultar_guia` | Estado actual de una guía por su `id`. | — |
| `listar_series` | Series de un RUC con el último número y el siguiente. | — |
| `estado_sunat` | Estado de los servicios de SUNAT y de la API, con incidentes abiertos. | — |

Las respuestas traen lo esencial (número, estado, totales, respuesta de SUNAT) y los enlaces al XML, CDR y PDF. Esos enlaces requieren la cabecera `Authorization` con tu llave.

## Recursos

Los catálogos SUNAT de la documentación se publican como recursos de solo lectura, para que el asistente elija los códigos correctos:

`tikkedo://catalogos/afectacion-igv`, `documentos-de-identidad`, `documentos-relacionados-gre`, `modalidad-de-traslado`, `monedas`, `motivos-de-nota`, `motivos-de-traslado`, `tipo-de-operacion`, `tipos-de-comprobante` y `unidades-de-medida`.

## Seguridad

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

## Licencia

[MIT](./LICENSE)
