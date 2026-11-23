import { Hono } from 'hono'
import type { Pool } from 'pg'
import type { CacheClient } from './cache/valkey.ts'
import { checkDatabaseReady } from './db/pool.ts'

export interface AppDependencies {
  pool: Pick<Pool, 'query'>
  cache: Pick<CacheClient, 'ping'>
  readyDbTimeoutMs: number
}

export function createApp(deps: AppDependencies): Hono {
  const app = new Hono()

  app.get('/health', (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json({ status: 'ok' })
  })

  app.get('/ready', async (c) => {
    c.header('Cache-Control', 'no-store')

    const [databaseOk, cacheOk] = await Promise.all([
      checkDatabaseReady(deps.pool, deps.readyDbTimeoutMs),
      deps.cache.ping().catch(() => false),
    ])

    const checks = {
      database: databaseOk ? 'ok' : 'error',
      cache: cacheOk ? 'ok' : 'degraded',
    } as const

    if (!databaseOk) {
      return c.json({ status: 'error', checks }, 503)
    }

    return c.json({ status: 'ok', checks }, 200)
  })

  return app
}
