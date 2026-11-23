export interface DatabaseConfig {
  databaseUrl: string
  poolMax: number
  connectTimeoutMs: number
  idleTimeoutMs: number
}

export interface ValkeyConfig {
  url: string
  timeoutMs: number
}

export interface S3Config {
  endpoint?: string
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  forcePathStyle: boolean
}

export interface AppConfig {
  port: number
  database: DatabaseConfig
  readyDbTimeoutMs: number
  valkey: ValkeyConfig
  s3: S3Config
}

type EnvInput = Record<string, string | undefined>

function parseIntInRange(
  env: EnvInput,
  key: string,
  defaultValue: number,
  min: number,
  max: number,
  errors: string[],
): number {
  const raw = env[key]?.trim()
  if (raw === undefined || raw === '') {
    return defaultValue
  }
  if (!/^\d+$/.test(raw)) {
    errors.push(`${key} debe ser un número entero entre ${min} y ${max}`)
    return defaultValue
  }
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    errors.push(`${key} debe ser un número entero entre ${min} y ${max}`)
    return defaultValue
  }
  return parsed
}

function parseBoolean(
  env: EnvInput,
  key: string,
  defaultValue: boolean,
  errors: string[],
): boolean {
  const raw = env[key]?.trim().toLowerCase()
  if (raw === undefined || raw === '') {
    return defaultValue
  }
  if (raw === 'true' || raw === '1') {
    return true
  }
  if (raw === 'false' || raw === '0') {
    return false
  }
  errors.push(`${key} debe ser true o false`)
  return defaultValue
}

function parseRequiredString(env: EnvInput, key: string, errors: string[]): string {
  const raw = env[key]?.trim()
  if (!raw) {
    errors.push(`${key} es obligatorio`)
    return ''
  }
  return raw
}

function parseUrl(
  env: EnvInput,
  key: string,
  allowedProtocols: readonly string[],
  required: boolean,
  errors: string[],
): string | undefined {
  const raw = env[key]?.trim()
  if (!raw) {
    if (required) {
      errors.push(`${key} es obligatorio`)
    }
    return undefined
  }
  try {
    const parsed = new URL(raw)
    if (!allowedProtocols.includes(parsed.protocol) || !parsed.hostname) {
      errors.push(
        `${key} debe ser una URL válida con protocolo ${allowedProtocols.join(' o ')}`,
      )
      return undefined
    }
    return raw
  } catch {
    errors.push(`${key} debe ser una URL válida`)
    return undefined
  }
}

export function normalizeValkeyUrl(rawUrl: string): string {
  if (rawUrl.startsWith('valkeys://')) {
    return `rediss://${rawUrl.slice('valkeys://'.length)}`
  }
  if (rawUrl.startsWith('valkey://')) {
    return `redis://${rawUrl.slice('valkey://'.length)}`
  }
  return rawUrl
}

function collectDatabaseConfig(env: EnvInput, errors: string[]): DatabaseConfig {
  const databaseUrl =
    parseUrl(env, 'DATABASE_URL', ['postgres:', 'postgresql:'], true, errors) ?? ''
  const poolMax = parseIntInRange(env, 'PG_POOL_MAX', 10, 1, 100, errors)
  const connectTimeoutMs = parseIntInRange(
    env,
    'PG_CONNECT_TIMEOUT_MS',
    5000,
    500,
    60000,
    errors,
  )
  const idleTimeoutMs = parseIntInRange(
    env,
    'PG_IDLE_TIMEOUT_MS',
    30000,
    1000,
    300000,
    errors,
  )

  return {
    databaseUrl,
    poolMax,
    connectTimeoutMs,
    idleTimeoutMs,
  }
}

export function loadDatabaseConfig(env: EnvInput = process.env): DatabaseConfig {
  const errors: string[] = []
  const config = collectDatabaseConfig(env, errors)
  if (errors.length > 0) {
    throw new Error(`Configuración de base de datos inválida:\n- ${errors.join('\n- ')}`)
  }
  return config
}

export function loadConfig(env: EnvInput = process.env): AppConfig {
  const errors: string[] = []

  const port = parseIntInRange(env, 'PORT', 4000, 1, 65535, errors)
  const database = collectDatabaseConfig(env, errors)
  const readyDbTimeoutMs = parseIntInRange(
    env,
    'READY_DB_TIMEOUT_MS',
    3000,
    500,
    15000,
    errors,
  )

  const rawValkeyUrl = parseUrl(
    env,
    'VALKEY_URL',
    ['redis:', 'rediss:', 'valkey:', 'valkeys:'],
    true,
    errors,
  )
  const valkeyTimeoutMs = parseIntInRange(
    env,
    'VALKEY_TIMEOUT_MS',
    1000,
    100,
    10000,
    errors,
  )

  const endpoint = parseUrl(env, 'S3_ENDPOINT', ['http:', 'https:'], false, errors)
  const region = parseRequiredString(env, 'S3_REGION', errors)
  const bucket = parseRequiredString(env, 'S3_BUCKET', errors)
  const accessKeyId = parseRequiredString(env, 'S3_ACCESS_KEY_ID', errors)
  const secretAccessKey = parseRequiredString(env, 'S3_SECRET_ACCESS_KEY', errors)
  const forcePathStyle = parseBoolean(env, 'S3_FORCE_PATH_STYLE', false, errors)

  if (errors.length > 0) {
    throw new Error(`Configuración de servicio inválida:\n- ${errors.join('\n- ')}`)
  }

  return {
    port,
    database,
    readyDbTimeoutMs,
    valkey: {
      url: normalizeValkeyUrl(rawValkeyUrl!),
      timeoutMs: valkeyTimeoutMs,
    },
    s3: {
      ...(endpoint ? { endpoint } : {}),
      region,
      bucket,
      accessKeyId,
      secretAccessKey,
      forcePathStyle,
    },
  }
}
