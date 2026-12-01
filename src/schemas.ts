// Esquemas zod de entrada de las herramientas. Reflejan la especificación OpenAPI de la API v1;
// las aserciones de tipo al final del archivo fallan en `tsc` si se apartan de los tipos del SDK.
import type { DespatchCreateParams, DocumentCreateParams, DocumentListParams, PerceptionCreateParams, RetentionCreateParams } from '@tikkedo/node';
import { z } from 'zod';

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'formato AAAA-MM-DD');
const amount = z.union([z.number().min(0), z.string().regex(/^\d{1,12}(\.\d{1,10})?$/)]);
const positive = (decimals: number, integers = 12) =>
  z.union([z.number().gt(0), z.string().regex(new RegExp(`^\\d{1,${integers}}(\\.\\d{1,${decimals}})?$`))]);
const adjustment = z
  .strictObject({
    amount: positive(2).optional(),
    percent: z.union([z.number().gt(0).lt(100), z.string().regex(/^\d{1,2}(\.\d{1,4})?$/)]).optional(),
  })
  .describe('amount (monto) o percent (porcentaje), uno de los dos.');
const ruc = z.string().regex(/^\d{11}$/, '11 dígitos');
const identityType = z.enum(['0', '1', '4', '6', '7']).describe('Catálogo 06: 0 sin documento, 1 DNI, 4 carné de extranjería, 6 RUC, 7 pasaporte.');
const uuid = z.string().uuid();

/** Bandera obligatoria en las herramientas que crean o anulan documentos fiscales. */
export const confirmar = z
  .boolean()
  .describe('Debe ser true. Confirma que el usuario revisó los datos y pidió explícitamente esta operación.');

/** Llave de idempotencia obligatoria: si el agente repite la llamada, la API devuelve el mismo documento en vez de emitir otro. */
export const idempotencyKey = z
  .string()
  .regex(/^[\x21-\x7e]{1,255}$/, 'entre 1 y 255 caracteres ASCII visibles, sin espacios')
  .describe('Identificador estable de la venta en el sistema del usuario (p. ej. pedido-1042). Repetirla con el mismo cuerpo devuelve el documento original sin emitir otro.');

