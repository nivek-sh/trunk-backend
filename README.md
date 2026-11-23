# Trunk Backend

API de Trunk con Node.js 26 LTS, TypeScript y Hono. `GET /health` devuelve `{"status":"ok"}` para verificar que el servicio responde.

## Desarrollo

Con Nix y las flakes habilitadas, ejecuta en la raíz del repositorio:

```sh
nix develop
pnpm install --frozen-lockfile
pnpm dev
```

La API queda disponible en `http://localhost:4000/health`. Ejecuta `pnpm typecheck` para verificar los tipos.

## Producción y Railway

```sh
pnpm install --frozen-lockfile
pnpm build
NODE_ENV=production pnpm start
```

Crea un servicio en Railway desde `nivek-sh/trunk-backend`, rama `main`. Railpack instala las dependencias con la versión de pnpm que declara `package.json`. El archivo `railway.json` configura `pnpm build`, el arranque con `node dist/index.js` y la comprobación en `/health`. El servidor se enlaza a todas las interfaces y usa el `PORT` de Railway. En local, el puerto por defecto es `4000`.

## Decisión técnica

El fork de File Browser modela los archivos como rutas locales y recorre el sistema de archivos para mantener su índice. El diseño de Trunk parte de objetos de S3. Cuando se implemente el almacenamiento, la API podrá listar y autorizar operaciones con el SDK de S3 y emitir URLs prefirmadas para que el navegador transfiera los archivos directamente con el almacén. [AWS SDK para JavaScript y S3](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/migrate-s3.html)

Go ofrece un binario compilado y es una opción para futuros procesos intensivos en CPU, como la generación de vistas previas, si las mediciones lo justifican. Para esta API, Node.js permite compartir herramientas con el frontend y montar en Hono el handler de Better Auth dentro del mismo servicio. La autenticación y las operaciones con S3 se incorporarán en etapas posteriores. [Integración de Better Auth con Hono](https://better-auth.com/docs/integrations/hono)
