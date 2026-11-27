#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ConfigError, loadConfig } from './config.js';
import { createServer } from './server.js';

// stdout es el canal del protocolo MCP: todo mensaje para personas va por stderr.
try {
  const config = loadConfig();
  const server = createServer(config);
  await server.connect(new StdioServerTransport());
  console.error(`tikkedo-mcp listo (${config.environment}, ${config.baseUrl})`);
} catch (error) {
  console.error(error instanceof ConfigError ? `tikkedo-mcp: ${error.message}` : error);
  process.exit(1);
}