export const documentBody = {
  documentType: z.enum(['01', '03', '07', '08']).describe('Catálogo 01: 01 factura, 03 boleta, 07 nota de crédito, 08 nota de débito.'),
  series: z.string().regex(/^[FBfb][A-Za-z0-9]{3}$/).describe('F para facturas y sus notas, B para boletas y sus notas (p. ej. F001, B001, FC01).'),
  issuerRuc: ruc.optional().describe('RUC emisor. Obligatorio si la cuenta tiene varias empresas.'),
  issueDate: isoDate.optional().describe('Fecha de emisión; por defecto, hoy.'),
  currency: z.enum(['PEN', 'USD', 'EUR']).optional().describe('Por defecto PEN.'),
  customer: z.object({
    documentType: identityType.describe('Catálogo 06. En facturas y sus notas debe ser 6 (RUC).'),
    documentNumber: z.string().min(1).max(15),
    name: z.string().min(1).max(500),
    address: z.string().max(500).optional(),
    email: z.string().email().max(254).optional().describe('Correo del cliente. Cuando SUNAT acepta el comprobante, Tikkedo le envía el PDF y el XML firmado. Sin él no se envía ningún correo.'),
  }),
  items: z
    .array(
      z.object({
        description: z.string().min(1).max(500),
        quantity: amount,
        unitPrice: amount.optional().describe('Precio unitario con IGV. Envía unitPrice o unitValue, no ambos.'),
        unitValue: amount.optional().describe('Valor unitario sin IGV.'),
        taxCode: z.enum(['10', '20', '30', '11', '12', '13', '14', '15', '16', '21', '31', '32', '33', '34', '35', '36', '37']).optional().describe('Catálogo 07: 10 gravado (por defecto), 20 exonerado, 30 inafecto. Los demás son operaciones gratuitas, solo en facturas y sus notas: el precio es referencial y no se cobra. No elijas uno gratuito si el usuario no lo indica.'),
        unitCode: z.string().regex(/^[A-Z0-9]{1,3}$/).optional().describe('Catálogo 03; por defecto NIU.'),
        discount: adjustment.optional().describe('Descuento de toda la línea, no por unidad: amount o percent. amount va con IGV con unitPrice y sin IGV con unitValue.'),
      }),
    )
    .min(1)
    .max(500)
    .optional()
    .describe('Obligatorio, salvo en una nota de crédito con reference.lines.'),
  discount: adjustment.optional().describe('Descuento sobre toda la venta, después de los de línea: amount o percent. amount va con IGV si los ítems llevan unitPrice y sin IGV si llevan unitValue; si se mezclan, solo percent.'),
  consumptionCharge: adjustment.optional().describe('Recargo al consumo de restaurantes y hoteles: amount o percent (del valor de venta sin IGV). No lleva IGV. Máximo legal 13 %. Solo si el usuario lo pide.'),
  detraction: z
    .strictObject({
      code: z.enum(['001', '002', '003', '005', '007', '008', '009', '010', '011', '012', '013', '014', '015', '016', '017', '019', '020', '021', '022', '023', '024', '025', '026', '030', '031', '032', '034', '035', '036', '037', '038', '039', '040', '041', '042', '043', '044', '045', '046', '047', '099']).describe('Catálogo 54.'),
      percent: z.union([z.number().gt(0).max(100), z.string().regex(/^\d{1,3}(\.\d{1,5})?$/)]),
      amountPen: positive(2).optional().describe('Monto en soles; sin él, percent del total.'),
      exchangeRate: amount.optional().describe('Soles por unidad de la moneda. Solo si la factura no es en soles.'),
      rounding: z.enum(['cents', 'integer']).optional(),
      bankAccount: z.string().regex(/^(?=.*\d)[\d -]{1,100}$/).optional().describe('Cuenta del Banco de la Nación. Por defecto, la de la empresa.'),
      paymentMeansCode: z.enum(['001', '002', '003', '004', '005', '006', '007', '008', '009', '010', '011', '012', '013', '101', '102', '103', '104', '105', '106', '107', '108', '999']).optional(),
    })
    .optional()
    .describe('Solo facturas sujetas a detracción (SPOT). El código y el porcentaje los indica el usuario: no los deduzcas.'),
  payment: z
    .object({
      type: z.enum(['cash', 'credit']),
      installments: z.array(z.object({ amount, dueDate: isoDate })).max(60).optional(),
    })
    .optional()
    .describe('Solo facturas. Con credit, al menos una cuota.'),
  igvRegime: z.enum(['general']).optional().describe('general fuerza la tasa de 18 % aunque la empresa tenga el régimen de restaurantes y hoteles.'),
  reference: z
    .object({
      documentType: z.enum(['01', '03']),
      number: z.string().regex(/^[FB][A-Z0-9]{3}-\d{1,8}$/).describe('Comprobante modificado, p. ej. F001-128.'),
      issueDate: isoDate.optional(),
      lines: z
        .union([z.literal('all'), z.array(z.strictObject({ line: z.number().int().min(1), quantity: amount })).min(1).max(500)])
        .optional()
        .describe('Solo notas de crédito de un comprobante emitido con Tikkedo: all (todo) o las líneas y cantidades que se devuelven (los números de línea están en consultar_comprobante). Toma sus descuentos y recargo; no envíes items, discount ni consumptionCharge.'),
    })
    .optional()
    .describe('Obligatorio en notas (07 y 08).'),
  reasonCode: z.string().regex(/^\d{2}$/).optional().describe('Obligatorio en notas. Catálogo 09 (crédito) o 10 (débito).'),
  simulate: z.enum(['rejected', 'outage', 'observed']).optional().describe('Solo con llave tk_test_: simula un rechazo, una caída o una observación de SUNAT, sin enviarle nada. Con tk_live_ se niega.'),
};

