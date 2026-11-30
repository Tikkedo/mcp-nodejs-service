import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Tikkedo } from '@tikkedo/node';
import { createServer } from '../src/server.js';

export interface Call {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
}

type Route = (call: Call) => Response;

/** fetch falso: responde por `METHOD /ruta` y registra cada llamada. Nada sale a la red. */
export function fakeFetch(routes: Record<string, Route>) {
  const calls: Call[] = [];
  const fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const call: Call = {
      method: init.method ?? 'GET',
      url,
      headers: (init.headers ?? {}) as Record<string, string>,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const route = routes[`${call.method} ${url.pathname}`];
    return route ? route(call) : json(404, { error: 'NOT_FOUND', message: 'No existe' });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

export const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Cliente MCP conectado en memoria a un servidor que usa el fetch falso. */
export async function connect(routes: Record<string, Route>, apiKey = 'tk_test_abc', allowLiveWrites?: boolean) {
  const { fetch, calls } = fakeFetch(routes);
  const baseUrl = 'https://api.tikkedo.com';
  const config = { apiKey, baseUrl, environment: apiKey.startsWith('tk_live_') ? 'production' : 'sandbox', allowLiveWrites } as const;
  const server = createServer(config, new Tikkedo({ apiKey, baseUrl, fetch, maxRetries: 0 }));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, calls, close: () => client.close() };
}

export function text(result: unknown): string {
  const content = (result as { content: { type: string; text: string }[] }).content;
  return content.map((c) => c.text).join('\n');
}

export const DOC_ID = 'b1e4c0d2-5c7a-4f1e-9a43-2f6d8e1c7a90';
export const document = (overrides: Record<string, unknown> = {}) => ({
  id: DOC_ID,
  object: 'document',
  documentType: '01',
  number: 'F001-1',
  status: 'accepted',
  environment: 'sandbox',
  issuer: { ruc: '20123456789' },
  issueDate: '2026-11-27',
  currency: 'PEN',
  customer: { documentNumber: '20123456789', name: 'Comercial Andina SAC' },
  igv: { regime: 'general', rate: '18.00' },
  totals: { taxed: 100, exonerated: 0, unaffected: 0, igv: 18, discount: 0, charge: 0, total: 118 },
  amountInWords: 'CIENTO DIECIOCHO CON 00/100 SOLES',
  sunat: { endpoint: 'beta', code: '0', message: 'La Factura numero F001-1, ha sido aceptada', ruleFindings: [], validationErrors: [] },
  hash: 'abc=',
  links: { xml: `/v1/documents/${DOC_ID}/xml`, cdr: `/v1/documents/${DOC_ID}/cdr`, pdf: `/v1/documents/${DOC_ID}/pdf` },
  void: null,
  createdAt: '2026-11-27T10:00:00Z',
  updatedAt: '2026-11-27T10:00:02Z',
  ...overrides,
});
