import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Tikkedo } from '@tikkedo/node';
import { catalogs } from './catalogs.generated.js';
import type { Config } from './config.js';
import { registerTools } from './tools.js';
import { VERSION } from './version.js';

/**
 * Arma el servidor MCP con las herramientas y los catálogos SUNAT como recursos.
 * @param tikkedo Cliente ya construido; las pruebas pasan uno con `fetch` falso.
 */
export function createServer(config: Config, tikkedo: Tikkedo = new Tikkedo({ apiKey: config.apiKey || 'tk_test_sin_configurar', baseUrl: config.baseUrl })): McpServer {
  const environment =
    config.environment === 'production'
      ? 'PRODUCCIÓN (llave tk_live_): cada emisión es un documento fiscal real ante SUNAT.'
      : 'sandbox (llave tk_test_): los documentos van a la beta de SUNAT y no tienen valor fiscal.';
  const server = new McpServer(
    { name: 'tikkedo', title: 'Tikkedo', version: VERSION },
    {
      instructions:
        `Facturación electrónica SUNAT (Perú) con Tikkedo. Ambiente: ${environment} ` +
        'Antes de emitir o anular, muestra los datos al usuario y obtén su aprobación explícita; luego llama con confirmar: true. ' +
        'Usa una idempotencyKey que identifique la venta, y la misma si repites la llamada. ' +
        'Para completar los datos de un cliente con RUC usa consultar_ruc; para un ubigeo, buscar_ubigeo. Documentación: https://docs.tikkedo.com',
    },
  );
  registerTools(server, { tikkedo, baseUrl: config.baseUrl, writesAllowed: config.environment === 'sandbox' || config.allowLiveWrites === true, missingKey: !config.apiKey, live: config.environment === 'production' });
  for (const c of catalogs) {
    server.registerResource(
      c.slug,
      `tikkedo://catalogos/${c.slug}`,
      { title: c.title, description: c.description, mimeType: 'text/markdown' },
      (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: c.text }] }),
    );
  }
  return server;
}
