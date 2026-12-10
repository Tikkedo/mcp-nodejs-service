# AGENTS.md

Guía para personas y agentes que trabajan en `@tikkedo/mcp`.

## Convenciones

- Código, identificadores y nombres de archivo en inglés. Comentarios, descripciones de herramientas, mensajes y README en español.
- Los nombres de las herramientas están en español (`emitir_comprobante`…): son parte de la interfaz pública y no se renombran sin una versión mayor.
- stdout es el canal del protocolo: nunca usar `console.log`. Mensajes para personas por `console.error`.
- Nunca registrar ni devolver la llave de API.
- En modo HTTP la llave sale de la cabecera de cada petición y vive solo en el servidor MCP de esa petición: no se comparte entre peticiones ni se guarda.

## Estructura

```
src/cli.ts                  Entrada del bin: stdio por defecto, --http para el modo remoto
src/http.ts                 Servidor HTTP (Streamable HTTP) sin estado: llave por petición, /health
src/config.ts               TIKKEDO_API_KEY / TIKKEDO_BASE_URL y formato de la llave
src/server.ts               McpServer: instrucciones, herramientas y recursos
src/tools.ts                Handlers (createHandlers) y registro de herramientas
src/schemas.ts              Esquemas zod que reflejan la OpenAPI; tsc verifica que encajen con los tipos del SDK
src/catalogs.generated.ts   Catálogos SUNAT copiados de la documentación: no editar a mano
scripts/sync-catalogs.mjs   Regenera catalogs.generated.ts
test/                       vitest con fetch falso y transporte en memoria; sin red externa
```

## Dependencia del SDK

`@tikkedo/node` se instala desde npm (`^0.1.0`). Para probar cambios del SDK antes de publicarlos, enlázalo de forma temporal y no lo commitees:

```bash
(cd ../sdk-nodejs-library && pnpm build)
pnpm add ../sdk-nodejs-library   # revertir package.json y pnpm-lock.yaml al terminar
```

## Cambios en la API

1. Actualiza y publica el SDK (ver su AGENTS.md) y sube aquí la versión de `@tikkedo/node`.
2. Ajusta `src/schemas.ts`; `pnpm typecheck` falla si un esquema acepta algo que el tipo del SDK no admite.
3. Si cambian los catálogos de la documentación: `pnpm sync-catalogs`.

## Reglas que no se deben romper

- Toda herramienta que cree o anule un documento fiscal exige `confirmar: true` y lo valida en el handler, no solo en la descripción.
- Las emisiones exigen `idempotencyKey`: un agente que repite la llamada no debe emitir dos veces.
- Las respuestas son cortas: lo esencial del documento y sus enlaces, no el objeto completo.

## Comandos

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```
