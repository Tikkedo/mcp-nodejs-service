import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { TikkedoError, type Despatch, type Document, type Perception, type Retention, type Tikkedo } from '@tikkedo/node';
import { z } from 'zod';
import { confirmar, despatchBody, documentBody, idempotencyKey, isoDate, listDocumentsInput, perceptionBody, retentionBody } from './schemas.js';

const DOCS = 'https://docs.tikkedo.com';

const LIVE_WARNING =
  'ATENCIÓN: con una llave tk_live_ se emite un documento fiscal real ante SUNAT; con tk_test_ (sandbox) no tiene valor fiscal.';
const CONFIRM_WHY =
  'Requiere confirmar: true porque crea un documento fiscal que no se puede borrar (solo anular o corregir con una nota). ' +
  'Muestra los datos al usuario y pide su aprobación antes de llamar.';

/** Contexto de las herramientas: el cliente del SDK y la URL base para armar enlaces absolutos. */
export interface ToolContext {
  tikkedo: Tikkedo;
  baseUrl: string;
  /** `false`: emitir y anular se niegan sin llamar a la API (llave `tk_live_` sin el permiso activado). */
  writesAllowed: boolean;
  /** `true` si no hay llave: toda herramienta responde que falta, sin llamar a la API. */
  missingKey?: boolean;
  /** `true` con una llave `tk_live_`: `simulate` se niega sin llamar a la API. */
  live?: boolean;
}

const DOCUMENT_TYPES: Record<string, string> = { '01': 'Factura', '03': 'Boleta', '07': 'Nota de crédito', '08': 'Nota de débito' };
const AGENT_TYPES = { retention: 'Comprobante de retención', perception: 'Comprobante de percepción' } as const;
const DESPATCH_TYPES: Record<string, string> = { '09': 'Guía remitente', '31': 'Guía transportista' };

function ok(summary: string, data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: `${summary}\n\n${JSON.stringify(data, null, 2)}` }] };
}

