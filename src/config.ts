/** Configuración del servidor, leída del entorno. */
export interface Config {
  apiKey: string;
  baseUrl: string;
  /** `production` si la llave es `tk_live_`: las emisiones son documentos fiscales reales. */
  environment: 'sandbox' | 'production';
}

/** Error de configuración: el servidor no debe arrancar. El mensaje nunca incluye la llave. */
export class ConfigError extends Error {}

/** Lee `TIKKEDO_API_KEY` (obligatoria) y `TIKKEDO_BASE_URL` (opcional). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const apiKey = env.TIKKEDO_API_KEY?.trim();
  if (!apiKey) {
    throw new ConfigError(
      'Falta TIKKEDO_API_KEY. Define la variable de entorno con tu llave de Tikkedo (usa una tk_test_ de sandbox para probar). ' +
        'Ver https://docs.tikkedo.com/autenticacion/',
    );
  }
  if (!isApiKey(apiKey)) {
    throw new ConfigError('TIKKEDO_API_KEY no tiene el formato esperado (debe empezar con tk_test_ o tk_live_).');
  }
  return { apiKey, baseUrl: loadBaseUrl(env), environment: environmentOf(apiKey) };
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
