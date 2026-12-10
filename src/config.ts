/* Repository coordinates.
   - APP_REPO (public): app source, encrypted auth config and, later, the public gallery.
   - DATA_REPO (private): JSON collections and photos. */

export const GITHUB_OWNER = 'rgbarco99'
export const APP_REPO = 'impresiones-3d'
export const DATA_REPO = 'impresiones-3d-data'
export const BRANCH = 'main'

/* Source path inside APP_REPO. Vite copies public/ to the build output,
   so Pages serves it at <base>/config/auth.json. */
export const AUTH_CONFIG_SOURCE_PATH = 'public/config/auth.json'
export const AUTH_CONFIG_URL = `${import.meta.env.BASE_URL}config/auth.json`
