import 'vuetify/styles'
import { createVuetify } from 'vuetify'
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg'
import { es } from 'vuetify/locale'

export const THEME_STORAGE_KEY = 'i3d:theme'

const sSavedTheme = localStorage.getItem(THEME_STORAGE_KEY)

export default createVuetify({
  icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
  locale: { locale: 'es', messages: { es } },
  theme: {
    defaultTheme: sSavedTheme === 'light' || sSavedTheme === 'dark' ? sSavedTheme : 'system',
    themes: {
      light: {
        colors: {
          primary: '#0F766E',
          secondary: '#B45309',
          background: '#F7F7F5',
          surface: '#FFFFFF',
        },
      },
      dark: {
        colors: {
          primary: '#2DD4BF',
          secondary: '#FBBF24',
          background: '#121417',
          surface: '#1B1E22',
        },
      },
    },
  },
  defaults: {
    VTextField: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto' },
    VSelect: { variant: 'outlined', density: 'comfortable', hideDetails: 'auto' },
    VCard: { rounded: 'lg' },
    VBtn: { rounded: 'lg' },
  },
})
