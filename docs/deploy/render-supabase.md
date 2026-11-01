# Desplegar el API de FlavorView gratis: Render + Supabase

Esta guía publica `web-be` (el API) **solo para pruebas**:

| Pieza | Servicio | Plan |
|---|---|---|
| API (NestJS) | Render, *Web Service* de Node | Free |
| Base de datos Postgres | Supabase | Free |
| Modelos 3D (`.glb`, `.usdz`) y fotos de escaneo | Supabase Storage (por su API compatible con S3) | Free |
| Las tres apps (menú, admin, consola) | Vercel | Ver `web-fe/docs/deploy/despliegue-gratis.md` |

Las apps de Vercel son BFF: el navegador nunca llama al API. Lo único que el navegador descarga directo son los **modelos 3D públicos**, y esos salen de Supabase Storage, no del API.

Tu PC no hace de servidor. Solo la usas una vez para crear el usuario root (paso 6). El desarrollo local no cambia: Postgres local, `STORAGE_DRIVER=local` y `yarn start:dev`, sin Docker.

> Todo lo que va entre `<...>` es un marcador que tienes que cambiar por tu valor. **Nunca pegues secretos reales en este documento ni en Git.**

---

## 0. Antes de empezar

- Una cuenta de GitHub con el repo `web-be` subido.
- Cuentas gratis en <https://supabase.com> y <https://render.com>.
- Node 22 en tu PC (el mismo que usa el proyecto).
- Para generar secretos, usa este comando. Ejecútalo una vez por cada secreto y guarda cada resultado en un gestor de contraseñas:

  ```bash
  node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
  ```

---

## 1. Supabase: crear el proyecto

1. En Supabase, elige **New project**.
2. Ponle un nombre, por ejemplo `flavorview-test`.
3. Elige una **contraseña de base de datos** larga y guárdala. Te hará falta para `DATABASE_URL`.
4. Elige una **región** cercana a la de Render. El blueprint usa `oregon`, así que una región de EE. UU. oeste es la más cercana.
5. Espera a que el proyecto termine de crearse.
6. Anota el **project ref**. Es el identificador que aparece en la URL del panel (`https://supabase.com/dashboard/project/<ref>`) y en la URL del proyecto (`https://<ref>.supabase.co`).

### 1.1 La cadena de conexión: *Session pooler*, puerto 5432

En el proyecto, pulsa **Connect**, arriba. Ahí verás tres opciones:

| Opción | Puerto | ¿Sirve desde Render? |
|---|---|---|
| Direct connection (`db.<ref>.supabase.co`) | 5432 | **No.** En el plan gratis solo funciona por IPv6, y la salida de Render es IPv4. |
| **Session pooler** (`aws-<n>-<region>.pooler.supabase.com`) | **5432** | **Sí. Usa esta.** |
| Transaction pooler | 6543 | **No.** No admite *prepared statements* ni conserva la sesión, y TypeORM los usa en sus consultas y transacciones. |

Copia la cadena del **Session pooler**. Tiene esta forma:

```
postgresql://postgres.<ref>:<db-password>@aws-<n>-<region>.pooler.supabase.com:5432/postgres
```

- El usuario es `postgres.<ref>`, no solo `postgres`.
- Copia el host tal cual. Supabase indica que no se puede deducir de la región.
- Si tu contraseña tiene caracteres como `@`, `:`, `/`, `#` o `?`, escríbelos codificados (`%40`, `%3A`, `%2F`, `%23`, `%3F`), o elige una contraseña sin ellos.
- **No le agregues `?sslmode=...`.** El TLS lo activa `DB_SSL=true`. Si la URL trae `sslmode`, el driver `pg` exige verificar el certificado de Supabase y la conexión falla.

Fuente: <https://supabase.com/docs/guides/database/connecting-to-postgres>. Ahí se explica que el pooler compartido es IPv4 en todos los planes, que la conexión directa es IPv6 en el plan Free y que el modo transacción no admite *prepared statements*.

### 1.2 Crear los dos buckets

Ve a **Storage → New bucket**:

