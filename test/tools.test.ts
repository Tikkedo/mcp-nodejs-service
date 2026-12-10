import { afterEach, describe, expect, it } from 'vitest';
import { DOC_ID, connect, document, json, text } from './helpers.js';

const GUIA_ID = 'c2f5d1e3-6d8b-4a2f-8b54-3a7e9f2d8b01';
const factura = {
  documentType: '01',
  series: 'F001',
  customer: { documentType: '6', documentNumber: '20123456789', name: 'Comercial Andina SAC' },
  items: [{ description: 'Servicio de soporte', quantity: 1, unitPrice: 118, taxCode: '10' }],
};
const guia = {
  despatchType: '09',
  series: 'T001',
  recipient: { documentType: '6', documentNumber: '20123456789', name: 'Comercial Andina SAC' },
  transfer: { reasonCode: '01', mode: '01', startDate: '2026-11-28', grossWeight: 120.5, origin: { ubigeo: '150101', address: 'Av. Argentina 1450, Lima' }, destination: { ubigeo: '040101', address: 'Calle Mercaderes 210, Arequipa' } },
  carrier: { ruc: '20456789012', name: 'Transportes del Sur SAC' },
  items: [{ description: 'Caja de café', quantity: 6, unitCode: 'BX' }],
};
const despatch = {
  id: GUIA_ID, object: 'despatch', despatchType: '09', number: 'T001-42', status: 'validated', environment: 'sandbox',
  issuer: { ruc: '20123456789' }, issueDate: '2026-11-27', recipient: { documentNumber: '20123456789', name: 'Comercial Andina SAC' },
  transfer: { reasonCode: '01', mode: '01', startDate: '2026-11-28' },
  sunat: { code: null, message: null, ticket: null, validationErrors: [], ruleFindings: [] }, hash: null,
  links: { xml: `/v1/despatches/${GUIA_ID}/xml`, cdr: `/v1/despatches/${GUIA_ID}/cdr`, pdf: `/v1/despatches/${GUIA_ID}/pdf` },
  createdAt: '2026-11-27T10:00:00Z', updatedAt: '2026-11-27T10:00:00Z',
};

let session: Awaited<ReturnType<typeof connect>>;
afterEach(() => session?.close());