function fail(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

/** Convierte los errores del SDK en un resultado legible para el modelo, sin ocultar el código estable. */
function toToolError(error: unknown): CallToolResult {
  if (error instanceof TikkedoError) {
    const details = error.details.map((d) => `- ${d.field}: ${d.message}`).join('\n');
    return fail(
      [`Error ${error.status ?? ''} ${error.code ?? error.name}: ${error.message}`.replace(/\s+/g, ' ').trim(), details, error.requestId ? `requestId: ${error.requestId} (inclúyelo al escribir a soporte)` : '', `Ver ${DOCS}/referencia/errores/`]
        .filter(Boolean)
        .join('\n'),
    );
  }
  return fail(`Error inesperado: ${error instanceof Error ? error.message : String(error)}`);
}

function absolute(ctx: ToolContext, path: string): string {
  return path.startsWith('http') ? path : ctx.baseUrl.replace(/\/+$/, '') + path;
}

/** Lo esencial de un comprobante; omite hash, montos en letras y campos internos para ahorrar contexto. */
export function summarizeDocument(ctx: ToolContext, d: Document) {
  return {
    id: d.id,
    tipo: DOCUMENT_TYPES[d.documentType] ?? d.documentType,
    numero: d.number,
    estado: d.status,
    ambiente: d.environment,
    ...(d.simulation ? { simulacion: d.simulation } : {}),
    emisorRuc: d.issuer.ruc,
    fechaEmision: d.issueDate,
    moneda: d.currency,
    cliente: d.customer,
    totales: d.totals,
    sunat: {
      codigo: d.sunat.code,
      mensaje: d.sunat.message,
      ...(d.sunat.ruleFindings.length ? { observaciones: d.sunat.ruleFindings } : {}),
      ...(d.sunat.validationErrors.length ? { erroresValidacion: d.sunat.validationErrors } : {}),
    },
    baja: d.void ?? null,
    enlaces: { xml: absolute(ctx, d.links.xml), cdr: absolute(ctx, d.links.cdr), pdf: absolute(ctx, d.links.pdf) },
  };
}

/** Lo esencial de una guía de remisión. */
export function summarizeDespatch(ctx: ToolContext, d: Despatch) {
  return {
    id: d.id,
    tipo: DESPATCH_TYPES[d.despatchType] ?? d.despatchType,
    numero: d.number,
    estado: d.status,
    ambiente: d.environment,
    emisorRuc: d.issuer.ruc,
    fechaEmision: d.issueDate,
    destinatario: d.recipient,
    traslado: d.transfer,
    sunat: {
      codigo: d.sunat.code,
      mensaje: d.sunat.message,
      ticket: d.sunat.ticket,
      ...(d.sunat.ruleFindings.length ? { observaciones: d.sunat.ruleFindings } : {}),
      ...(d.sunat.validationErrors.length ? { erroresValidacion: d.sunat.validationErrors } : {}),
    },
    enlaces: { xml: absolute(ctx, d.links.xml), cdr: absolute(ctx, d.links.cdr), pdf: absolute(ctx, d.links.pdf) },
  };
}

/** Lo esencial de una retención o percepción. */
export function summarizeAgentDocument(ctx: ToolContext, d: Retention | Perception) {
  return {
    id: d.id,
    tipo: AGENT_TYPES[d.object],
    numero: d.number,
    estado: d.status,
    ambiente: d.environment,
    emisorRuc: d.issuer.ruc,
    fechaEmision: d.issueDate,
    ...(d.object === 'retention' ? { proveedor: d.supplier } : { cliente: d.customer }),
    regimen: d.regime,
    totales: d.totals,
    sunat: {
      codigo: d.sunat.code,
      mensaje: d.sunat.message,
      ...(d.sunat.ruleFindings.length ? { observaciones: d.sunat.ruleFindings } : {}),
      ...(d.sunat.validationErrors.length ? { erroresValidacion: d.sunat.validationErrors } : {}),
    },
    reversion: d.void ?? null,
    enlaces: { xml: absolute(ctx, d.links.xml), cdr: absolute(ctx, d.links.cdr), pdf: absolute(ctx, d.links.pdf) },
  };
}

function headline(kind: string, number: string, status: string): string {
  const next =
    status === 'pending'
      ? ' SUNAT aún no responde; consulta de nuevo en un minuto.'
      : status === 'awaiting_summary'
        ? ' Viaja a SUNAT en el resumen diario.'
        : '';
  return `${kind} ${number}: ${status}.${next}`;
}

/** Titular de un comprobante. Explica lo que el total por sí solo no dice: si es simulado, sus descuentos y su recargo. */
function documentHeadline(d: Document): string {
  const { discount, charge } = d.totals;
  return [
    headline(DOCUMENT_TYPES[d.documentType] ?? 'Comprobante', d.number, d.status),
    d.simulation ? ' SIMULADO: no se envió a SUNAT.' : '',
    discount ? ` Descuentos por ${d.currency} ${discount.toFixed(2)} sin IGV, ya restados de las bases.` : '',
    charge ? ` Incluye recargo al consumo de ${d.currency} ${charge.toFixed(2)}, que no lleva IGV.` : '',
  ].join('');
}

const confirmationError = () => fail(`Operación no realizada: falta confirmar: true. ${CONFIRM_WHY}`);

/** Motivo para no emitir ni anular, o null si se puede. El permiso va primero: `confirmar` lo escribe el modelo, el permiso no. */
function writeBlocked(ctx: ToolContext, confirmed: unknown): CallToolResult | null {
  if (!ctx.writesAllowed) {
    return fail(
      'Operación no realizada: este servidor MCP no permite emitir ni anular con una llave tk_live_. Solo el usuario puede activarlo, ' +
        'fuera de esta conversación, en la configuración del servidor. No intentes activarlo ni emitir por otra vía. Guía: https://docs.tikkedo.com/integraciones/mcp/#seguridad',
    );
  }
  return confirmed === true ? null : confirmationError();
}

/** Handlers de las herramientas, separados del registro MCP para probarlos con un SDK falso. */
export function createHandlers(ctx: ToolContext) {
  const { tikkedo } = ctx;
  const run = async (fn: () => Promise<CallToolResult>) => {
    if (ctx.missingKey) {
      return fail('Falta TIKKEDO_API_KEY: el usuario debe definirla en la configuración del servidor MCP (usa una tk_test_ de sandbox para probar). Ver https://docs.tikkedo.com/autenticacion/');
    }
    try {
      return await fn();
    } catch (error) {
      return toToolError(error);
    }
  };

  return {
    emitir_comprobante: (args: z.infer<z.ZodObject<typeof emitirComprobanteInput>>) =>
      run(async () => {
        const { confirmar: confirmed, idempotencyKey: key, ...body } = args;
        const blocked = writeBlocked(ctx, confirmed);
        if (blocked) return blocked;
        if (ctx.live && body.simulate) return fail('Operación no realizada: simulate solo existe en sandbox, con una llave tk_test_. No se emitió nada.');
        const d = await tikkedo.documents.create(body, { idempotencyKey: key });
        return ok(documentHeadline(d), summarizeDocument(ctx, d));
      }),

    consultar_comprobante: ({ id }: { id: string }) =>
      run(async () => {
        const d = await tikkedo.documents.retrieve(id);
        // Las líneas hacen falta para una nota por líneas (reference.lines): solo lo que la identifica.
        const lineas = d.items?.map((i) => ({ linea: i.line, descripcion: i.description, cantidad: i.quantity, ...(i.discount ? { descuentoSinIgv: i.discount } : {}) }));
        return ok(documentHeadline(d), { ...summarizeDocument(ctx, d), ...(lineas ? { lineas } : {}) });
      }),

    listar_comprobantes: (args: z.infer<z.ZodObject<typeof listDocumentsInput>>) =>
      run(async () => {
        const page = await tikkedo.documents.list({ ...args, limit: args.limit ?? 10 });
        const items = page.data.map((d) => ({
          id: d.id,
          tipo: DOCUMENT_TYPES[d.documentType] ?? d.documentType,
          numero: d.number,
          estado: d.status,
          fechaEmision: d.issueDate,
          cliente: d.customer.name,
          total: d.totals.total,
          moneda: d.currency,
        }));
        const more = page.hasMore ? ` Hay más: usa startingAfter=${page.nextCursor}.` : '';
        return ok(`${items.length} comprobantes.${more}`, { comprobantes: items, hasMore: page.hasMore, nextCursor: page.nextCursor });
      }),

    anular_comprobante: ({ id, reason, confirmar: confirmed }: { id: string; reason: string; confirmar: boolean }) =>
      run(async () => {
        const blocked = writeBlocked(ctx, confirmed);
        if (blocked) return blocked;
        const d = await tikkedo.documents.void(id, { reason });
        return ok(
          `Baja pedida para ${d.number} (${d.void?.status ?? 'requested'}). Tikkedo la envía a SUNAT en su próxima corrida (cada hora); el resultado llega con document.voided o document.void_rejected.`,
          summarizeDocument(ctx, d),
        );
      }),

    emitir_guia_remision: (args: z.infer<z.ZodObject<typeof emitirGuiaInput>>) =>
      run(async () => {
        const { confirmar: confirmed, idempotencyKey: key, ...body } = args;
        const blocked = writeBlocked(ctx, confirmed);
        if (blocked) return blocked;
        const d = await tikkedo.despatches.create(body, { idempotencyKey: key });
        return ok(headline(DESPATCH_TYPES[d.despatchType] ?? 'Guía', d.number, d.status), summarizeDespatch(ctx, d));
      }),

    consultar_guia: ({ id }: { id: string }) =>
      run(async () => {
        const d = await tikkedo.despatches.retrieve(id);
        return ok(headline(DESPATCH_TYPES[d.despatchType] ?? 'Guía', d.number, d.status), summarizeDespatch(ctx, d));
      }),

    emitir_retencion: (args: z.infer<z.ZodObject<typeof emitirRetencionInput>>) =>
      run(async () => {
        const { confirmar: confirmed, idempotencyKey: key, ...body } = args;
        const blocked = writeBlocked(ctx, confirmed);
        if (blocked) return blocked;
        const d = await tikkedo.retentions.create(body, { idempotencyKey: key });
        return ok(headline(AGENT_TYPES.retention, d.number, d.status), summarizeAgentDocument(ctx, d));
      }),

    consultar_retencion: ({ id }: { id: string }) =>
      run(async () => {
        const d = await tikkedo.retentions.retrieve(id);
        return ok(headline(AGENT_TYPES.retention, d.number, d.status), summarizeAgentDocument(ctx, d));
      }),

    emitir_percepcion: (args: z.infer<z.ZodObject<typeof emitirPercepcionInput>>) =>
      run(async () => {
        const { confirmar: confirmed, idempotencyKey: key, ...body } = args;
        const blocked = writeBlocked(ctx, confirmed);
        if (blocked) return blocked;
        const d = await tikkedo.perceptions.create(body, { idempotencyKey: key });
        return ok(headline(AGENT_TYPES.perception, d.number, d.status), summarizeAgentDocument(ctx, d));
      }),

    consultar_percepcion: ({ id }: { id: string }) =>
      run(async () => {
        const d = await tikkedo.perceptions.retrieve(id);
        return ok(headline(AGENT_TYPES.perception, d.number, d.status), summarizeAgentDocument(ctx, d));
      }),

    cancelar_reversion: ({ tipo, id, confirmar: confirmed }: { tipo: 'retencion' | 'percepcion'; id: string; confirmar: boolean }) =>
      run(async () => {
        const blocked = writeBlocked(ctx, confirmed);
        if (blocked) return blocked;
        const d = tipo === 'retencion' ? await tikkedo.retentions.cancelVoid(id) : await tikkedo.perceptions.cancelVoid(id);
        return ok(`Reversión cancelada: ${d.number} sigue vigente y no se envió nada a SUNAT. Se puede volver a pedir.`, summarizeAgentDocument(ctx, d));
      }),

    listar_series: ({ issuerRuc }: { issuerRuc: string }) =>
      run(async () => {
        const { data } = await tikkedo.series.list({ issuerRuc });
        const series = data.map((s) => ({ serie: s.series, ultimoNumero: s.lastNumber, siguiente: s.lastNumber + 1, ...(s.documentType ? { tipo: s.documentType } : {}), ...(s.establishmentCode ? { establecimiento: s.establishmentCode } : {}) }));
        return ok(`${series.length} series para el RUC ${issuerRuc}.`, { series });
      }),

    estado_sunat: () =>
      run(async () => {
        const s = await tikkedo.status.summary();
        const services = s.services.map((x) => ({ id: x.id, nombre: x.name, estado: x.state, uptime90d: x.uptime90d, p95Ms24h: x.p95Ms24h }));
        const open = s.incidents.filter((i) => i.resolvedAt === null);
        const down = services.filter((x) => x.estado !== 'ok').map((x) => `${x.nombre}: ${x.estado}`);
        const head = down.length ? `Servicios con problemas: ${down.join('; ')}.` : 'Todos los servicios operan con normalidad.';
        return ok(`${head} Incidentes abiertos: ${open.length}. Detalle: https://status.tikkedo.com`, {
          servicios: services,
          incidentesAbiertos: open,
          ultimaLectura: s.lastCheckAt,
        });
      }),

    consultar_ruc: ({ ruc }: { ruc: string }) =>
      run(async () => {
        const r = await tikkedo.lookups.ruc(ruc);
        const state = [r.taxpayerStatus, r.domicileCondition].filter(Boolean).join(' y ');
        return ok(`${r.name} (RUC ${r.ruc})${state ? `: ${state}` : ''}. Padrón de SUNAT del ${r.padronDate ?? 'día'}.`, r);
      }),

    tipo_de_cambio: ({ date }: { date?: string }) =>
      run(async () => {
        const x = await tikkedo.lookups.exchangeRate(date ? { date } : {});
        const when = x.publishedDate === x.date ? x.date : `${x.date} (sin publicación ese día; se usa la del ${x.publishedDate})`;
        return ok(`Tipo de cambio del dólar para ${when}: compra ${x.buy}, venta ${x.sell}.`, x);
      }),

    buscar_ubigeo: ({ q, limit }: { q: string; limit?: number }) =>
      run(async () => {
        const { data } = await tikkedo.lookups.ubigeos({ q, limit: limit ?? 10 });
        const list = data.map((u) => `${u.code} ${u.district}, ${u.province}, ${u.department}`).join('; ');
        return ok(data.length ? `${data.length} ubigeo${data.length === 1 ? '' : 's'}: ${list}.` : `No hay ubigeos que coincidan con "${q}".`, { ubigeos: data });
      }),
  };
}

const idInput = { id: z.string().uuid().describe('id del documento (UUID), no el número de serie.') };
const emitirComprobanteInput = { ...documentBody, idempotencyKey, confirmar };
const emitirGuiaInput = { ...despatchBody, idempotencyKey, confirmar };
const emitirRetencionInput = { ...retentionBody, idempotencyKey, confirmar };
const emitirPercepcionInput = { ...perceptionBody, idempotencyKey, confirmar };
const anularInput = {
  ...idInput,
  reason: z.string().trim().min(3).max(100).describe('Motivo de la baja, p. ej. "Error en el RUC del cliente".'),
  confirmar,
};
const cancelarReversionInput = { tipo: z.enum(['retencion', 'percepcion']).describe('Comprobante cuya reversión se cancela.'), ...idInput, confirmar };
const seriesInput = { issuerRuc: z.string().regex(/^\d{11}$/).describe('RUC emisor, 11 dígitos.') };
const rucInput = { ruc: z.string().regex(/^\d{11}$/).describe('RUC de 11 dígitos, con dígito verificador válido.') };
const exchangeRateInput = { date: isoDate.optional().describe('Fecha AAAA-MM-DD; por defecto, hoy en Lima.') };
const ubigeoInput = {
  q: z.string().trim().min(1).max(100).describe('Nombre de distrito, provincia o departamento, o el inicio del código (p. ej. "lince" o "1501").'),
  limit: z.number().int().min(1).max(20).optional().describe('Máximo de resultados, de 1 a 20; por defecto 10.'),
};

/** Registra las 16 herramientas en el servidor MCP. Las consultas (RUC, tipo de cambio, ubigeo) son de solo lectura: no piden confirmar. */
export function registerTools(server: McpServer, ctx: ToolContext): void {
  const h = createHandlers(ctx);
  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;
  // Emitir no borra nada (destructiveHint false) y es idempotente por la Idempotency-Key obligatoria; anular sí es destructivo.
  const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

  server.registerTool(
    'emitir_comprobante',
    {
      title: 'Emitir comprobante',
      description:
        'Emite una factura (01), boleta (03), nota de crédito (07) o nota de débito (08) en SUNAT y devuelve su número y estado. ' +
        'Acepta descuento por línea, descuento sobre toda la venta y recargo al consumo: muéstralos al usuario, y si el descuento es con o sin IGV, antes de confirmar. ' +
        `${CONFIRM_WHY} ${LIVE_WARNING} Usa los catálogos tikkedo://catalogos/* para los códigos. Guía: ${DOCS}/emitir/factura/`,
      inputSchema: emitirComprobanteInput,
      annotations: write,
    },
    h.emitir_comprobante,
  );
  server.registerTool(
    'consultar_comprobante',
    { title: 'Consultar comprobante', description: 'Devuelve el estado actual de un comprobante (y de su baja, si se pidió) por su id, con sus líneas numeradas para una nota de crédito por líneas.', inputSchema: idInput, annotations: readOnly },
    h.consultar_comprobante,
  );
  server.registerTool(
    'listar_comprobantes',
    {
      title: 'Listar comprobantes',
      description: 'Lista comprobantes del más reciente al más antiguo, con filtros por estado, tipo, número, RUC emisor y fechas. Máximo 50 por página; usa startingAfter con el nextCursor para seguir.',
      inputSchema: listDocumentsInput,
      annotations: readOnly,
    },
    h.listar_comprobantes,
  );
  server.registerTool(
    'anular_comprobante',
    {
      title: 'Anular comprobante',
      description:
        'Pide la baja de un comprobante ante SUNAT (comunicación de baja o resumen diario). Solo para comprobantes aceptados, hasta 7 días después de la emisión; ' +
        `pasado ese plazo corresponde una nota de crédito. Requiere confirmar: true porque la baja es definitiva ante SUNAT. ${LIVE_WARNING}`,
      inputSchema: anularInput,
      annotations: { ...write, destructiveHint: true, idempotentHint: false },
    },
    h.anular_comprobante,
  );
  server.registerTool(
    'emitir_guia_remision',
    {
      title: 'Emitir guía de remisión',
      description:
        'Emite una guía de remisión remitente (09) o transportista (31). En sandbox se valida sin enviarse a SUNAT y termina en validated. ' +
        `${CONFIRM_WHY} ${LIVE_WARNING} Guía: ${DOCS}/emitir/guia-de-remision/`,
      inputSchema: emitirGuiaInput,
      annotations: write,
    },
    h.emitir_guia_remision,
  );
  server.registerTool(
    'consultar_guia',
    { title: 'Consultar guía de remisión', description: 'Devuelve el estado actual de una guía de remisión por su id.', inputSchema: idInput, annotations: readOnly },
    h.consultar_guia,
  );
  server.registerTool(
    'emitir_retencion',
    {
      title: 'Emitir comprobante de retención',
      description:
        'Emite un comprobante de retención (20) y devuelve su número, estado y montos: los calcula la API. ' +
        `Requiere confirmar: true porque crea un documento fiscal que no se puede borrar (solo revertir). Muestra los datos al usuario y pide su aprobación antes de llamar. ${LIVE_WARNING} Guía: ${DOCS}/emitir/comprobante-de-retencion/`,
      inputSchema: emitirRetencionInput,
      annotations: write,
    },
    h.emitir_retencion,
  );
  server.registerTool(
    'consultar_retencion',
    { title: 'Consultar comprobante de retención', description: 'Devuelve el estado actual de un comprobante de retención (y de su reversión, si se pidió) por su id.', inputSchema: idInput, annotations: readOnly },
    h.consultar_retencion,
  );
  server.registerTool(
    'emitir_percepcion',
    {
      title: 'Emitir comprobante de percepción',
      description:
        'Emite un comprobante de percepción (40) y devuelve su número, estado y montos: los calcula la API. ' +
        `Requiere confirmar: true porque crea un documento fiscal que no se puede borrar (solo revertir). Muestra los datos al usuario y pide su aprobación antes de llamar. ${LIVE_WARNING} Guía: ${DOCS}/emitir/comprobante-de-percepcion/`,
      inputSchema: emitirPercepcionInput,
      annotations: write,
    },
    h.emitir_percepcion,
  );
  server.registerTool(
    'consultar_percepcion',
    { title: 'Consultar comprobante de percepción', description: 'Devuelve el estado actual de un comprobante de percepción (y de su reversión, si se pidió) por su id.', inputSchema: idInput, annotations: readOnly },
    h.consultar_percepcion,
  );
  server.registerTool(
    'cancelar_reversion',
    {
      title: 'Cancelar reversión',
      description:
        'Cancela el pedido de reversión de una retención o percepción que aún no se envió a SUNAT (void.status requested, esté por enviar o retenida). ' +
        `Si ya se envió no se puede: VOID_ALREADY_SENT. Requiere confirmar: true porque el comprobante vuelve a quedar vigente. Muéstralo al usuario y pide su aprobación antes de llamar. ${LIVE_WARNING}`,
      inputSchema: cancelarReversionInput,
      annotations: { ...write, idempotentHint: false },
    },
    h.cancelar_reversion,
  );
  server.registerTool(
    'listar_series',
    { title: 'Listar series', description: 'Series usadas por un RUC en el ambiente de la llave, con el último número asignado, el siguiente y, si se conocen, el tipo de comprobante y el establecimiento.', inputSchema: seriesInput, annotations: readOnly },
    h.listar_series,
  );
  server.registerTool(
    'estado_sunat',
    { title: 'Estado de SUNAT', description: 'Estado actual de los servicios de SUNAT y de la API de Tikkedo, con incidentes abiertos. Útil si una emisión queda en pending.', annotations: readOnly },
    h.estado_sunat,
  );
  server.registerTool(
    'consultar_ruc',
    {
      title: 'Consultar RUC',
      description: `Razón social, estado, condición y domicilio fiscal de un RUC según el padrón de SUNAT. Útil para completar los datos del cliente antes de emitir. Guía: ${DOCS}/referencia/consultas/`,
      inputSchema: rucInput,
      annotations: readOnly,
    },
    h.consultar_ruc,
  );
  server.registerTool(
    'tipo_de_cambio',
    {
      title: 'Tipo de cambio',
      description: 'Tipo de cambio del dólar publicado por SUNAT (compra y venta, 3 decimales). Si ese día no hubo publicación, devuelve la última anterior.',
      inputSchema: exchangeRateInput,
      annotations: readOnly,
    },
    h.tipo_de_cambio,
  );
  server.registerTool(
    'buscar_ubigeo',
    {
      title: 'Buscar ubigeo',
      description: 'Busca el código de ubigeo del INEI de un distrito por nombre (distrito, provincia o departamento) o por el inicio del código. Útil para las direcciones de partida y llegada de una guía.',
      inputSchema: ubigeoInput,
      annotations: readOnly,
    },
    h.buscar_ubigeo,
  );
}
