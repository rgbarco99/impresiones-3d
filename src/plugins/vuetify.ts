import 'vuetify/styles'
import { createVuetify } from 'vuetify'
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg'
import { es } from 'vuetify/locale'

export const THEME_STORAGE_KEY = 'i3d:theme'

const sSavedTheme = localStorage.getItem(THEME_STORAGE_KEY)

/* Palette: graphite like the X2D body, gold like the textured PEI plate as the only accent,
   and one clear colour per print status. Filament colours do the rest of the work. */
export default createVuetify({
  icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
  locale: { locale: 'es', messages: { es } },
  theme: {
    defaultTheme: sSavedTheme === 'light' || sSavedTheme === 'dark' ? sSavedTheme : 'system',
    themes: {
      dark: {
        dark: true,
        colors: {
          background: '#181B20',
          surface: '#20242A',
          'surface-bright': '#2A2F37',
          'surface-light': '#272B32',
          'surface-variant': '#C9CED6',
          'on-surface-variant': '#20242A',
          primary: '#D9A441',
          'on-primary': '#1E1606',
          secondary: '#8FB3D9',
          tertiary: '#B79CE8',
          success: '#3CC184',
          error: '#F2555A',
          warning: '#F0A92E',
          info: '#5AA2F5',
          pending: '#8A919B',
        },
      },
      light: {
        dark: false,
        colors: {
          background: '#F2F3F5',
          surface: '#FFFFFF',
          'surface-bright': '#FFFFFF',
          'surface-light': '#F7F7F8',
          primary: '#9A6B12',
          'on-primary': '#FFFFFF',
          secondary: '#3E6A95',
          tertiary: '#7651B8',
          success: '#1E8E5A',
          error: '#C9363C',
          warning: '#B7791F',
          info: '#2F6FC7',
          pending: '#6B7280',
        },
      },
    },
  },
  defaults: {
    VTextField: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto' },
    VTextarea: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto' },
    VSelect: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto' },
    VAutocomplete: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto' },
    VCombobox: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto' },
    VCard: { rounded: 'lg' },
    VBtn: { rounded: 'lg' },
    VChip: { rounded: 'lg' },
  },
})
