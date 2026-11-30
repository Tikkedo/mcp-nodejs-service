import { webcrypto } from 'node:crypto';
import { createServer as createNodeServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Tikkedo } from '@tikkedo/node';
import { environmentOf, isApiKey } from './config.js';
import { createServer } from './server.js';
import { VERSION } from './version.js';

// El transporte HTTP del SDK usa `crypto` global, que Node 18 no expone (engines: >=18).
globalThis.crypto ??= webcrypto as Crypto;

export interface HttpOptions {
  baseUrl: string;
  /** Interfaz donde se escucha. En loopback se exige un Host local (protección contra DNS rebinding). */
  host: string;
  /** Orígenes de navegador aceptados en la cabecera Origin. Los clientes nativos no la envían. */
  allowedOrigins?: string[];
  /** El operador permite emitir y anular con llaves `tk_live_`. Además, cada cliente debe pedirlo con la cabecera LIVE_WRITES_HEADER. */
  allowLiveWrites?: boolean;
  /** fetch para llamar a la API de Tikkedo; las pruebas pasan uno falso. */
  fetch?: typeof fetch;
}

/** La pone la persona en la configuración de su cliente MCP: el modelo no controla las cabeceras. */
const LIVE_WRITES_HEADER = 'x-tikkedo-allow-live-writes';
const MAX_BODY_BYTES = 1024 * 1024;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function hostnameOf(value: string): string | undefined {
  try {
    return new URL(value.includes('://') ? value : `http://${value}`).hostname;
  } catch {
    return undefined;
  }
}

function reply(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(body));
}

const rpcError = (message: string) => ({ jsonrpc: '2.0', error: { code: -32000, message }, id: null });

/**
 * Servidor HTTP con el transporte Streamable HTTP de MCP en `/mcp` y `GET /health`.
 * Es sin estado: cada petición arma su propio servidor MCP con la llave de su cabecera
 * `Authorization`, de modo que una llave nunca se usa fuera de la petición que la trajo.
 * La llave no se guarda ni se registra.
 */
export function createHttpServer(options: HttpOptions): Server {
  const loopback = LOOPBACK.has(options.host);
  const allowedOrigins = new Set(options.allowedOrigins ?? []);

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (path === '/health' && req.method === 'GET') return reply(res, 200, { status: 'ok', version: VERSION });
    if (path !== '/mcp') return reply(res, 404, { error: 'NOT_FOUND' });

    // La especificación de Streamable HTTP exige validar Origin; en loopback también Host, contra DNS rebinding.
    const hostname = hostnameOf(req.headers.host ?? '');
    if (loopback && (!hostname || !LOOPBACK.has(hostname))) return reply(res, 403, rpcError('Host no permitido.'));
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin) && !(loopback && LOOPBACK.has(hostnameOf(origin) ?? ''))) {
      return reply(res, 403, rpcError('Origin no permitido.'));
    }

    // Sin estado no hay flujo SSE de servidor ni sesiones que cerrar: solo POST.
    if (req.method !== 'POST') return reply(res, 405, rpcError('Método no permitido.'), { Allow: 'POST' });

    const apiKey = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!apiKey || !isApiKey(apiKey)) {
      return reply(res, 401, rpcError('Falta la cabecera Authorization: Bearer tk_test_… o tk_live_….'), { 'WWW-Authenticate': 'Bearer' });
    }

    // Los dos permisos: un servidor compartido no debe abrir las emisiones reales de todos sus clientes.
    const allowLiveWrites = options.allowLiveWrites === true && req.headers[LIVE_WRITES_HEADER] === 'true';
    const config = { apiKey, baseUrl: options.baseUrl, environment: environmentOf(apiKey), allowLiveWrites };
    const server = createServer(config, new Tikkedo({ apiKey, baseUrl: options.baseUrl, fetch: options.fetch }));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: MAX_BODY_BYTES });
    res.on('close', () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res);
  }

  const http = createNodeServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      console.error('tikkedo-mcp: error al atender la petición:', error instanceof Error ? error.message : error);
      if (!res.headersSent) reply(res, 500, rpcError('Error interno del servidor.'));
      else res.end();
    });
  });
  http.headersTimeout = 10_000;
  http.requestTimeout = 30_000;
  // Inactividad del socket: por encima del timeout del SDK (60 s) para no cortar una emisión en curso.
  http.setTimeout(90_000);
  return http;
}
