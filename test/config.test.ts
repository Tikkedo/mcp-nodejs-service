import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import { ConfigError, VERSION, loadConfig } from '../src/index.js';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const tsx = ['--import', 'tsx', cli];

describe('loadConfig', () => {
  it('exige TIKKEDO_API_KEY', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ TIKKEDO_API_KEY: '  ' })).toThrow(/Falta TIKKEDO_API_KEY/);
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
  it('sin llave sale con código 1 y un mensaje claro en stderr', () => {
    const env = { ...process.env };
    delete env.TIKKEDO_API_KEY;
    const r = spawnSync(process.execPath, tsx, { env, encoding: 'utf8', timeout: 15_000 });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/Falta TIKKEDO_API_KEY/);
    expect(r.stdout).toBe('');
  });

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
    expect(tools).toHaveLength(15);
    await client.close();
    expect(stderr).toMatch(/tikkedo-mcp listo \(sandbox/);
    expect(stderr).not.toContain('supersecreta');
  }, 20_000);
});
