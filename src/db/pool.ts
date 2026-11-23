import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import type { DatabaseConfig } from '../config.ts'
import * as schema from './schema.ts'

export type Database = ReturnType<typeof createDb>

export function createPgPool(config: DatabaseConfig): Pool {
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: config.poolMax,
    connectionTimeoutMillis: config.connectTimeoutMs,
    idleTimeoutMillis: config.idleTimeoutMs,
    application_name: 'trunk-backend',
  })

  pool.on('error', (error) => {
    console.error('Error en cliente inactivo del pool de PostgreSQL:', error.message)
  })

  return pool
}

export function createDb(pool: Pool) {
  return drizzle(pool, { schema })
}

export async function checkDatabaseReady(
  pool: Pick<Pool, 'query'>,
  timeoutMs: number,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const queryPromise = pool.query('SELECT 1').then(() => true)
    const timeoutPromise = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs)
    })

    // Avoid unhandled rejection if the query fails after timeout wins the race.
    queryPromise.catch(() => {})

    return await Promise.race([queryPromise, timeoutPromise])
  } catch {
    return false
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
}
