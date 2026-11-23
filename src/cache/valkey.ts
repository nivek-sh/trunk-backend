import { Redis } from 'ioredis'
import type { ValkeyConfig } from '../config.ts'

export interface CacheClient {
  get(key: string): Promise<string | null>
  set(key: string, value: string, ttlSeconds: number): Promise<boolean>
  del(...keys: string[]): Promise<boolean>
  ping(): Promise<boolean>
  close(): Promise<void>
}

async function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  onTimeout?: () => void,
): Promise<{ timedOut: true } | { timedOut: false; value: T }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  operation.catch(() => {})

  try {
    return await Promise.race([
      operation.then((value) => ({ timedOut: false as const, value })),
      new Promise<{ timedOut: true }>((resolve) => {
        timer = setTimeout(() => {
          onTimeout?.()
          resolve({ timedOut: true })
        }, timeoutMs)
        timer.unref()
      }),
    ])
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
}

export function createValkeyCache(config: ValkeyConfig): CacheClient {
  const client = new Redis(config.url, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    connectTimeout: config.timeoutMs,
    commandTimeout: config.timeoutMs,
    retryStrategy: () => null,
  })

  // Evita cierres no controlados del proceso cuando Valkey no está disponible.
  client.on('error', () => {})

  let closed = false
  let connectAttempt: Promise<boolean> | null = null

  async function ensureConnected(): Promise<boolean> {
    if (closed) {
      return false
    }
    if (client.status === 'ready') {
      return true
    }
    if (connectAttempt) {
      return connectAttempt
    }

    const attempt = (async () => {
      try {
        if (client.status === 'wait' || client.status === 'end') {
          const result = await withTimeout(
            client.connect(),
            config.timeoutMs,
            () => {
              client.disconnect(false)
            },
          )
          if (result.timedOut) {
            return false
          }
        }
        return client.status === 'ready'
      } catch {
        return false
      } finally {
        connectAttempt = null
      }
    })()

    connectAttempt = attempt
    return attempt
  }

  async function runBounded<T>(
    fallback: T,
    action: () => Promise<T>,
  ): Promise<T> {
    if (!(await ensureConnected())) {
      return fallback
    }
    try {
      const result = await withTimeout(action(), config.timeoutMs)
      if (result.timedOut) {
        return fallback
      }
      return result.value
    } catch {
      return fallback
    }
  }

  return {
    async get(key: string): Promise<string | null> {
      return runBounded<string | null>(null, () => client.get(key))
    },

    async set(key: string, value: string, ttlSeconds: number): Promise<boolean> {
      if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1) {
        throw new RangeError('ttlSeconds debe ser un entero positivo')
      }
      return runBounded<boolean>(false, async () => {
        const reply = await client.set(key, value, 'EX', ttlSeconds)
        return reply === 'OK'
      })
    },

    async del(...keys: string[]): Promise<boolean> {
      if (keys.length === 0) {
        return true
      }
      return runBounded<boolean>(false, async () => {
        await client.del(...keys)
        return true
      })
    },

    async ping(): Promise<boolean> {
      return runBounded<boolean>(false, async () => {
        const reply = await client.ping()
        return reply === 'PONG'
      })
    },

    async close(): Promise<void> {
      closed = true
      if (client.status === 'ready') {
        try {
          await withTimeout(client.quit(), Math.min(config.timeoutMs, 1000))
        } catch {
          // Ignorar errores al cerrar; disconnect libera el socket abajo.
        }
      }
      client.disconnect(false)
    },
  }
}
