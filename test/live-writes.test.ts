import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createHttpServer } from '../src/http.js';
import { createHandlers, registerTools } from '../src/tools.js';
import { connect, DOC_ID, document, fakeFetch, json, text } from './helpers.js';

const LOCKED = /no permite emitir ni anular con una llave tk_live_/;
const routes = { [`POST /v1/documents/${DOC_ID}/void`]: () => json(202, document()) };
const voidCall = { name: 'anular_comprobante', arguments: { id: DOC_ID, reason: 'Error en el RUC', confirmar: true } };

describe('candado de producción', () => {
  it('toda herramienta que escribe se niega sin llamar a la API, aunque llegue confirmar: true', async () => {
    const { calls, fetch } = fakeFetch({});
    const { Tikkedo } = await import('@tikkedo/node');
    const ctx = { tikkedo: new Tikkedo({ apiKey: 'tk_live_abc', fetch }), baseUrl: 'https://api.tikkedo.com', writesAllowed: false };
    // Las que escriben se leen del registro: una herramienta nueva sin candado hace fallar este test.
    const names: string[] = [];
    registerTools({ registerTool: (name: string, def: { annotations?: { readOnlyHint?: boolean } }) => { if (!def.annotations?.readOnlyHint) names.push(name); } } as never, ctx);
    expect(names).toHaveLength(6);
    const handlers = createHandlers(ctx) as unknown as Record<string, (args: object) => Promise<unknown>>;
    for (const name of names) expect(text(await handlers[name]!({ confirmar: true })), name).toMatch(LOCKED);
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['tk_live_ sin permiso', 'tk_live_abc', undefined, true],
    ['tk_live_ con permiso', 'tk_live_abc', true, false],
    ['tk_test_ sin permiso', 'tk_test_abc', undefined, false],
  ])('%s', async (_name, key, allow, locked) => {
    const session = await connect(routes, key, allow);
    const result = text(await session.client.callTool(voidCall));
    await session.close();
    if (locked) expect(result).toMatch(LOCKED);
    else expect(result).not.toMatch(LOCKED);
    expect(session.calls).toHaveLength(locked ? 0 : 1);
  });

  it('con permiso sigue exigiendo confirmar: true', async () => {
    const session = await connect(routes, 'tk_live_abc', true);
    await session.client.callTool({ ...voidCall, arguments: { ...voidCall.arguments, confirmar: false } });
    await session.close();
    expect(session.calls).toHaveLength(0);
  });

  it.each([[undefined, false], ['', false], ['1', false], ['TRUE', false], [' true', false], ['true', true]])('TIKKEDO_MCP_ALLOW_LIVE_WRITES=%s → %s', (value, expected) => {
    expect(loadConfig({ TIKKEDO_API_KEY: 'tk_live_x', TIKKEDO_MCP_ALLOW_LIVE_WRITES: value }).allowLiveWrites).toBe(expected);
  });

  it.each([[false, 'true', 0], [true, undefined, 0], [true, 'false', 0], [true, 'true', 1]])('HTTP: servidor %s y cabecera %s → %i llamadas', async (allowLiveWrites, header, expected) => {
    const api = fakeFetch(routes);
    const server = createHttpServer({ baseUrl: 'https://api.tikkedo.com', host: '127.0.0.1', allowLiveWrites, fetch: api.fetch });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const status = await new Promise<number>((done, fail) => {
      const req = request({
        host: '127.0.0.1', port: (server.address() as AddressInfo).port, path: '/mcp', method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer tk_live_abc', ...(header ? { 'x-tikkedo-allow-live-writes': header } : {}) },
      }, (res) => { res.resume(); res.on('end', () => done(res.statusCode!)); });
      req.on('error', fail);
      req.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: voidCall }));
    });
    await new Promise((done) => server.close(done));
    expect(status).toBe(200);
    expect(api.calls).toHaveLength(expected);
  });
});
