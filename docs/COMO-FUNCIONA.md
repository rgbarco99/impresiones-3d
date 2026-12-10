# Cómo funciona (pensado para alguien que viene de SAPUI5)

## El stack, traducido a UI5

| Aquí | En UI5 | Para qué |
|---|---|---|
| **Vite** | UI5 Tooling (`ui5 serve`, `ui5 build`) | Servidor de desarrollo con recarga al instante y build optimizado |
| **Componente `.vue`** (`<template>` + `<script setup>` + `<style>`) | XML view + controller en un solo fichero | Cada pantalla o pieza reutilizable |
| **`ref()` / `reactive()`** | Propiedad de un `JSONModel` | Estado reactivo: cambias el valor y la vista se repinta |
| **`{{ valor }}` y `v-model`** | Binding `{/ruta}` y two-way binding | `v-model` en un input = binding bidireccional |
| **`computed()`** | Formatter / expression binding | Valor derivado, cacheado, que se recalcula solo cuando cambian sus dependencias |
| **`watch()`** | `attachPropertyChange` en el modelo | Reaccionar a un cambio con lógica propia |
| **Pinia store** | Modelo a nivel de Component + servicio | Estado compartido entre pantallas y las acciones que lo cambian |
| **vue-router** | `routing` del `manifest.json` | Rutas, guards (≈ `attachPatternMatched` con comprobaciones) |
| **Vuetify** | `sap.m` | Librería de controles (tablas, formularios, diálogos…) |
| **`defineProps`** | Propiedades de un control propio | Entrada de datos a un componente |

Diferencia clave: en Vue no hay `byId()` ni `getModel()`. El template se enlaza directamente
a variables del `<script setup>`, y TypeScript comprueba esos bindings al compilar.

## Dónde viven los datos

```
GitHub (privado) impresiones-3d-data/data/*.json   ← fuente de verdad
        ▲   │
  commit│   │ lectura del commit exacto
        │   ▼
IndexedDB del navegador: última versión + cola de cambios pendientes
        ▲   │
        │   ▼
Pinia store (oData) → pantallas
```

- **Leer**: al abrir la app se pide a qué commit apunta la rama (1 llamada). Si es el mismo que
  la caché local, no se descarga nada. Si no, se bajan todos los JSON de ese commit concreto.
- **Escribir**: cada cambio es una *operación* (alta/modificación, baja, ajustes) que va a una cola.
  A los ~0,8 s se aplica la cola sobre la última versión y se crea **un solo commit** con todos los
  ficheros tocados (API Git Data: árbol → commit → mover la rama sin forzar).
- **Dos dispositivos a la vez**: si el móvil guardó mientras el PC preparaba su commit, GitHub
  rechaza mover la rama (no es *fast-forward*). La app descarga lo nuevo, vuelve a aplicar su
  cola encima y reintenta. No se pisa nada.
- **Sin conexión**: la cola se guarda en IndexedDB y se sube sola al volver la red.
- **Historial**: cada guardado es un commit → historial completo y copia de seguridad gratis.

### Imágenes (placas del .3mf y fotos)

- Un `.3mf` es un ZIP. `src/lib/threemf.ts` lo abre en el navegador con `fflate` y solo
  descomprime los metadatos (`Metadata/model_settings.config`, `slice_info.config`) y los
  renders `Metadata/plate_N.png`; las mallas, que son casi todo el fichero, ni se tocan.
- `src/lib/images.ts` recorta el margen transparente del render, lo deja en un cuadrado de
  640 px como mucho y lo pasa a WebP (unos 10–30 KB).
- La imagen se guarda en `photos/<uuid>.webp` del repo de datos. Hasta que se guarda la
  impresión que la usa, espera en memoria; entonces sube **en el mismo commit** que el JSON
  (operación `file` de la cola; los binarios van como *blob* de la API Git Data).
- Para mostrarla: el repo es privado, así que un `<img src>` normal no sirve. `src/lib/photos.ts`
  la pide con el token, la guarda en IndexedDB y crea una URL `blob:`. Como el nombre nunca se
  repite, la copia local no caduca nunca.

Este patrón (cola de operaciones + reintento optimista) es el mismo que usan las apps
*offline-first*. En un proyecto SAP sería el equivalente a un *draft* local que se manda
al backend cuando hay conexión, con control de concurrencia por ETag.

## Seguridad

- `public/config/auth.json` (público) contiene el token de GitHub cifrado con AES-256-GCM.
  La clave se deriva de tu contraseña con PBKDF2-SHA256 (310 000 iteraciones), igual que en el portfolio.
- La contraseña es correcta si y solo si descifra el token (GCM es autenticado).
- El token es *fine-grained*: solo dos repos y solo permiso de contenido.
- "Recordar en este dispositivo" guarda la contraseña en `localStorage` de ese navegador.

## Tests

- `src/lib/sync.test.ts`: simula GitHub en memoria y comprueba commits, caché, cola offline
  y el caso de dos dispositivos guardando a la vez.
- `src/lib/crypto.test.ts`: cifrado y contraseña incorrecta.
- `src/domain/calc.test.ts`: tarifas por fecha y amortización.
