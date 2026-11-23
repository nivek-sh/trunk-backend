import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { loadDatabaseConfig, type DatabaseConfig } from '../config.ts'
import { createPgPool } from './pool.ts'

export function resolveMigrationsFolder(): string {
  return fileURLToPath(new URL('../../drizzle', import.meta.url))
}

export async function runMigrations(
  config: DatabaseConfig = loadDatabaseConfig(),
  migrationsFolder: string = resolveMigrationsFolder(),
): Promise<void> {
  const pool = createPgPool(config)
  try {
    const db = drizzle(pool)
    await migrate(db, { migrationsFolder })
  } finally {
    await pool.end()
  }
}

const isMainModule =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMainModule) {
  runMigrations()
    .then(() => {
      console.log('Migraciones de PostgreSQL aplicadas correctamente.')
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`Error al aplicar migraciones de PostgreSQL: ${message}`)
      process.exitCode = 1
    })
}
