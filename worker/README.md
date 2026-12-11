# Buzón de pedidos de la tienda

La tienda es una página estática en GitHub Pages: puede leer el catálogo cifrado, pero no puede guardar nada. Cada pedido se envía a este buzón, un *worker* gratuito de Cloudflare, que:

1. comprueba que la invitación sigue activa (`data/customers.json`);
2. calcula el total con los precios del tier de esa persona publicados por última vez (`settings.shop.snapshot`) y rechaza el pedido si no coincide con lo que vio;
3. valida el código de descuento y sus usos (`data/discounts.json` y los pedidos anteriores);
4. añade el pedido a `data/orders.json` del repositorio privado. En la app aparece en **Ventas → Pedidos** y como aviso en Inicio.

El token de GitHub del buzón vive solo en Cloudflare como secreto: nunca llega al navegador. Solo tiene acceso al repositorio de datos. Admite como mucho 5 pedidos cada 10 minutos desde una misma conexión.

El plan gratuito de Workers permite 100.000 peticiones al día.

## Puesta en marcha (unos 10 minutos)

### 1. Token de GitHub solo para el buzón

1. GitHub → *Settings* → *Developer settings* → *Personal access tokens* → *Fine-grained tokens* → *Generate new token*.
2. Nombre: `buzon-impresiones`. Caducidad: la que se prefiera (hay que renovarlo al caducar).
3. *Repository access* → *Only select repositories* → `rgbarco99/impresiones-3d-data`.
4. *Permissions* → *Repository permissions* → *Contents*: **Read and write**. Nada más.
5. Generar y copiar el token (empieza por `github_pat_`).

Es un token distinto del de la app, para que el buzón no pueda tocar el repositorio público.

### 2. Worker en Cloudflare

1. Crear una cuenta gratuita en [dash.cloudflare.com](https://dash.cloudflare.com/sign-up).
2. *Compute (Workers)* → *Workers & Pages* → *Create* → *Start with Hello World!*
3. Nombre: `buzon-impresiones` → *Deploy*.
4. *Edit code*: borrar todo, pegar el contenido de [`buzon.js`](./buzon.js) → *Deploy*.

### 3. Variables del worker

En el worker → *Settings* → *Variables and Secrets* → *Add*:

| Nombre | Tipo | Valor |
|---|---|---|
| `GITHUB_TOKEN` | Secret | el token del paso 1 |
| `GITHUB_REPO` | Text | `rgbarco99/impresiones-3d-data` |
| `ALLOWED_ORIGINS` | Text | `https://rgbarco99.github.io` |

Guardar y volver a desplegar si Cloudflare lo pide.

### 4. Conectar la app

1. Copiar la dirección del worker (`https://buzon-impresiones.<cuenta>.workers.dev`).
2. App → **Ajustes → Tienda → Buzón de pedidos**: pegarla, **Guardar** y pulsar **Probar**. La respuesta debe decir «Buzón en marcha».
3. **Galería → Publicar tienda**. Así el catálogo publicado sabe adónde enviar los pedidos y el buzón tiene los precios.

## Actualizar el buzón

Cuando cambie `buzon.js` en este repositorio: abrir el worker → *Edit code* → pegar el nuevo contenido → *Deploy*. Las variables se conservan.

`buzon.js` se genera desde `worker/src/index.ts` con `npm run build:worker`. Las reglas del pedido están en `src/domain/shop.ts` y son las mismas que usa la tienda.

## Si algo falla

- **«Sin respuesta del buzón» al probar**: revisar la dirección y que `ALLOWED_ORIGINS` contenga exactamente `https://rgbarco99.github.io` (sin barra final).
- **«El buzón no pudo hablar con GitHub»**: token caducado, mal copiado o sin permiso *Contents: Read and write* sobre `impresiones-3d-data`.
- **«La tienda no está publicada todavía»**: falta pulsar **Publicar tienda** en Galería.
