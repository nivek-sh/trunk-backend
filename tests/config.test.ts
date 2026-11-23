import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { loadConfig, loadDatabaseConfig, normalizeValkeyUrl } from '../src/config.ts'

const validEnv = {
  PORT: '4000',
  DATABASE_URL: 'postgres://trunk:trunk@127.0.0.1:5432/trunk',
  VALKEY_URL: 'redis://127.0.0.1:6379',
  S3_ENDPOINT: 'http://127.0.0.1:8333',
  S3_REGION: 'us-east-1',
  S3_BUCKET: 'trunk-local',
  S3_ACCESS_KEY_ID: 'trunk-local-access-key',
  S3_SECRET_ACCESS_KEY: 'trunk-local-secret-key',
  S3_FORCE_PATH_STYLE: 'true',
}

describe('config validation', () => {
  it('loads valid full configuration with defaults', () => {
    const config = loadConfig(validEnv)

    assert.equal(config.port, 4000)
    assert.equal(config.database.poolMax, 10)
    assert.equal(config.database.connectTimeoutMs, 5000)
    assert.equal(config.database.idleTimeoutMs, 30000)
    assert.equal(config.readyDbTimeoutMs, 3000)
    assert.equal(config.valkey.url, 'redis://127.0.0.1:6379')
    assert.equal(config.valkey.timeoutMs, 1000)
    assert.equal(config.s3.endpoint, 'http://127.0.0.1:8333')
    assert.equal(config.s3.forcePathStyle, true)
  })

  it('normalizes valkey:// and valkeys:// URLs for ioredis', () => {
    assert.equal(
      normalizeValkeyUrl('valkey://default:pass@valkey.railway.internal:6379'),
      'redis://default:pass@valkey.railway.internal:6379',
    )
    assert.equal(
      normalizeValkeyUrl('valkeys://default:pass@valkey.railway.internal:6379'),
      'rediss://default:pass@valkey.railway.internal:6379',
    )

    const config = loadConfig({
      ...validEnv,
      VALKEY_URL: 'valkey://valkey.railway.internal:6379',
      S3_ENDPOINT: undefined,
      S3_FORCE_PATH_STYLE: undefined,
    })

    assert.equal(config.valkey.url, 'redis://valkey.railway.internal:6379')
    assert.equal(config.s3.endpoint, undefined)
    assert.equal(config.s3.forcePathStyle, false)
  })

  it('fails fast with clear errors without leaking secret values', () => {
    assert.throws(
      () =>
        loadConfig({
          PORT: '99999',
          DATABASE_URL: 'http://super-secret-password@host/db',
          VALKEY_URL: 'http://bad-scheme',
          S3_FORCE_PATH_STYLE: 'maybe',
        }),
      (error: unknown) => {
        assert.ok(error instanceof Error)
        assert.match(error.message, /PORT/)
        assert.match(error.message, /DATABASE_URL/)
        assert.match(error.message, /VALKEY_URL/)
        assert.match(error.message, /S3_BUCKET/)
        assert.match(error.message, /S3_FORCE_PATH_STYLE/)
        assert.doesNotMatch(error.message, /super-secret-password/)
        return true
      },
    )
  })

  it('loads database-only config for predeploy migrations without requiring Valkey or S3', () => {
    const dbConfig = loadDatabaseConfig({
      DATABASE_URL: 'postgresql://user:pass@postgres.railway.internal:5432/railway',
      PG_POOL_MAX: '4',
    })

    assert.equal(
      dbConfig.databaseUrl,
      'postgresql://user:pass@postgres.railway.internal:5432/railway',
    )
    assert.equal(dbConfig.poolMax, 4)
  })
})
