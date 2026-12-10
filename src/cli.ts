#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { parseArgs } from 'node:util';
import { ConfigError, loadAllowLiveWrites, loadBaseUrl, loadConfig } from './config.js';
import { createHttpServer } from './http.js';
import { createServer } from './server.js';
import { VERSION } from './version.js';

const HELP = `Uso: tikkedo-mcp [opciones]

Servidor MCP de Tikkedo (facturación electrónica SUNAT). Sin opciones, habla MCP por stdio.

Opciones:
  --http          Servidor remoto (Streamable HTTP, POST /mcp); cada petición trae su llave en Authorization
  --host <host>   Interfaz del modo HTTP (por defecto 127.0.0.1)
  --port <puerto> Puerto del modo HTTP (por defecto PORT o 8094)
  -h, --help      Muestra esta ayuda
  -v, --version   Muestra la versión

Variables de entorno:
  TIKKEDO_API_KEY                Llave tk_test_ o tk_live_ (modo stdio)
  TIKKEDO_BASE_URL               URL de la API (por defecto https://api.tikkedo.com)
  TIKKEDO_MCP_ALLOW_LIVE_WRITES  true para permitir emitir y anular con una llave tk_live_
  TIKKEDO_MCP_ALLOWED_ORIGINS    Orígenes permitidos en modo HTTP, separados por comas

Documentación: https://docs.tikkedo.com/integrations/mcp/`;

// stdout es el canal del protocolo MCP: todo mensaje para personas va por stderr (salvo --help y --version, que no lo abren).
try {
  const { values } = parseArgs({
    options: {
      http: { type: 'boolean' }, port: { type: 'string' }, host: { type: 'string' },
      help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help) {
    console.log(HELP);
  } else if (values.version) {
    console.log(VERSION);
  } else if (values.http) {
    // En modo HTTP cada petición trae su llave en Authorization; TIKKEDO_API_KEY no se usa.
    const baseUrl = loadBaseUrl();
    const host = values.host ?? '127.0.0.1';
    const port = Number(values.port ?? process.env.PORT ?? 8094);
    const allowedOrigins = process.env.TIKKEDO_MCP_ALLOWED_ORIGINS?.split(',').map((o) => o.trim()).filter(Boolean);
    createHttpServer({ baseUrl, host, allowedOrigins, allowLiveWrites: loadAllowLiveWrites() }).listen(port, host, () => {
      console.error(`tikkedo-mcp listo en http://${host}:${port}/mcp (${baseUrl})`);
    });
  } else {
    const config = loadConfig();
    const server = createServer(config);
    await server.connect(new StdioServerTransport());
    console.error(`tikkedo-mcp listo (${config.apiKey ? config.environment : 'sin TIKKEDO_API_KEY: solo lista herramientas'}, ${config.baseUrl})`);
  }
} catch (error) {
  const unknownOption = (error as { code?: string }).code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' || (error as { code?: string }).code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL';
  console.error(error instanceof ConfigError ? `tikkedo-mcp: ${error.message}`
    : unknownOption ? `tikkedo-mcp: ${(error as Error).message}\nUsa tikkedo-mcp --help para ver las opciones.` : error);
  process.exit(1);
}
