# Cartilla

Registro de vacunas y desparasitaciones de un refugio. La cartilla muestra el historial y la vigencia de cada aplicación. La vista Pendientes agrupa las faltantes y vencidas por tamaño y vacuna. La zona horaria es America/Mexico_City. Cada perrito puede llevar una foto, y la interfaz sigue el tema claro u oscuro del sistema.

React, TypeScript y Vite sirven la interfaz. Un Worker de Cloudflare sirve los archivos y la API en el mismo dominio. Drizzle usa D1. Las fotos viven en R2. Clerk autentica al propietario y a los familiares.

## Configuración

Usa Node 22.19 o posterior y npm. Desde la raíz del proyecto ejecuta

```sh
npm ci
cp wrangler.example.jsonc wrangler.jsonc
cp .env.example .dev.vars
```

Crea una aplicación de Clerk, deja el registro en modo restringido (Configure → Restrictions → Sign-up mode: Restricted) y crea tu usuario. Copia los valores de desarrollo en `.dev.vars`. El Worker verifica el token en cada petición a la cartilla.

| Variable | Valor |
| --- | --- |
| CLERK_PUBLISHABLE_KEY | Clave pública de la instancia de Clerk |
| CLERK_SECRET_KEY | Clave privada de esa misma instancia |
| OWNER_ID | ID de usuario de Clerk con edición, con prefijo user_ |
| VIEWER_IDS | Opcional. Lectores de la configuración anterior, separados por comas. Se migran a D1 y después puede quedar vacío |

Los lectores se administran desde la vista Accesos, como se explica más abajo. El registro en Clerk por sí solo no da acceso a los datos. Las cuentas de desarrollo y producción tienen IDs propios.

## Prueba local

```sh
npm run db:local
npm run dev
```

Abre la dirección de Wrangler en localhost. El comando compila la interfaz antes de arrancar. Repite la compilación al cambiar el frontend. Comprueba que una cuenta invitada pueda leer, que el propietario pueda editar y que una cuenta sin invitación reciba un 403.

Las pruebas automáticas usan una D1 y un R2 locales en memoria y un Clerk simulado. No necesitan claves ni red.

```sh
npm test
```

## Despliegue en Cloudflare

```sh
npx wrangler login
npx wrangler d1 create cartilla
npx wrangler r2 bucket create cartilla-fotos
```

Sustituye el UUID de ejemplo de `database_id` en `wrangler.jsonc` por el de la base creada. Conserva los bindings DB y PHOTOS y la carpeta de migraciones drizzle. Si Wrangler ofrece editar el archivo, evita duplicar el binding. Ejecuta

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

Omite el último comando si no tienes lectores de la configuración anterior. Abre el dominio, inicia sesión y comprueba ambos permisos. Para desplegar futuras versiones aplica primero las migraciones pendientes con `npm run db:remote` y luego ejecuta `npm run deploy`.

## Accesos

El propietario abre la vista Accesos para invitar lectores por correo, revocar invitaciones y quitar accesos. Los cambios aplican en la siguiente petición, sin tocar la configuración ni redesplegar.

1. Cartilla registra la invitación en D1 y pide a Clerk que envíe el correo. La invitación lleva en su `publicMetadata` un identificador que solo el servidor puede escribir.
2. La persona abre el enlace, llega a Cartilla y crea su cuenta con el formulario de Clerk. Clerk copia ese identificador a su usuario.
3. En su primera petición el Worker lee al usuario desde la API de Clerk. Comprueba que la invitación siga pendiente en D1 y que el correo invitado sea uno de sus correos verificados. Si todo coincide, la da de alta como lectora. Los reintentos no duplican el alta.

Si el correo ya tiene cuenta en Clerk, Cartilla le da acceso directo sin enviar invitación. Las invitaciones vencen a los 30 días y desde Accesos se pueden reenviar. Al reenviar, el enlace anterior deja de servir.

Quitar el acceso marca la baja en D1 y la conserva. Ni un enlace antiguo ni `VIEWER_IDS` devuelven el acceso por sí solos; para devolverlo hay que volver a invitar a la persona.

### Migración de VIEWER_IDS

