import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createApp } from '../src/app.ts'

describe('/health and /ready endpoints', () => {
  it('returns 200 on /health without touching PostgreSQL or Valkey', async () => {
    let dbCalled = false
    let cacheCalled = false

    const app = createApp({
      pool: {
        query: async () => {
          dbCalled = true
          throw new Error('should not be called')
        },
      } as never,
      cache: {
        ping: async () => {
          cacheCalled = true
          return false
        },
      },
      readyDbTimeoutMs: 500,
    })

    const response = await app.request('/health')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { status: 'ok' })
    assert.equal(dbCalled, false)
    assert.equal(cacheCalled, false)
  })

  it('returns 200 on /ready when PostgreSQL and Valkey respond', async () => {
    const queries: string[] = []
    const app = createApp({
      pool: {
        query: async (sql: string) => {
          queries.push(sql)
          return { rows: [{ '?column?': 1 }] }
        },
      } as never,
      cache: {
        ping: async () => true,
      },
      readyDbTimeoutMs: 500,
    })

    const response = await app.request('/ready')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      status: 'ok',
      checks: { database: 'ok', cache: 'ok' },
    })
    assert.deepEqual(queries, ['SELECT 1'])
  })

  it('still returns 200 on /ready when Valkey fails (degraded cache is non-blocking)', async () => {
    const app = createApp({
      pool: {
        query: async () => ({ rows: [{ '?column?': 1 }] }),
      } as never,
      cache: {
        ping: async () => false,
      },
      readyDbTimeoutMs: 500,
    })

    const response = await app.request('/ready')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      status: 'ok',
      checks: { database: 'ok', cache: 'degraded' },
    })
  })

  it('returns 503 on /ready when PostgreSQL fails', async () => {
    const app = createApp({
      pool: {
        query: async () => {
          throw new Error('connection refused')
        },
      } as never,
      cache: {
        ping: async () => true,
      },
      readyDbTimeoutMs: 500,
    })

    const response = await app.request('/ready')
    assert.equal(response.status, 503)
    assert.deepEqual(await response.json(), {
      status: 'error',
      checks: { database: 'error', cache: 'ok' },
    })
  })
})
