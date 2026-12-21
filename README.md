# Cartilla

Registro de vacunas y desparasitaciones de un refugio. La cartilla muestra el historial y la vigencia de cada aplicación. La vista Pendientes agrupa las faltantes y vencidas por tamaño y vacuna. La zona horaria es America/Mexico_City.

React, TypeScript y Vite sirven la interfaz. Un Worker de Cloudflare sirve los archivos y la API en el mismo dominio. Drizzle usa D1. Clerk autentica al propietario y a los familiares.

## Configuración

Usa Node 22.13 o posterior y npm. Desde la raíz del proyecto ejecuta

```sh
npm ci
cp wrangler.example.jsonc wrangler.jsonc
cp .env.example .dev.vars
```

Crea una aplicación de Clerk, habilita el acceso por invitación y crea tu usuario. Copia los valores de desarrollo en `.dev.vars`. El Worker verifica el token en cada petición a la cartilla.

| Variable | Valor |
| --- | --- |
| CLERK_PUBLISHABLE_KEY | Clave pública de la instancia de Clerk |
| CLERK_SECRET_KEY | Clave privada de esa misma instancia |
| OWNER_ID | ID de usuario de Clerk con edición, con prefijo user_ |
| VIEWER_IDS | IDs de usuarios de Clerk de solo lectura separados por comas. Puede quedar vacío |

Invita a tus familiares en Clerk y agrega sus IDs a VIEWER_IDS. El registro en Clerk por sí solo no da acceso a los datos. Las cuentas de desarrollo y producción tienen IDs propios.

## Prueba local

```sh
npm run db:local
npm run dev
```

Abre la dirección de Wrangler en localhost. El comando compila la interfaz antes de arrancar. Repite la compilación al cambiar el frontend. Comprueba que una cuenta invitada pueda leer, que el propietario pueda editar y que una cuenta fuera de la lista reciba un 403.

## Despliegue en Cloudflare

```sh
npx wrangler login
npx wrangler d1 create cartilla
```

Sustituye el UUID de ejemplo de `database_id` en `wrangler.jsonc` por el de la base creada. Conserva el binding DB y la carpeta de migraciones drizzle. Si Wrangler ofrece editar el archivo, evita duplicar el binding. Ejecuta

```sh
npm run db:remote
npm run deploy
```

En Cloudflare configura el dominio del Worker y en Clerk configura el dominio de producción correspondiente. La aplicación requiere las claves y el propietario para habilitar la API. Carga los valores de producción en los siguientes prompts de Wrangler.

```sh
npx wrangler secret put CLERK_PUBLISHABLE_KEY
npx wrangler secret put CLERK_SECRET_KEY
npx wrangler secret put OWNER_ID
npx wrangler secret put VIEWER_IDS
```

Omite el último comando si solo necesitas acceso de propietario. Abre el dominio, inicia sesión y comprueba ambos permisos. Para desplegar futuras versiones aplica primero las migraciones pendientes y luego ejecuta `npm run deploy`.

## Importación privada

El proyecto crea una base vacía. Guarda el respaldo SQL fuera del repositorio. Con las migraciones aplicadas, importa primero en local y verifica las fichas antes de repetir en producción.

```sh
npx wrangler d1 execute DB --local --file=../cartilla-datos.sql
npx wrangler d1 execute DB --remote --file=../cartilla-datos.sql
```

Mantén los archivos de datos, las claves y la configuración personal fuera del control de versiones.