Al desplegar esta versión, las cuentas de `VIEWER_IDS` se copian a D1 la primera vez que entran o que el propietario abre Accesos. Cuando todas aparezcan en la lista, vacía el secreto con `npx wrangler secret put VIEWER_IDS` y un valor vacío. Mientras tanto se conservan las bajas que registres en Accesos.

## Fotos

El propietario agrega, cambia o quita la foto desde la ficha del perrito. Los lectores solo la ven. Hay una foto por perrito.

El navegador reduce la imagen antes de subirla: una versión de hasta 1200 px y una miniatura de 160 px, ambas en JPEG y sin los metadatos del original, como la ubicación. Se guardan en un bucket privado de R2 y D1 conserva solo su identificador. El Worker las entrega con los mismos permisos que la cartilla, así que el bucket no necesita acceso público ni dominio. El dispositivo no las conserva al cerrar la aplicación.

Al cambiar o quitar una foto, el Worker borra la anterior de R2. Los respaldos SQL de D1 no incluyen las fotos.

En una instalación que ya existía, crea el bucket y agrega `r2_buckets` a `wrangler.jsonc`, como en `wrangler.example.jsonc`, antes de desplegar.

## Google Sign-In en producción

Google Sign-In solo sirve para identificar a la persona. El acceso lo sigue dando la invitación: Clerk en modo restringido no deja registrarse a quien no fue invitado, y Cartilla responde 403 a cualquier cuenta que no esté dada de alta en D1. La persona debe entrar con la cuenta de Google cuyo correo recibió la invitación.

Los pasos los hace el operador en las consolas de Google y Clerk. Los nombres de ejemplo son genéricos.

1. **Proyecto en Google Cloud.** Crea un proyecto en Google Cloud Console y abre Google Auth Platform.
2. **Branding.** Escribe el nombre de la aplicación, un correo de soporte, la página principal (por ejemplo `https://cartilla.example.com`), la política de privacidad y el dominio autorizado (`example.com`). El dominio debe estar verificado en Google Search Console.
3. **Audience.** Elige el tipo External.
4. **Data access.** Usa solo los permisos básicos `openid`, `email` y `profile`. Con ellos Google no exige la revisión de permisos sensibles.
5. **Cliente OAuth.** En Clients crea uno de tipo Web application. En la instancia de producción de Clerk, abre Configure → SSO connections, agrega Google y activa *Use custom credentials*. Copia la *Authorized redirect URI* que muestra Clerk (tiene la forma `https://clerk.example.com/v1/oauth_callback`) y pégala en el cliente de Google.
6. **Credenciales en Clerk.** Pega el Client ID y el Client Secret de Google en Clerk y activa Google para el registro y el inicio de sesión. Las instancias de producción de Clerk no aceptan las credenciales compartidas de desarrollo.
7. **Publicación.** En Audience cambia el estado de *Testing* a *In production* con *Publish app*. Mientras esté en *Testing* solo entran las cuentas añadidas como usuarios de prueba, con un máximo de 100. Si Google pide verificar la marca, por ejemplo al subir un logotipo, la aplicación sigue funcionando y el nombre y el logotipo aparecen cuando termina la verificación.

El Client Secret vive solo en Clerk. No lo copies a este repositorio, a `.dev.vars`, a `wrangler.jsonc` ni a los secretos del Worker, que no lo necesita.

Para probar el acceso de una persona invitada:

1. Invita desde Accesos una cuenta de Google de prueba.
2. Abre el enlace del correo en una ventana privada y elige continuar con Google.
3. Comprueba que entra en modo de solo lectura y que aparece en la lista de lectores.
4. Repite con una cuenta de Google sin invitación: Clerk no la deja registrarse y, si ya tuviera cuenta, Cartilla responde 403.

En la app instalada en iPhone, comprueba también el inicio con Google. Si la hoja de Google no regresa a la app con la sesión iniciada, entra con el código por correo dentro de la app.

## Importación privada

El proyecto crea una base vacía. Guarda el respaldo SQL fuera del repositorio. Con las migraciones aplicadas, importa primero en local y verifica las fichas antes de repetir en producción.

```sh
npx wrangler d1 execute DB --local --file=../cartilla-datos.sql
npx wrangler d1 execute DB --remote --file=../cartilla-datos.sql
```

Mantén los archivos de datos, las claves y la configuración personal fuera del control de versiones.