describe('herramientas', () => {
  it('expone las 16 herramientas con descripciones en español y avisos de seguridad', async () => {
    session = await connect({});
    const { tools } = await session.client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['anular_comprobante', 'buscar_ubigeo', 'cancelar_reversion', 'consultar_comprobante', 'consultar_guia', 'consultar_percepcion', 'consultar_retencion', 'consultar_ruc', 'emitir_comprobante', 'emitir_guia_remision', 'emitir_percepcion', 'emitir_retencion', 'estado_sunat', 'listar_comprobantes', 'listar_series', 'tipo_de_cambio'].sort(),
    );
    for (const name of ['emitir_comprobante', 'emitir_guia_remision', 'emitir_retencion', 'emitir_percepcion', 'anular_comprobante', 'cancelar_reversion']) {
      const tool = tools.find((t) => t.name === name)!;
      expect(tool.description).toMatch(/confirmar: true/);
      expect(tool.description).toMatch(/tk_live_/);
      expect(tool.inputSchema.required).toContain('confirmar');
    }
    expect(tools.find((t) => t.name === 'emitir_comprobante')!.inputSchema.required).toContain('idempotencyKey');
    expect(tools.find((t) => t.name === 'listar_comprobantes')!.annotations?.readOnlyHint).toBe(true);
    for (const name of ['consultar_ruc', 'tipo_de_cambio', 'buscar_ubigeo']) {
      const tool = tools.find((t) => t.name === name)!;
      expect(tool.annotations?.readOnlyHint).toBe(true);
      expect(tool.inputSchema.properties).not.toHaveProperty('confirmar');
    }
  });

  it('consultas: RUC, tipo de cambio y ubigeo, sin confirmar', async () => {
    session = await connect({
      'POST /v1/lookups/ruc': () => json(200, { object: 'ruc', ruc: '20100047218', name: 'BANCO DE CREDITO DEL PERU', taxpayerStatus: 'ACTIVO', domicileCondition: 'HABIDO', address: null, ubigeo: '150114', district: null, province: null, department: null, padronDate: '2026-11-26' }),
      'GET /v1/exchange-rate': () => json(200, { object: 'exchange_rate', date: '2026-11-22', buy: '3.470', sell: '3.484', currency: 'USD', publishedDate: '2026-11-21', source: 'sunat' }),
      'GET /v1/lookups/ubigeos': () => json(200, { object: 'list', data: [{ code: '150116', department: 'LIMA', province: 'LIMA', district: 'LINCE' }] }),
    });
    const ruc = await session.client.callTool({ name: 'consultar_ruc', arguments: { ruc: '20100047218' } });
    expect(text(ruc)).toMatch(/^BANCO DE CREDITO DEL PERU \(RUC 20100047218\): ACTIVO y HABIDO\./);
    const tc = await session.client.callTool({ name: 'tipo_de_cambio', arguments: { date: '2026-11-22' } });
    expect(text(tc)).toMatch(/^Tipo de cambio del dólar para 2026-11-22 \(sin publicación ese día; se usa la del 2026-11-21\): compra 3.470, venta 3.484\./);
    const ubigeo = await session.client.callTool({ name: 'buscar_ubigeo', arguments: { q: 'lince' } });
    expect(text(ubigeo)).toMatch(/^1 ubigeo: 150116 LINCE, LIMA, LIMA\./);
    expect(session.calls.map((c) => c.body)).toContainEqual({ ruc: '20100047218' });
  });

  it('consultar_ruc: el error del padrón llega con su código', async () => {
    session = await connect({ 'POST /v1/lookups/ruc': () => json(404, { error: 'RUC_NOT_FOUND', message: 'El RUC no figura en el padrón', requestId: 'req_1' }) });
    const r = await session.client.callTool({ name: 'consultar_ruc', arguments: { ruc: '20000000001' } });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('Error 404 RUC_NOT_FOUND: El RUC no figura en el padrón');
    const bad = await session.client.callTool({ name: 'consultar_ruc', arguments: { ruc: '123' } });
    expect(bad.isError).toBe(true);
  });

  it('emitir_comprobante sin confirmar: true no llama a la API', async () => {
    session = await connect({ 'POST /v1/documents': () => json(201, document()) });
    const r = await session.client.callTool({ name: 'emitir_comprobante', arguments: { ...factura, idempotencyKey: 'pedido-1', confirmar: false } });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/confirmar: true/);
    expect(session.calls).toHaveLength(0);
  });

  it('emitir_comprobante: descuentos, recargo y reference.lines llegan tal cual y el titular los explica', async () => {
    const totals = { taxed: 256.5, exonerated: 47.5, unaffected: 0, igv: 46.17, discount: 46, charge: 30.4, total: 380.57 };
    session = await connect({ 'POST /v1/documents': () => json(201, document({ totals })) });
    const body = { ...factura, items: [{ ...factura.items[0], discount: { percent: 10 } }, { description: 'Polo', quantity: 2, unitPrice: 11.8, taxCode: '15' }], discount: { amount: '20.00' }, detraction: { code: '037', percent: 12 }, consumptionCharge: { percent: 10 } };
    const r = await session.client.callTool({ name: 'emitir_comprobante', arguments: { ...body, idempotencyKey: 'p-1', confirmar: true } });
    expect(text(r).split('\n')[0]).toBe('Factura F001-1: accepted. Descuentos por PEN 46.00 sin IGV, ya restados de las bases. Incluye recargo al consumo de PEN 30.40, que no lleva IGV.');
    expect(session.calls[0]!.body).toEqual(body);
    const { items: _items, ...header } = factura;
    const note = { ...header, documentType: '07', series: 'FC01', reasonCode: '07', reference: { documentType: '01', number: 'F001-1', lines: [{ line: 1, quantity: 1 }] } };
    await session.client.callTool({ name: 'emitir_comprobante', arguments: { ...note, idempotencyKey: 'n-1', confirmar: true } });
    expect(session.calls[1]!.body).toEqual(note);
    const typo = await session.client.callTool({ name: 'emitir_comprobante', arguments: { ...factura, discount: { porcentaje: 5 }, idempotencyKey: 'p-2', confirmar: true } });
    expect(typo.isError).toBe(true);
    expect(session.calls).toHaveLength(2);
  });

  it.each([['retencion', 'retentions', 'retention', 'R001-1'], ['percepcion', 'perceptions', 'perception', 'P001-1']])('cancelar_reversion de una %s: exige confirmar, llama a su recurso y explica el 409', async (tipo, path, object, number) => {
    const agent = { ...document(), object, number, supplier: { documentNumber: '20123456789', name: 'X' }, customer: { documentNumber: '20123456789', name: 'X' }, regime: { code: '01', rate: '3.00' }, totals: {}, void: null };
    session = await connect({ [`POST /v1/${path}/${DOC_ID}/void/cancel`]: () => json(200, agent) });
    const call = (confirmar: boolean) => session.client.callTool({ name: 'cancelar_reversion', arguments: { tipo, id: DOC_ID, confirmar } });
    expect((await call(false)).isError).toBe(true);
    expect(session.calls).toHaveLength(0);
    expect(text(await call(true))).toMatch(new RegExp(`^Reversión cancelada: ${number} sigue vigente`));
    expect(session.calls).toHaveLength(1);
    await session.close();
    session = await connect({ [`POST /v1/${path}/${DOC_ID}/void/cancel`]: () => json(409, { error: 'VOID_ALREADY_SENT', message: 'La reversión ya se envió a SUNAT: no se puede cancelar' }) });
    const sent = await call(true);
    expect(sent.isError).toBe(true);
    expect(text(sent)).toContain('Error 409 VOID_ALREADY_SENT');
  });

  it('un comprobante sin ajustes ni simulación mantiene el titular de siempre, y uno solo con descuento no menciona el recargo', async () => {
    session = await connect({ 'POST /v1/documents': () => json(201, document()) });
    const r = await session.client.callTool({ name: 'emitir_comprobante', arguments: { ...factura, idempotencyKey: 'p-1', confirmar: true } });
    expect(text(r).split('\n')[0]).toBe('Factura F001-1: accepted.');
    await session.close();
    session = await connect({ 'POST /v1/documents': () => json(201, document({ totals: { taxed: 90, exonerated: 0, unaffected: 0, igv: 16.2, discount: 10, charge: 0, total: 106.2 } })) });
    const d = await session.client.callTool({ name: 'emitir_comprobante', arguments: { ...factura, idempotencyKey: 'p-2', confirmar: true } });
    expect(text(d).split('\n')[0]).toBe('Factura F001-1: accepted. Descuentos por PEN 10.00 sin IGV, ya restados de las bases.');
  });

  it('simulate: solo con tk_test_; con tk_live_ se niega sin llamar a la API, aun con el permiso de producción', async () => {
    const args = { ...factura, simulate: 'rejected', idempotencyKey: 's-1', confirmar: true };
    session = await connect({ 'POST /v1/documents': () => json(201, document({ status: 'rejected', simulation: 'rejected' })) });
    const ok = text(await session.client.callTool({ name: 'emitir_comprobante', arguments: args }));
    expect(ok).toContain('SIMULADO: no se envió a SUNAT.');
    expect(session.calls[0]!.body).toMatchObject({ simulate: 'rejected' });
    await session.close();
    session = await connect({ 'POST /v1/documents': () => json(201, document()) }, 'tk_live_abc', true);
    const live = await session.client.callTool({ name: 'emitir_comprobante', arguments: args });
    expect(live.isError).toBe(true);
    expect(text(live)).toMatch(/simulate solo existe en sandbox/);
    expect(session.calls).toHaveLength(0);
  });

  it('consultar_comprobante devuelve las líneas numeradas; listar_series, tipo y establecimiento', async () => {
    const items = [{ line: 1, description: 'Menú', quantity: '3', unitCode: 'NIU', unitValue: '100', taxCode: '10', discount: '30.00' }];
    session = await connect({
      [`GET /v1/documents/${DOC_ID}`]: () => json(200, document({ items })),
      'GET /v1/series': () => json(200, { data: [{ series: 'F001', lastNumber: 7, documentType: '01', establishmentCode: '0001' }] }),
    });
    const data = (r: unknown) => JSON.parse(text(r).slice(text(r).indexOf('{')));
    expect(data(await session.client.callTool({ name: 'consultar_comprobante', arguments: { id: DOC_ID } })).lineas).toEqual([{ linea: 1, descripcion: 'Menú', cantidad: '3', descuentoSinIgv: '30.00' }]);
    expect(data(await session.client.callTool({ name: 'listar_series', arguments: { issuerRuc: '20123456789' } })).series).toEqual([{ serie: 'F001', ultimoNumero: 7, siguiente: 8, tipo: '01', establecimiento: '0001' }]);
  });

  it('emitir_comprobante envía el cuerpo sin los campos del MCP y la Idempotency-Key', async () => {
    session = await connect({ 'POST /v1/documents': () => json(201, document()) });
    const r = await session.client.callTool({ name: 'emitir_comprobante', arguments: { ...factura, idempotencyKey: 'pedido-1042', confirmar: true } });
    expect(r.isError).toBeFalsy();
    expect(text(r)).toMatch(/^Factura F001-1: accepted\./);
    expect(text(r)).toContain(`https://api.tikkedo.com/v1/documents/${DOC_ID}/pdf`);
    const [call] = session.calls;
    expect(call!.headers['Idempotency-Key']).toBe('pedido-1042');
    expect(call!.body).toEqual(factura);
  });

  it('emitir_comprobante pasa customer.email a la API', async () => {
    session = await connect({ 'POST /v1/documents': () => json(201, document()) });
    const customer = { ...factura.customer, email: 'compras@andina.pe' };
    const r = await session.client.callTool({ name: 'emitir_comprobante', arguments: { ...factura, customer, idempotencyKey: 'pedido-1043', confirmar: true } });
    expect(r.isError).toBeFalsy();
    expect(session.calls[0]!.body).toEqual({ ...factura, customer });
  });

  it('valida el esquema antes de llamar a la API', async () => {
    session = await connect({});
    const bad = [
      { name: 'emitir_comprobante', arguments: { ...factura, series: 'X001', idempotencyKey: 'k', confirmar: true } },
      { name: 'emitir_comprobante', arguments: { ...factura, confirmar: true } },
      { name: 'emitir_comprobante', arguments: { ...factura, customer: { ...factura.customer, email: 'no-es-correo' }, idempotencyKey: 'k', confirmar: true } },
      { name: 'emitir_comprobante', arguments: { ...factura, idempotencyKey: 'con espacio', confirmar: true } },
      { name: 'listar_comprobantes', arguments: { limit: 51 } },
      { name: 'consultar_comprobante', arguments: { id: 'F001-1' } },
      { name: 'anular_comprobante', arguments: { id: DOC_ID, reason: 'no', confirmar: true } },
      { name: 'listar_series', arguments: { issuerRuc: '123' } },
    ];
    for (const call of bad) {
      const r = await session.client.callTool(call);
      expect(r.isError, JSON.stringify(call.arguments)).toBe(true);
    }
    expect(session.calls).toHaveLength(0);
  });

  it('los errores de la API llegan con código y campos', async () => {
    session = await connect({
      'POST /v1/documents': () =>
        json(422, { error: 'VALIDATION_ERROR', message: 'La solicitud tiene datos inválidos', details: [{ field: 'customer.documentNumber', message: 'RUC inválido' }], requestId: 'req_abc' }),
    });
    const r = await session.client.callTool({ name: 'emitir_comprobante', arguments: { ...factura, idempotencyKey: 'k', confirmar: true } });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('Error 422 VALIDATION_ERROR: La solicitud tiene datos inválidos');
    expect(text(r)).toContain('- customer.documentNumber: RUC inválido');
    expect(text(r)).toContain('requestId: req_abc');
  });

  it('consultar_comprobante resume el comprobante', async () => {
    session = await connect({ [`GET /v1/documents/${DOC_ID}`]: () => json(200, document({ status: 'pending' })) });
    const r = await session.client.callTool({ name: 'consultar_comprobante', arguments: { id: DOC_ID } });
    expect(text(r)).toMatch(/pending\. SUNAT aún no responde/);
    const data = JSON.parse(text(r).split('\n\n')[1]!);
    expect(data).toMatchObject({ numero: 'F001-1', estado: 'pending', totales: { total: 118 }, baja: null });
    expect(data.hash).toBeUndefined();
  });

  it('listar_comprobantes usa limit 10 por defecto y pasa los filtros', async () => {
    session = await connect({ 'GET /v1/documents': () => json(200, { object: 'list', data: [document()], hasMore: true, nextCursor: DOC_ID }) });
    const r = await session.client.callTool({ name: 'listar_comprobantes', arguments: { status: 'accepted', documentType: '01,03' } });
    const q = session.calls[0]!.url.searchParams;
    expect(q.get('limit')).toBe('10');
    expect(q.get('status')).toBe('accepted');
    expect(q.get('documentType')).toBe('01,03');
    expect(text(r)).toContain(`startingAfter=${DOC_ID}`);
  });

  it('anular_comprobante exige confirmar y envía reason', async () => {
    const voided = document({ void: { status: 'requested', reason: 'Error en el RUC', requestedBy: 'API · MCP', requestedAt: '2026-11-27T11:00:00Z', sunatMessage: null } });
    session = await connect({ [`POST /v1/documents/${DOC_ID}/void`]: () => json(202, voided) });
    const denied = await session.client.callTool({ name: 'anular_comprobante', arguments: { id: DOC_ID, reason: 'Error en el RUC', confirmar: false } });
    expect(denied.isError).toBe(true);
    expect(session.calls).toHaveLength(0);
    const r = await session.client.callTool({ name: 'anular_comprobante', arguments: { id: DOC_ID, reason: '  Error en el RUC  ', confirmar: true } });
    expect(text(r)).toMatch(/Baja pedida para F001-1 \(requested\)/);
    expect(session.calls[0]!.body).toEqual({ reason: 'Error en el RUC' });
  });

  it('emitir_guia_remision y consultar_guia', async () => {
    session = await connect({
      'POST /v1/despatches': () => json(201, despatch),
      [`GET /v1/despatches/${GUIA_ID}`]: () => json(200, despatch),
    });
    const denied = await session.client.callTool({ name: 'emitir_guia_remision', arguments: { ...guia, idempotencyKey: 'g-1', confirmar: false } });
    expect(denied.isError).toBe(true);
    const r = await session.client.callTool({ name: 'emitir_guia_remision', arguments: { ...guia, idempotencyKey: 'g-1', confirmar: true } });
    expect(text(r)).toMatch(/^Guía remitente T001-42: validated\./);
    expect(session.calls[0]!.body).toEqual(guia);
    expect(session.calls[0]!.headers['Idempotency-Key']).toBe('g-1');
    const got = await session.client.callTool({ name: 'consultar_guia', arguments: { id: GUIA_ID } });
    expect(text(got)).toContain('T001-42');
  });

  it.each([
    ['retencion', 'retentions', 'R001', { supplier: { documentType: '6', documentNumber: '20123456789', name: 'Comercial Andina SAC' } }, '01', 'F001-128', { retained: 35.4, paid: 1144.6 }],
    ['percepcion', 'perceptions', 'P001', { customer: { documentType: '1', documentNumber: '45678912', name: 'Juan Pérez' } }, '03', 'B001-9', { perceived: 23.6, collected: 1203.6 }],
  ])('emitir_%s y consultar_%s', async (tool, path, series, party, documentType, number, totals) => {
    const body = { series, ...party, items: [{ documentType, number, issueDate: '2026-11-27', total: '1180.00', payment: { number: 1, amount: '1180.00', date: '2026-11-27' } }] };
    const created = {
      id: GUIA_ID, object: path.slice(0, -1), number: `${series}-1`, status: 'pending', environment: 'sandbox', issuer: { ruc: '20000000001' }, issueDate: '2026-11-27',
      ...party, regime: { code: '01', rate: '3.00' }, totals, sunat: despatch.sunat, void: null, links: { xml: `/v1/${path}/${GUIA_ID}/xml`, cdr: '', pdf: '' },
    };
    session = await connect({ [`POST /v1/${path}`]: () => json(202, created), [`GET /v1/${path}/${GUIA_ID}`]: () => json(200, created) });
    const emit = (extra: object) => session.client.callTool({ name: `emitir_${tool}`, arguments: { ...body, idempotencyKey: 'pago-1', confirmar: true, ...extra } });
    // Nada de esto llega a la API: sin confirmar, sin llave, serie ajena, campo desconocido en la línea, importe no numérico.
    for (const bad of [{ confirmar: false }, { idempotencyKey: undefined }, { series: 'F001' }, { items: [{ ...body.items[0], retained: 1 }] }, { items: [{ ...body.items[0], total: 'abc' }] }]) {
      expect((await emit(bad)).isError, JSON.stringify(bad)).toBe(true);
    }
    expect(session.calls).toHaveLength(0);
    const r = await emit({});
    expect(text(r)).toContain(`${series}-1: pending.`);
    expect(JSON.parse(text(r).split('\n\n')[1]!)).toMatchObject({ totales: totals, reversion: null, ...(tool === 'retencion' ? { proveedor: {} } : { cliente: {} }) });
    expect(session.calls[0]!.body).toEqual(body);
    expect(session.calls[0]!.headers['Idempotency-Key']).toBe('pago-1');
    const got = await session.client.callTool({ name: `consultar_${tool}`, arguments: { id: GUIA_ID } });
    expect(text(got)).toContain(`${series}-1`);
  });

  it('listar_series calcula el siguiente número', async () => {
    session = await connect({ 'GET /v1/series': () => json(200, { data: [{ series: 'F001', lastNumber: 41 }] }) });
    const r = await session.client.callTool({ name: 'listar_series', arguments: { issuerRuc: '20123456789' } });
    expect(JSON.parse(text(r).split('\n\n')[1]!)).toEqual({ series: [{ serie: 'F001', ultimoNumero: 41, siguiente: 42 }] });
  });

  it('estado_sunat resume servicios e incidentes abiertos', async () => {
    session = await connect({
      'GET /status/v1/summary': () =>
        json(200, {
          services: [
            { id: 'sunat-bill', name: 'Emisión', state: 'ok', uptime90d: 99.9, p95Ms24h: 800, lastCheckAt: null, days: [] },
            { id: 'sunat-beta', name: 'Beta', state: 'down', uptime90d: 97, p95Ms24h: null, lastCheckAt: null, days: [] },
          ],
          lastCheckAt: '2026-11-27T10:00:00Z',
          incidents: [
            { serviceName: 'Beta', kind: 'down', startedAt: '2026-11-27T09:00:00Z', resolvedAt: null },
            { serviceName: 'Emisión', kind: 'slow', startedAt: '2026-11-20T09:00:00Z', resolvedAt: '2026-11-20T09:30:00Z' },
          ],
        }),
    });
    const r = await session.client.callTool({ name: 'estado_sunat', arguments: {} });
    expect(text(r)).toMatch(/^Servicios con problemas: Beta: down\. Incidentes abiertos: 1\./);
  });
});

describe('recursos', () => {
  it('publica los catálogos SUNAT', async () => {
    session = await connect({});
    const { resources } = await session.client.listResources();
    expect(resources.map((r) => r.uri)).toContain('tikkedo://catalogs/igv-affectation');
    const read = await session.client.readResource({ uri: 'tikkedo://catalogs/igv-affectation' });
    const content = read.contents[0] as { text: string; mimeType: string };
    expect(content.mimeType).toBe('text/markdown');
    expect(content.text).toMatch(/^# Afectación del IGV/);
    expect(content.text).not.toMatch(/\]\(\//);
  });

  it('las instrucciones del servidor indican el ambiente', async () => {
    session = await connect({}, 'tk_live_abc');
    expect(session.client.getInstructions()).toMatch(/PRODUCCIÓN/);
  });
});