| Bucket | ¿Público? | Contenido | Restricciones recomendadas |
|---|---|---|---|
| `models` | **Sí** (activa *Public bucket*) | `.glb` y `.usdz` de los platos | Tipos: `model/gltf-binary`, `model/vnd.usdz+zip`. Tamaño máximo: 10 MB |
| `scan-photos` | **No** (déjalo privado) | Fotos JPEG de la captura | Tipo: `image/jpeg`. Tamaño máximo: 5 MB |

**Por qué hay dos buckets.** En un bucket público, cualquiera con la URL puede descargar cualquier archivo. Las fotos de captura no deben quedar expuestas, así que el API las manda siempre al bucket **privado**. Decide por la ruta del archivo: si la clave tiene un segmento `photos` (`scans/<uuid>/photos/3.jpg`), va al bucket privado, y todo lo demás va al público. Es la misma regla con la que el driver local se niega a servir `/files/.../photos/...`. El API no arranca si `S3_PRIVATE_BUCKET` falta o es igual a `S3_BUCKET`. Las fotos nunca tienen URL pública: el API las lee con sus llaves S3 para enviarlas a KIRI y luego las borra.

Fuente sobre buckets públicos y privados: <https://supabase.com/docs/guides/storage/buckets/fundamentals>.

### 1.3 Las llaves S3 de Storage

1. Ve a **Project Settings → Storage → S3 Connection** (o **Storage → Settings**).
2. Anota el **Endpoint** y la **Region**. El endpoint tiene esta forma:
   - `https://<ref>.storage.supabase.co/storage/v1/s3`, el host directo que recomienda Supabase;
   - o `https://<ref>.supabase.co/storage/v1/s3`.

   Los dos funcionan. Usa el que te muestre el panel.
3. En **S3 Access Keys**, pulsa **New access key** y guarda el *Access key ID* y el *Secret access key*. El secreto solo se muestra una vez.

> Estas llaves dan **acceso total a todos los buckets y se saltan las políticas RLS**. Van solo en Render, nunca en el frontend ni en Git.

Fuente: <https://supabase.com/docs/guides/storage/s3/authentication>. El ejemplo de `aws-sdk-js` de esa página usa `forcePathStyle: true`. El API ya lo activa cuando hay `S3_ENDPOINT`.

### 1.4 La URL pública de los modelos

