# Changelog

Todos los cambios relevantes de este paquete se documentan aquí. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el versionado, [SemVer](https://semver.org/lang/es/).

## [0.1.0] - 2026-11-27

### Añadido

- Servidor MCP por stdio (`tikkedo-mcp`) sobre `@tikkedo/node`, configurado con `TIKKEDO_API_KEY` y `TIKKEDO_BASE_URL`. No arranca sin llave.
- Herramientas `emitir_comprobante`, `consultar_comprobante`, `listar_comprobantes`, `anular_comprobante`, `emitir_guia_remision`, `consultar_guia`, `listar_series` y `estado_sunat`.
- `confirmar: true` obligatorio para emitir y anular, e `idempotencyKey` obligatoria para emitir.
- Catálogos SUNAT de la documentación como recursos `tikkedo://catalogos/*`.
