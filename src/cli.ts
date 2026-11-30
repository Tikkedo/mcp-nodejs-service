#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { parseArgs } from 'node:util';
import { ConfigError, loadAllowLiveWrites, loadBaseUrl, loadConfig } from './config.js';
import { createHttpServer } from './http.js';
import { createServer } from './server.js';

// stdout es el canal del protocolo MCP: todo mensaje para personas va por stderr.
try {
  const { values } = parseArgs({
    options: { http: { type: 'boolean' }, port: { type: 'string' }, host: { type: 'string' } },
  });
  if (values.http) {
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
  console.error(error instanceof ConfigError ? `tikkedo-mcp: ${error.message}` : error);
  process.exit(1);
}
