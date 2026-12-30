# Trunk Backend

API de Trunk con Node.js 26 LTS, TypeScript, Hono, PostgreSQL (`pg` + Drizzle ORM), Valkey (`ioredis`) y AWS SDK v3 para S3.

## Endpoints de estado

- `GET /health`: comprueba exclusivamente que el proceso HTTP responde (`200 {"status":"ok"}`). No consulta PostgreSQL ni Valkey.
- `GET /ready`: ejecuta `SELECT 1` en PostgreSQL a través del pool `pg` y verifica Valkey con tiempo de espera acotado.
  - Devuelve `200 {"status":"ok","checks":{"database":"ok","cache":"ok"|"degraded"}}` si PostgreSQL responde, incluso cuando Valkey no está disponible.
  - Devuelve `503 {"status":"error","checks":{"database":"error","cache":...}}` si PostgreSQL falla o supera `READY_DB_TIMEOUT_MS`.

## Variables de entorno

Copia `.env.example` a `.env` para ejecutar el repositorio por separado (o usa `./dev.sh` en la carpeta padre `trunk`, que levanta Docker Compose e inyecta los valores locales por defecto):

```sh
cp .env.example .env
```

La configuración se valida al arrancar (`src/config.ts`). Si falta una variable obligatoria o tiene formato inválido, el proceso falla de inmediato sin imprimir valores secretos.

## Desarrollo local

Con Nix y flakes habilitadas (y PostgreSQL, Valkey y S3 local en marcha):

```sh
nix develop
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm dev
```

Comandos principales:

- `pnpm dev`: servidor de desarrollo con recarga automática (carga `.env` si existe).
- `pnpm typecheck`: verificación de tipos con TypeScript.
- `pnpm build`: compila `src/` en `dist/`.
- `pnpm db:generate`: genera migraciones SQL versionadas en `drizzle/` con Drizzle Kit.
- `pnpm db:migrate`: aplica las migraciones SQL de `drizzle/` en desarrollo.
- `pnpm db:migrate:prod`: ejecuta `node dist/db/migrate.js` usando solo dependencias de producción (`pg` y `drizzle-orm`) y los archivos SQL de `drizzle/`.
- `pnpm test`: pruebas unitarias de configuración y rutas `/health` y `/ready`.
- `pnpm test:integration`: pruebas de integración contra PostgreSQL, Valkey y S3 local.

## Producción y Railway

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm db:migrate:prod
NODE_ENV=production pnpm start
```

Crea un servicio en Railway desde `nivek-sh/trunk-backend`, rama `main`, **sin dominio público** (accesible solo por red privada para `trunk-frontend`). Railpack instala las dependencias con la versión de pnpm declarada en `package.json`.

[`railway.json`](./railway.json) configura:

- `buildCommand`: `pnpm build`
- `preDeployCommand`: `node dist/db/migrate.js` (usa únicamente `DATABASE_URL`, dependencias de producción y la carpeta `drizzle/`, sin depender de que la API esté escuchando)
- `startCommand`: `node dist/index.js`
- `healthcheckPath`: `/ready`

Variables explícitas requeridas en Railway:

- `DATABASE_URL`: URL privada del servicio PostgreSQL en Railway.
- `VALKEY_URL`: URL privada del servicio Valkey en Railway (`redis://`, `rediss://`, `valkey://` o `valkeys://`).
- `VALKEY_TIMEOUT_MS`: tiempo límite en milisegundos para operaciones de caché (por defecto `1000`).
- `PG_POOL_MAX`, `PG_CONNECT_TIMEOUT_MS`, `PG_IDLE_TIMEOUT_MS`, `READY_DB_TIMEOUT_MS`: ajustes opcionales del pool y readiness.
- `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`: credenciales y destino del bucket S3 privado de pruebas.
- `S3_ENDPOINT` y `S3_FORCE_PATH_STYLE`: opcionales; omitir `S3_ENDPOINT` y usar `S3_FORCE_PATH_STYLE=false` en AWS S3 estándar.

## Decisión técnica

El fork de File Browser modela los archivos como rutas locales y recorre el sistema de archivos para mantener su índice. El diseño de Trunk parte de objetos de S3 y PostgreSQL como fuente de verdad. Cuando se implemente el catálogo en la fase 3, la API usará el cliente de Valkey con degradación transparente y el SDK de S3 para emitir URLs prefirmadas y transferir contenido directamente entre el navegador y S3. [AWS SDK para JavaScript y S3](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/migrate-s3.html)

Para esta API, Node.js permite compartir herramientas con el frontend y montar en Hono el handler de Better Auth dentro del mismo servicio en la fase 2. [Integración de Better Auth con Hono](https://better-auth.com/docs/integrations/hono)

## Licencia

[MIT](./LICENSE).
