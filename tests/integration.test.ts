import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { describe, it } from 'node:test'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { createApp } from '../src/app.ts'
import { createValkeyCache } from '../src/cache/valkey.ts'
import { loadConfig } from '../src/config.ts'
import { runMigrations } from '../src/db/migrate.ts'
import { createPgPool } from '../src/db/pool.ts'
import { createS3Client, verifyBucketAccess } from '../src/storage/s3.ts'

const config = loadConfig({
  DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://trunk:trunk@127.0.0.1:5432/trunk',
  VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:6379',
  S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://127.0.0.1:8333',
  S3_REGION: process.env.S3_REGION ?? 'us-east-1',
  S3_BUCKET: process.env.S3_BUCKET ?? 'trunk-local',
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? 'trunk-local-access-key',
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? 'trunk-local-secret-key',
  S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE ?? 'true',
})

describe('Phase 1 integration (PostgreSQL, Valkey, S3)', () => {
  it('applies Drizzle migrations idempotently and records them in PostgreSQL', async () => {
    await runMigrations(config.database)
    await runMigrations(config.database)

    const pool = createPgPool(config.database)
    try {
      const migrationRows = await pool.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations',
      )
      assert.ok(Number(migrationRows.rows[0]?.count) >= 1)

      const tableRows = await pool.query<{ exists: boolean }>(
        `SELECT EXISTS (
          SELECT 1
          FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'spaces'
        ) AS exists`,
      )
      assert.equal(tableRows.rows[0]?.exists, true)
    } finally {
      await pool.end()
    }
  })

  it('serves /ready with PostgreSQL and Valkey, and stays 200 when Valkey is unreachable', async () => {
    const pool = createPgPool(config.database)
    const liveCache = createValkeyCache(config.valkey)
    const unreachableCache = createValkeyCache({
      url: 'redis://127.0.0.1:1',
      timeoutMs: 300,
    })

    try {
      const liveApp = createApp({
        pool,
        cache: liveCache,
        readyDbTimeoutMs: config.readyDbTimeoutMs,
      })
      const liveRes = await liveApp.request('/ready')
      assert.equal(liveRes.status, 200)
      assert.deepEqual(await liveRes.json(), {
        status: 'ok',
        checks: { database: 'ok', cache: 'ok' },
      })

      const cacheKey = `phase1:test:${randomUUID()}`
      assert.equal(await liveCache.set(cacheKey, 'ok', 30), true)
      assert.equal(await liveCache.get(cacheKey), 'ok')
      assert.equal(await liveCache.del(cacheKey), true)
      assert.equal(await liveCache.get(cacheKey), null)

      const startedAt = Date.now()
      const degradedApp = createApp({
        pool,
        cache: unreachableCache,
        readyDbTimeoutMs: config.readyDbTimeoutMs,
      })
      const degradedRes = await degradedApp.request('/ready')
      const elapsedMs = Date.now() - startedAt

      assert.equal(degradedRes.status, 200)
      assert.deepEqual(await degradedRes.json(), {
        status: 'ok',
        checks: { database: 'ok', cache: 'degraded' },
      })
      assert.ok(elapsedMs < 2000, `expected bounded Valkey timeout, got ${elapsedMs}ms`)
      assert.equal(await unreachableCache.get('missing'), null)
    } finally {
      await Promise.allSettled([
        liveCache.close(),
        unreachableCache.close(),
        pool.end(),
      ])
    }
  })

  it('validates authenticated path-style S3 bucket access and presigned download', async () => {
    const s3 = createS3Client(config.s3)
    const key = `phase1-smoke/${randomUUID()}.txt`
    const payload = 'trunk phase 1 s3 smoke test'

    try {
      if (config.s3.endpoint) {
        const anonymousRes = await fetch(
          `${config.s3.endpoint.replace(/\/$/, '')}/${config.s3.bucket}`,
        )
        assert.equal(
          anonymousRes.status,
          403,
          `expected unauthenticated bucket request to be rejected with 403, got ${anonymousRes.status}`,
        )
      }

      await verifyBucketAccess(s3, config.s3.bucket)

      await s3.send(
        new PutObjectCommand({
          Bucket: config.s3.bucket,
          Key: key,
          Body: payload,
          ContentType: 'text/plain; charset=utf-8',
        }),
      )

      const presignedUrl = await getSignedUrl(
        s3,
        new GetObjectCommand({
          Bucket: config.s3.bucket,
          Key: key,
        }),
        { expiresIn: 60 },
      )

      if (config.s3.forcePathStyle && config.s3.endpoint) {
        assert.ok(
          presignedUrl.startsWith(
            `${config.s3.endpoint.replace(/\/$/, '')}/${config.s3.bucket}/`,
          ),
          `expected path-style presigned URL, got ${presignedUrl}`,
        )
      }

      const downloadRes = await fetch(presignedUrl)
      assert.equal(downloadRes.status, 200)
      assert.equal(await downloadRes.text(), payload)
    } finally {
      await s3
        .send(
          new DeleteObjectCommand({
            Bucket: config.s3.bucket,
            Key: key,
          }),
        )
        .catch(() => {})
      s3.destroy()
    }
  })
})
