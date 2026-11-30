import { request as nodeRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHttpServer } from '../src/http.js';
import { DOC_ID, document, fakeFetch, json, text } from './helpers.js';

const api = fakeFetch({ [`GET /v1/documents/${DOC_ID}`]: () => json(200, document()) });
const server = createHttpServer({ baseUrl: 'https://api.tikkedo.com', host: '127.0.0.1', allowedOrigins: ['https://app.ejemplo.com'], fetch: api.fetch });
let base: string;

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const initialize = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } };
const post = (headers: Record<string, string>, body: unknown = initialize) =>
  fetch(`${base}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) });

async function connect(apiKey: string) {
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${apiKey}` } } }));
  return client;
}

describe('servidor HTTP', () => {
  it('GET /health responde sin llave', async () => {
    const r = await fetch(`${base}/health`);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ status: 'ok' });
  });

  it('responde 401 sin Authorization o con una llave de otro formato', async () => {
    const cases: Record<string, string>[] = [{}, { Authorization: 'Bearer secreto-123' }, { Authorization: 'tk_test_abc' }];
    for (const headers of cases) {
      const r = await post(headers);
      expect(r.status).toBe(401);
      expect(r.headers.get('www-authenticate')).toBe('Bearer');
      expect(await r.text()).not.toContain('secreto-123');
    }
    expect(api.calls).toHaveLength(0);
  });

  it('rechaza un Origin no permitido y un Host ajeno (DNS rebinding)', async () => {
    expect((await post({ Authorization: 'Bearer tk_test_a', Origin: 'https://malicioso.example' })).status).toBe(403);
    expect((await post({ Authorization: 'Bearer tk_test_a', Origin: 'https://app.ejemplo.com' })).status).toBe(200);
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = nodeRequest(`${base}/mcp`, { method: 'POST', headers: { Host: 'malicioso.example', Authorization: 'Bearer tk_test_a' } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject).end('{}');
    });
    expect(status).toBe(403);
  });

  it('solo acepta POST en /mcp y limita el tamaño del cuerpo', async () => {
    expect((await fetch(`${base}/mcp`, { headers: { Authorization: 'Bearer tk_test_a' } })).status).toBe(405);
    expect((await post({ Authorization: 'Bearer tk_test_a' }, { relleno: 'x'.repeat(2 * 1024 * 1024) })).status).toBe(413);
  });

  it('initialize y tools/list con llave', async () => {
    const client = await connect('tk_test_uno');
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(15);
    await client.close();
  });

  it('cada sesión llama a la API con la llave de su propia cabecera', async () => {
    const [uno, dos] = await Promise.all([connect('tk_test_uno'), connect('tk_live_dos')]);
    const before = api.calls.length;
    const r1 = await uno.callTool({ name: 'consultar_comprobante', arguments: { id: DOC_ID } });
    const r2 = await dos.callTool({ name: 'consultar_comprobante', arguments: { id: DOC_ID } });
    expect(text(r1)).toMatch(/F001-1/);
    expect(r2.isError).toBeFalsy();
    expect(api.calls.slice(before).map((c) => c.headers.Authorization)).toEqual(['Bearer tk_test_uno', 'Bearer tk_live_dos']);
    await Promise.all([uno.close(), dos.close()]);
  });
});