Los archivos del bucket público se sirven así (<https://supabase.com/docs/guides/storage/serving/downloads>):

```
https://<ref>.supabase.co/storage/v1/object/public/<bucket>/<ruta>
```

Por eso la base pública del API es:

```
S3_PUBLIC_BASE_URL=https://<ref>.supabase.co/storage/v1/object/public/models
```

Así, un modelo queda en `https://<ref>.supabase.co/storage/v1/object/public/models/scans/<uuid>/model.glb`. El API lo sube con `Content-Type: model/gltf-binary` (o `model/vnd.usdz+zip`) y `Cache-Control: public, max-age=31536000, immutable`. Cada escaneo tiene un uuid propio y un modelo nunca se reescribe. Las fotos se suben como `image/jpeg` con `private, no-cache`, porque una foto repetida reemplaza a la anterior.

**CORS para `<model-viewer>`.** La documentación oficial de Supabase no tiene una página que lo diga explícitamente. Lo que sí se puede comprobar es el código público de Supabase: el servidor de Storage delega CORS a su gateway (<https://github.com/supabase/storage/blob/master/src/app.ts>: "kong should take care of cors"), y en la configuración de ese gateway la ruta `storage-v1` tiene el plugin `cors` sin restricciones, cuyo valor por defecto es `Access-Control-Allow-Origin: *` (<https://github.com/supabase/supabase/blob/master/docker/volumes/api/kong.yml>). **Compruébalo tú en el paso 7.3** antes de dar por bueno el visor 3D.

---

## 2. Render: crear el servicio desde el blueprint

El archivo `render.yaml`, en la raíz de `web-be`, define **un** Web Service gratis:

- **Build:**
  1. `yarn install --frozen-lockfile --production=false`. Usa yarn 1 con el lockfile congelado e instala también las devDependencies, porque el CLI de Nest compila y Render define `NODE_ENV=production`.
  2. `yarn build`.
  3. Instala `usd-core==26.5`, el convertidor a USDZ, con `pip install --target .python-packages`.
- **Start:** primero corre las migraciones pendientes y después `node dist/main.js`. El API escucha en el `PORT` que asigna Render.
- **Health check:** `GET /health`. Es público, responde `{"status":"ok"}` y no toca la base de datos.

**Por qué no hace falta un Dockerfile.** Los *native runtimes* de Render, incluido Node, traen `python3-dev`, `python3-pip` y `python3-setuptools`, tanto en el build como en la ejecución, sobre Debian 12 (<https://render.com/docs/native-runtimes>). `usd-core` 26.5 publica *wheels* `manylinux_2_28_x86_64` para CPython 3.9 a 3.14 (<https://pypi.org/project/usd-core/26.5/>), así que se instala sin compilar. Se instala con `--target` en `.python-packages`, dentro del proyecto, porque Debian no permite instalar paquetes en el Python del sistema. El *start* pasa `PYTHONPATH="$PWD/.python-packages"`, y el API llama a `python3`: es el valor por defecto de `USD_PYTHON_BIN` fuera de Windows, mientras que en Windows sigue siendo `py`. Si en los logs de arranque aparece `USDZ converter ready`, el convertidor funciona.

Pasos:

1. En Render, ve a **New → Blueprint** y conecta tu GitHub.
2. Elige el repo `web-be`. Render detecta `render.yaml`.
3. Render te pide los valores de las variables con `sync: false`. Llénalas con la tabla de la sección 3. Las que tienen un valor fijo en el blueprint ya vienen puestas.
4. Pulsa **Apply**. Render compila y despliega. El primer build tarda varios minutos.
5. Anota la URL del servicio: `https://<servicio>.onrender.com`. Ese es tu `<api>`.

> Render solo pide las variables `sync: false` **al crear** el blueprint. Si después agregas una variable nueva, tienes que ponerla a mano en **Environment** (<https://render.com/docs/blueprint-spec>).

**`PUBLIC_API_URL` depende de la URL del servicio.** No la conoces hasta crearlo. Déjala vacía en la creación (o pon el nombre que vas a usar) y, cuando tengas la URL, ponla en **Environment**. Render redespliega solo.

---

## 3. Variables de entorno de Render

| Variable | Valor | Notas |
|---|---|---|
| `NODE_ENV` | `production` | Viene del blueprint. Apaga GraphiQL y la introspección. |
| `NODE_VERSION` | `22` | Viene del blueprint. |
| `DATABASE_URL` | `postgresql://postgres.<ref>:<db-password>@<pooler-host>:5432/postgres` | Del *Session pooler*, puerto 5432, sin `sslmode`. Tiene prioridad sobre `POSTGRES_*`. |
| `DB_SSL` | `true` | Viene del blueprint. Supabase exige TLS. |
| `DB_POOL_MAX` | `3` | Viene del blueprint. El pooler gratis tiene pocas conexiones y la CLI de migraciones abre las suyas. |
| `ACCESS_TOKEN_SECRET` | `<secreto-1>` | Al menos 32 caracteres. |
| `REFRESH_TOKEN_SECRET` | `<secreto-2>` | Distinto del anterior. |
| `FLAVORVIEW_INTERNAL_SECRET` | `<secreto-3>` | Al menos 32 caracteres. Es **obligatorio** en producción y debe ser **el mismo** en las tres apps de Vercel. |
| `CORS_ORIGINS` | *(vacío)* | Las apps son BFF y el navegador no llama al API. Déjalo vacío. |
| `STORAGE_DRIVER` | `s3` | Viene del blueprint. |
| `S3_ENDPOINT` | `https://<ref>.storage.supabase.co/storage/v1/s3` | El del panel (paso 1.3). |
| `S3_REGION` | `<region>` | La del panel, por ejemplo `us-west-1`. |
| `S3_BUCKET` | `models` | Viene del blueprint. Es el bucket público. |
| `S3_PRIVATE_BUCKET` | `scan-photos` | Viene del blueprint. Es el bucket privado y debe ser distinto de `S3_BUCKET`. |
| `S3_ACCESS_KEY_ID` | `<access-key-id>` | Paso 1.3. |
| `S3_SECRET_ACCESS_KEY` | `<secret-access-key>` | Paso 1.3. |
| `S3_PUBLIC_BASE_URL` | `https://<ref>.supabase.co/storage/v1/object/public/models` | Sin `/` al final. |
| `PHOTOGRAMMETRY_PROVIDER` | `fake` para la primera prueba, luego `kiri` | Con `kiri`, **cada escaneo enviado cuesta 1 crédito de KIRI (US$1)**. |
| `KIRI_API_KEY` | `<kiri-api-key>` | Obligatoria si el proveedor es `kiri`. |
| `PUBLIC_API_URL` | `https://<servicio>.onrender.com` | Activa el webhook de KIRI. Si la pones, también es obligatoria `KIRI_WEBHOOK_SECRET`. |
| `KIRI_WEBHOOK_SECRET` | `<secreto-4>` | Al menos 32 caracteres, solo `A-Z a-z 0-9 _ -`. Genéralo con `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `SCAN_WORKER_CLAIM_BATCH_SIZE` | `1` | Viene del blueprint. Procesa un escaneo a la vez. |
| `MODEL_WORKER_MAX_CONCURRENT_JOBS` | `1` | Viene del blueprint. Usa un solo hilo de optimización del modelo a la vez. |
| `MODEL_WORKER_MAX_HEAP_MB` | `256` | Viene del blueprint. Es el tope de memoria de ese hilo. |

**No van en Render:** `ROOT_USER_*`, que solo se usan una vez desde tu PC (paso 6); `POSTGRES_*`, que se reemplazan por `DATABASE_URL`; y `STORAGE_LOCAL_*`, que son solo para desarrollo. `TRUST_PROXY_HOPS` es opcional: las llamadas de las apps ya traen la IP real del usuario gracias a `FLAVORVIEW_INTERNAL_SECRET`.

---

## 4. Migraciones

No hay que hacer nada: el *start command* corre `migration:run` antes de levantar el API, en cada arranque. Si no hay migraciones pendientes, termina en segundos.

Se corren en el arranque porque el plan gratis de Render no tiene *pre-deploy command* (<https://render.com/docs/deploys>: "available for paid web services") ni Shell (<https://render.com/docs/free>).

En los logs del primer deploy deberías ver las migraciones aplicadas y luego `GraphQL ready`.

## 5. Primer arranque: qué revisar en los logs

En Render, abre **Logs** y busca estas líneas:

- `USDZ converter ready: python3 {"usdVersion": "0.26.5", ...}`. Si dice `USDZ converter unavailable`, falló la instalación de `usd-core` en el build: revisa el log del build.
- `GraphQL ready at ...`.
- Si el API se cae al arrancar con `Config validation error`, el mensaje dice qué variable falta. Nunca muestra el valor de los secretos.

## 6. Crear el usuario root (una sola vez, desde tu PC)

El seed crea los roles y el primer usuario `root`. Es idempotente: si el email ya existe, no lo toca. El plan gratis de Render no tiene Shell, así que lo corres desde tu PC contra Supabase. Tu PC no queda como servidor, solo ejecuta un comando.

1. En `web-be`, crea el archivo `.env.supabase`. Ya está en `.gitignore`, así que **no se sube a Git**:

   ```dotenv
   NODE_ENV=production
   DATABASE_URL=postgresql://postgres.<ref>:<db-password>@<pooler-host>:5432/postgres
   DB_SSL=true
   ROOT_USER_EMAIL=<tu-email>
   ROOT_USER_PASSWORD=<contraseña-nueva-de-root>
   ROOT_USER_FIRST_NAME=<nombre>
   ROOT_USER_LAST_NAME=<apellido>
   ```

   Usa una contraseña **nueva**, distinta de la de desarrollo: al menos 12 caracteres, con mayúscula, minúscula y número.

2. Espera a que el primer deploy de Render esté **Live**, porque las migraciones ya tienen que estar aplicadas. Después ejecuta:

   ```bash
   yarn seed:run:supabase
   ```

   El comando compila y corre `dist/database/seed.js` con `.env.supabase`. Debe terminar con `Seeders finished`.

3. Borra `ROOT_USER_PASSWORD` de `.env.supabase`, o el archivo entero. Ya no hace falta.

## 7. Verificar

### 7.1 Health

```bash
curl https://<servicio>.onrender.com/health
# {"status":"ok"}
```

La primera llamada puede tardar alrededor de un minuto si el servicio estaba dormido (ver sección 10).

### 7.2 GraphQL

```bash
curl -X POST https://<servicio>.onrender.com/graphql \
  -H "content-type: application/json" \
  -d '{"query":"{ ping }"}'
# {"data":{"ping":"pong"}}
```

### 7.3 Storage: subir un modelo y abrir su URL pública

Esta prueba no gasta créditos de KIRI.

1. En Supabase, ve a **Storage → models → Upload file** y sube un `.glb` de prueba, por ejemplo `test/fixtures/plate.glb` del repo, dentro de una carpeta `prueba/`.
2. Ábrelo en el navegador:

   ```
   https://<ref>.supabase.co/storage/v1/object/public/models/prueba/plate.glb
   ```

   Debe descargarse.
3. Revisa las cabeceras CORS que necesita `<model-viewer>`:

   ```bash
   curl -sI -H "Origin: https://<menu>.vercel.app" \
     https://<ref>.supabase.co/storage/v1/object/public/models/prueba/plate.glb
   ```

   Busca `access-control-allow-origin: *` (o tu origen). Si no aparece, el visor 3D de las apps no podrá cargar el modelo. Revisa la configuración de CORS del proyecto en Supabase antes de seguir.
4. Comprueba también que las fotos son privadas. Esta URL debe responder con un error (400 o 404), nunca con la foto:

   ```
   https://<ref>.supabase.co/storage/v1/object/public/scan-photos/<cualquier-ruta>
   ```

### 7.4 Flujo completo sin gastar créditos

1. Deja `PHOTOGRAMMETRY_PROVIDER=fake`.
2. Desde el admin en Vercel, haz un escaneo de un plato. El proveedor falso devuelve el modelo de prueba unos 20 segundos después.
3. Cuando el escaneo esté listo, aplícalo al plato y abre el menú: el modelo se carga desde `https://<ref>.supabase.co/storage/v1/object/public/models/scans/<uuid>/model.glb`.
4. En **Storage → scan-photos** verás las fotos de la captura **solo mientras** el escaneo se procesa. Después se borran.
5. Cuando todo funcione, cambia a `PHOTOGRAMMETRY_PROVIDER=kiri` y pon `KIRI_API_KEY`.

## 8. Webhook de KIRI

1. En Render, pon `PUBLIC_API_URL=https://<servicio>.onrender.com` y `KIRI_WEBHOOK_SECRET=<secreto-4>`.
2. En el panel de desarrollador de KIRI Engine, configura la URL del webhook:

   ```
   https://<servicio>.onrender.com/webhooks/kiri/<secreto-4>
   ```

   El secreto va en la ruta. No lo compartas.
3. El webhook solo acelera el aviso. Si falla, el worker sigue consultando el estado a KIRI cada 15 segundos.

Docs de KIRI: <https://docs.kiriengine.app/category/webhooks/>. KIRI reintenta 3 veces con espera creciente si no recibe un 200.

## 9. Las apps de Vercel

En `web-fe/docs/deploy/despliegue-gratis.md`, `<api>` es `https://<servicio>.onrender.com`:

| Variable de Vercel | Valor |
|---|---|
| `FLAVORVIEW_API_URL` (menú, admin, consola) | `https://<servicio>.onrender.com/graphql` |
| `FLAVORVIEW_INTERNAL_SECRET` (las tres) | El mismo `<secreto-3>` de Render |
| `FLAVORVIEW_FILES_URL` (menú y admin) | `https://<ref>.supabase.co/storage/v1/object/public/models` |

`FLAVORVIEW_FILES_URL` **ya no es `<api>/files`**: con `STORAGE_DRIVER=s3`, el API no sirve `/files` y los modelos salen de Supabase. Debe ser idéntica a `S3_PUBLIC_BASE_URL`. Como es https, el admin y el API la aceptan sin cambios de código: las reglas `isAllowedModelUrl` del admin y `assertModelUrlsAllowed` del API aceptan cualquier URL https, y `MODEL_URL_PATTERNS` solo mira que termine en `.glb` o `.usdz`.

## 10. Límites del plan gratis (solo para pruebas)

Los límites gratis **cambian a menudo**. Revisa los actuales en <https://render.com/pricing>, <https://render.com/docs/free> y <https://supabase.com/pricing>.

**Render se duerme.** Un servicio gratis se apaga tras **15 minutos sin tráfico entrante** y tarda **alrededor de un minuto** en despertar con la siguiente petición (<https://render.com/docs/free>). Esto implica:

- La primera visita al menú, al admin o a la consola después de un rato es lenta.
- El worker de escaneos **se pausa** mientras el servicio duerme, porque sus consultas a KIRI son tráfico de salida y no lo mantienen despierto.
- Al despertar, nada se pierde:
  - La cola de escaneos vive en la tabla `dish_scans`.
  - Un escaneo que quedó a medias tenía un *lease* de 2 minutos (`locked_until`). Ese lease ya expiró, así que el worker lo retoma en su siguiente tick, a los 5 segundos.
  - Los reintentos pendientes (`next_attempt_at`) se respetan.
  - El paso que crea el trabajo en KIRI nunca se repite solo, así que no se cobra dos veces.
- El **webhook de KIRI despierta el servicio** cuando el modelo está listo. Si la primera entrega llega mientras arranca, KIRI reintenta, y el worker igual consulta el estado al despertar.
- Un escaneo que pasa **más de 2 horas** procesándose se marca como fallido por *timeout*, aunque la causa sea que el servicio estuvo dormido.
- Las 750 horas gratis al mes por workspace alcanzan para un servicio encendido todo el mes. Un servicio dormido no consume horas.
- No hay disco persistente: los archivos locales se pierden en cada reinicio. Por eso todo va a Supabase Storage.

**512 MB de RAM.** El blueprint limita el trabajo a un escaneo y un hilo de optimización a la vez, con 256 MB de heap para ese hilo. Las fotos de un escaneo se cargan en memoria para enviarlas a KIRI. Una captura de muchas fotos grandes puede acercarse al límite. Si Render reinicia el servicio por memoria, el escaneo se reintenta solo, pero en el plan gratis es esperable que alguno falle.

**Supabase:**

- Los proyectos gratis **se pausan tras 1 semana sin actividad**. Se reactivan desde el panel. Mientras están en pausa, el API no conecta.
- Límites al momento de escribir esto: 500 MB de base de datos, 1 GB de archivos, 5 GB de egress al mes, archivos de hasta 50 MB y 2 proyectos activos.
- Cada vista de un modelo 3D consume egress.

**Para producción** hace falta un plan de pago: un servicio que no se duerma, más memoria, backups y llaves rotadas.

## 11. Problemas comunes

| Síntoma | Causa probable |
|---|---|
| `ENETUNREACH` o timeout al conectar a la base | Usaste la conexión directa (`db.<ref>.supabase.co`, solo IPv6). Usa el *Session pooler*. |
| `prepared statement ... does not exist` o errores raros en transacciones | Usaste el puerto 6543 (*Transaction pooler*). Usa el 5432 del *Session pooler*. |
| `self-signed certificate in certificate chain` | La URL trae `?sslmode=require`. Quítalo y deja `DB_SSL=true`. |
| `Without DATABASE_URL the API requires ...` | Falta `DATABASE_URL` en Render. |
| `S3_PRIVATE_BUCKET must differ from S3_BUCKET` | Pusiste el mismo bucket para los modelos y las fotos. |
| `SignatureDoesNotMatch` o `InvalidAccessKeyId` | `S3_REGION`, `S3_ENDPOINT` o las llaves no coinciden con las del panel de Supabase. |
| El modelo no carga en el visor y la consola del navegador muestra un error de CORS | Revisa el paso 7.3. |
| `USDZ converter unavailable` | Falló el `pip install` del build. Revisa el log del build. |
| El admin rechaza el modelo | `FLAVORVIEW_FILES_URL` es distinta de `S3_PUBLIC_BASE_URL`, o no es https. |
