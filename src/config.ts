/** Configuración del servidor, leída del entorno. */
export interface Config {
  /** Vacía si no se configuró: solo se pueden listar las herramientas y leer los catálogos. */
  apiKey: string;
  baseUrl: string;
  /** `production` si la llave es `tk_live_`: las emisiones son documentos fiscales reales. */
  environment: 'sandbox' | 'production';
  /** Permite emitir y anular con una llave `tk_live_`. Sin él (por defecto) esas herramientas se niegan; en sandbox no influye. */
  allowLiveWrites?: boolean;
}

/** Error de configuración: el servidor no debe arrancar. El mensaje nunca incluye la llave. */
export class ConfigError extends Error {}

/**
 * Lee `TIKKEDO_API_KEY` y `TIKKEDO_BASE_URL` (opcional). Sin llave el servidor arranca igual (`apiKey` ''), para que un cliente
 * o un directorio MCP pueda listar las herramientas; al llamarlas responden que falta, sin contactar a la API.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const apiKey = env.TIKKEDO_API_KEY?.trim() ?? '';
  if (apiKey && !isApiKey(apiKey)) {
    throw new ConfigError('TIKKEDO_API_KEY no tiene el formato esperado (debe empezar con tk_test_ o tk_live_).');
  }
  return { apiKey, baseUrl: loadBaseUrl(env), environment: environmentOf(apiKey), allowLiveWrites: loadAllowLiveWrites(env) };
}

/**
 * Lee `TIKKEDO_MCP_ALLOW_LIVE_WRITES`. Solo `true` exacto lo activa: un valor mal escrito deja el candado puesto.
 * Está en el entorno y no en los argumentos de la herramienta para que el modelo no pueda dárselo a sí mismo.
 */
export function loadAllowLiveWrites(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TIKKEDO_MCP_ALLOW_LIVE_WRITES === 'true';
}

/** `true` si la llave tiene el formato `tk_test_…` o `tk_live_…`. */
export function isApiKey(apiKey: string): boolean {
  return /^tk_(test|live)_\S+$/.test(apiKey);
}

/** `production` para `tk_live_` (documentos fiscales reales); cualquier otra llave válida es sandbox. */
export function environmentOf(apiKey: string): Config['environment'] {
  return apiKey.startsWith('tk_live_') ? 'production' : 'sandbox';
}

/** Lee `TIKKEDO_BASE_URL` (opcional, por defecto la API pública). */
export function loadBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const baseUrl = env.TIKKEDO_BASE_URL?.trim() || 'https://api.tikkedo.com';
  try {
    new URL(baseUrl);
  } catch {
    throw new ConfigError(`TIKKEDO_BASE_URL no es una URL válida: ${baseUrl}`);
  }
  return baseUrl;
}