const despatchParty = z.object({ documentType: identityType, documentNumber: z.string().min(1).max(15), name: z.string().min(1).max(500) });
const despatchAddress = z.object({
  ubigeo: z.string().regex(/^\d{6}$/).describe('Ubigeo del INEI.'),
  address: z.string().min(3).max(500),
  establishmentCode: z.string().regex(/^\d{4}$/).optional(),
});
const carrierRuc = z.string().regex(/^(10|15|16|17|20)\d{9}$/);

export const despatchBody = {
  despatchType: z.enum(['09', '31']).describe('09 guía remitente, 31 guía transportista.'),
  series: z.string().regex(/^[TVtv][A-Za-z0-9]{3}$/).describe('T para 09, V para 31 (p. ej. T001).'),
  issuerRuc: ruc.optional(),
  issueDate: isoDate.optional(),
  note: z.string().max(250).optional(),
  recipient: despatchParty,
  shipper: despatchParty.optional().describe('Obligatorio en 31; no se permite en 09.'),
  relatedDocuments: z
    .array(z.object({ documentType: z.string().regex(/^\d{2}$/), number: z.string().min(1).max(30), issuerRuc: carrierRuc.optional() }))
    .max(50)
    .optional(),
  transfer: z.object({
    reasonCode: z.enum(['01', '02', '03', '04', '05', '06', '07', '13', '14', '17', '18']).optional().describe('Catálogo 20. Obligatorio en 09.'),
    reasonDescription: z.string().max(100).optional(),
    mode: z.enum(['01', '02']).optional().describe('Catálogo 18: 01 transporte público, 02 privado. Obligatorio en 09.'),
    startDate: isoDate,
    grossWeight: positive(3),
    weightUnit: z.enum(['KGM', 'TNE']).optional(),
    packages: z.number().int().min(1).max(99999).optional(),
    origin: despatchAddress,
    destination: despatchAddress.optional(),
  }),
  carrier: z
    .object({ ruc: carrierRuc, name: z.string().min(3).max(250), mtcRegistration: z.string().regex(/^[A-Za-z0-9]{1,20}$/).optional() })
    .optional()
    .describe('Obligatorio en 09 con mode 01.'),
  vehicles: z.array(z.object({ plate: z.string() })).min(1).max(2).optional().describe('Obligatorio en 09 con mode 02 y en 31.'),
  drivers: z
    .array(
      z.object({
        documentType: z.enum(['1', '4', '7']),
        documentNumber: z.string().min(1).max(15),
        firstName: z.string().max(250),
        lastName: z.string().max(250),
        license: z.string(),
      }),
    )
    .min(1)
    .max(2)
    .optional(),
  items: z
    .array(
      z.object({
        description: z.string().min(1).max(500),
        quantity: positive(10),
        unitCode: z.string().regex(/^[A-Z0-9]{1,3}$/).optional(),
        code: z.string().max(30).optional(),
      }),
    )
    .min(1)
    .max(500),
};

/** Línea de una retención o percepción; `types` son los tipos de comprobante relacionado que admite la API. */
const agentItem = <T extends '01' | '03' | '07' | '08'>(types: readonly [T, ...T[]], noun: string) =>
  z.strictObject({
    documentType: z.enum(types).describe('Catálogo 01: 01 factura, 03 boleta (solo percepción), 07 nota de crédito, 08 nota de débito.'),
    number: z.string().regex(/^[A-Za-z0-9]{4}-(?!0+$)\d{1,8}$/).describe('Comprobante relacionado, p. ej. F001-128.'),
    issueDate: isoDate,
    total: positive(2).describe('Importe total del comprobante relacionado, en su moneda.'),
    currency: z.enum(['PEN', 'USD', 'EUR']).optional().describe('Por defecto PEN.'),
    payment: z
      .strictObject({ number: z.number().int().min(1).max(999_999_999).optional(), amount: positive(2), date: isoDate })
      .optional()
      .describe(`El ${noun}, sin el monto retenido o percibido. Obligatorio salvo en 07, que va sin ${noun}.`),
    exchangeRate: z.strictObject({ rate: positive(6, 4), date: isoDate }).optional().describe('Obligatorio si la moneda no es PEN; no va en soles ni en 07.'),
  });
