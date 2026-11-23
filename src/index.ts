import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { createValkeyCache } from './cache/valkey.ts'
import { loadConfig } from './config.ts'
import { createPgPool } from './db/pool.ts'

const config = loadConfig()
const pool = createPgPool(config.database)
const cache = createValkeyCache(config.valkey)

const app = createApp({
  pool,
  cache,
  readyDbTimeoutMs: config.readyDbTimeoutMs,
})

const server = serve({ fetch: app.fetch, port: config.port }, (address) => {
  console.log(`Trunk Backend escuchando en el puerto ${address.port}`)
})

let shuttingDown = false

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return
  }
  shuttingDown = true
  console.log(`Recibida señal ${signal}, cerrando Trunk Backend...`)

  const forceExitTimer = setTimeout(() => {
    process.exit(1)
  }, 5000)
  forceExitTimer.unref()

  await new Promise<void>((resolve) => {
    server.close(() => resolve())
    if ('closeAllConnections' in server && typeof server.closeAllConnections === 'function') {
      server.closeAllConnections()
    } else if (
      'closeIdleConnections' in server &&
      typeof server.closeIdleConnections === 'function'
    ) {
      server.closeIdleConnections()
    }
  })

  await Promise.allSettled([cache.close(), pool.end()])
  clearTimeout(forceExitTimer)
  process.exit(0)
}

process.on('SIGINT', () => {
  void shutdown('SIGINT')
})

process.on('SIGTERM', () => {
  void shutdown('SIGTERM')
})
