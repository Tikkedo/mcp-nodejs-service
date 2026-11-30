import { once } from 'node:events';
import { createServer as createHttp } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import { ConfigError, VERSION, loadConfig } from '../src/index.js';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const tsx = ['--import', 'tsx', cli];

describe('loadConfig', () => {
  it('sin TIKKEDO_API_KEY (o en blanco) arranca sin llave', () => {
    for (const env of [{}, { TIKKEDO_API_KEY: '  ' }]) expect(loadConfig(env)).toMatchObject({ apiKey: '', allowLiveWrites: false });
  });

  it('rechaza llaves con otro formato sin mostrarlas', () => {
    const error = (() => {
      try {
        loadConfig({ TIKKEDO_API_KEY: 'secreto-123' });
      } catch (e) {
        return e as Error;
      }
    })();
    expect(error).toBeInstanceOf(ConfigError);
    expect(error!.message).not.toContain('secreto-123');
  });

  it('detecta el ambiente y la URL', () => {
    expect(loadConfig({ TIKKEDO_API_KEY: 'tk_test_x' })).toEqual({ apiKey: 'tk_test_x', baseUrl: 'https://api.tikkedo.com', environment: 'sandbox', allowLiveWrites: false });
    expect(loadConfig({ TIKKEDO_API_KEY: 'tk_live_x', TIKKEDO_BASE_URL: 'http://localhost:8090' })).toMatchObject({ baseUrl: 'http://localhost:8090', environment: 'production' });
    expect(() => loadConfig({ TIKKEDO_API_KEY: 'tk_test_x', TIKKEDO_BASE_URL: 'no es url' })).toThrow(/TIKKEDO_BASE_URL/);
  });

  it('VERSION coincide con package.json', () => {
    expect(VERSION).toBe(pkg.version);
  });
});

describe('cli', () => {
  it('sin llave lista las 16 herramientas, pero ninguna llama a la API', async () => {
    const hits: string[] = [];
    const api = createHttp((req, res) => { hits.push(req.url ?? ''); res.end('{}'); }).listen(0, '127.0.0.1');
    await once(api, 'listening');
    const baseUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: tsx, env: { PATH: process.env.PATH ?? '', TIKKEDO_BASE_URL: baseUrl }, stderr: 'pipe' }));
    expect((await client.listTools()).tools).toHaveLength(16);
    for (const [name, args] of [['consultar_ruc', { ruc: '20100047218' }], ['estado_sunat', {}], ['anular_comprobante', { id: '00000000-0000-4000-8000-000000000000', reason: 'Error', confirmar: true }]] as const) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, name).toBe(true);
      expect(JSON.stringify(result.content), name).toContain('Falta TIKKEDO_API_KEY');
    }
    expect(hits).toEqual([]);
    await client.close();
    api.close();
  }, 20_000);

  it('con llave responde por stdio y no escribe la llave en stderr', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: tsx,
      env: { PATH: process.env.PATH ?? '', TIKKEDO_API_KEY: 'tk_test_supersecreta' },
      stderr: 'pipe',
    });
    let stderr = '';
    transport.stderr?.on('data', (c: Buffer) => (stderr += c.toString()));
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(transport);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(16);
    await client.close();
    expect(stderr).toMatch(/tikkedo-mcp listo \(sandbox/);
    expect(stderr).not.toContain('supersecreta');
  }, 20_000);
});