const agentBody = {
  issuerRuc: ruc.optional().describe('RUC emisor. Obligatorio si la cuenta tiene varias empresas.'),
  issueDate: isoDate.optional().describe('Fecha de emisión; por defecto, hoy en Lima.'),
  note: z.string().min(1).max(250).optional(),
};

/** Cuerpo de POST /v1/retentions. Los montos los calcula la API. */
export const retentionBody = {
  ...agentBody,
  series: z.string().regex(/^[Rr][A-Za-z0-9]{3}$/).describe('Empieza con R (p. ej. R001).'),
  regime: z.enum(['01']).optional().describe('Catálogo 23: 01, tasa 3 % (por defecto).'),
  supplier: z.object({
    documentType: z.enum(['6']).describe('Siempre 6 (RUC).'),
    documentNumber: z.string().regex(/^(10|15|16|17|20)\d{9}$/),
    name: z.string().min(1).max(500),
    address: z.string().max(500).optional(),
  }),
  items: z.array(agentItem(['01', '07', '08'], 'pago')).min(1).max(500),
};

/** Cuerpo de POST /v1/perceptions. Los montos los calcula la API. */
export const perceptionBody = {
  ...agentBody,
  series: z.string().regex(/^[Pp][A-Za-z0-9]{3}$/).describe('Empieza con P (p. ej. P001).'),
  regime: z.enum(['01', '02', '03']).optional().describe('Catálogo 22: 01 venta interna 2 % (por defecto), 02 combustible 1 %, 03 tasa especial 0.5 %.'),
  customer: z.object({
    documentType: identityType,
    documentNumber: z.string().regex(/^[A-Za-z0-9]{1,15}$/),
    name: z.string().min(1).max(500),
    address: z.string().max(500).optional(),
  }),
  items: z.array(agentItem(['01', '03', '07', '08'], 'cobro')).min(1).max(500),
};

export const listDocumentsInput = {
  limit: z.number().int().min(1).max(50).optional().describe('Entre 1 y 50; por defecto 10.'),
  startingAfter: uuid.optional().describe('nextCursor de la respuesta anterior, para la página siguiente.'),
  status: z
    .enum(['pending', 'accepted', 'accepted_with_observations', 'rejected', 'invalid', 'credentials_error', 'sunat_error', 'needs_review', 'awaiting_summary', 'voided'])
    .optional(),
  documentType: z.string().regex(/^(01|03|07|08)(,(01|03|07|08))*$/).optional().describe('Uno o varios tipos separados por coma, p. ej. 07,08.'),
  number: z.string().max(20).optional().describe('Número exacto, p. ej. F001-123.'),
  issuerRuc: ruc.optional(),
  issueDateFrom: isoDate.optional(),
  issueDateTo: isoDate.optional(),
};

// Comprobación en tiempo de compilación: lo que aceptan los esquemas debe ser un cuerpo válido para el SDK.
type Shape<T extends z.ZodRawShape> = z.infer<z.ZodObject<T>>;
const _doc: (x: Shape<typeof documentBody>) => DocumentCreateParams = (x) => x;
const _despatch: (x: Shape<typeof despatchBody>) => DespatchCreateParams = (x) => x;
const _retention: (x: Shape<typeof retentionBody>) => RetentionCreateParams = (x) => x;
const _perception: (x: Shape<typeof perceptionBody>) => PerceptionCreateParams = (x) => x;
const _list: (x: Shape<typeof listDocumentsInput>) => DocumentListParams = (x) => x;
void _doc;
void _despatch;
void _retention;
void _perception;
void _list;
