# Impresiones 3D

Registro de impresiones, filamentos, mantenimiento y costes de la Bambu Lab X2D.
Web estática (Vue 3 + Vuetify) publicada en GitHub Pages, sin backend: los datos viven
en un repositorio privado y se leen y escriben con la API de GitHub.

- App: https://rgbarco99.github.io/impresiones-3d/
- Datos: `rgbarco99/impresiones-3d-data` (privado)
- Cómo está hecho: [docs/COMO-FUNCIONA.md](docs/COMO-FUNCIONA.md)

## Puesta en marcha (una sola vez)

1. **Repo de datos**: crea `impresiones-3d-data`, **privado**, marcando *Add a README file*.
2. **Pages**: en este repo, *Settings → Pages → Source: GitHub Actions*.
3. **Token**: *GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token*.
   - Repository access: *Only select repositories* → `impresiones-3d` y `impresiones-3d-data`.
   - Permissions → Repository → **Contents: Read and write** (Metadata: Read se añade solo).
   - Apunta la fecha de caducidad.
4. Abre la app: como aún no hay acceso configurado, pide una contraseña (mín. 12 caracteres),
   el token y su caducidad. Comprueba el acceso a los dos repos, crea los ficheros de datos
   y publica `public/config/auth.json` con el token **cifrado** con tu contraseña.
5. En el móvil: abre la URL, entra con la contraseña y *Añadir a pantalla de inicio*.

## Desarrollo

```bash
npm install
npm run dev        # http://localhost:5173/impresiones-3d/
npm test           # tests unitarios (vitest)
npm run build      # comprobación de tipos + build de producción
```

## Estructura

```
src/
  config.ts            repos y rutas
  domain/              modelo de datos, valores por defecto, operaciones y cálculos
  lib/crypto.ts        AES-256-GCM + PBKDF2 (mismo formato que el portfolio)
  lib/github.ts        cliente mínimo de la API de GitHub (commits atómicos)
  lib/sync.ts          motor de sincronización (caché + cola de cambios)
  lib/cache.ts         IndexedDB (Dexie)
  stores/              Pinia: sesión y datos
  views/, components/  pantallas
```
