/* Hash history: GitHub Pages has no server rewrites, so /#/ruta survives reloads. */

import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import { SECTIONS } from './sections'
import { useAuthStore } from './stores/auth'

// Lazy views: each section downloads only when first opened
const HomeView = () => import('./views/HomeView.vue')
const LoginView = () => import('./views/LoginView.vue')
const PlaceholderView = () => import('./views/PlaceholderView.vue')
const SettingsView = () => import('./views/SettingsView.vue')
const PrintsView = () => import('./views/PrintsView.vue')
const FilamentsView = () => import('./views/FilamentsView.vue')
const ProjectsView = () => import('./views/ProjectsView.vue')
const ShoppingView = () => import('./views/ShoppingView.vue')
const MaintenanceView = () => import('./views/MaintenanceView.vue')
const StatsView = () => import('./views/StatsView.vue')
const GalleryView = () => import('./views/GalleryView.vue')
const CalculatorView = () => import('./views/CalculatorView.vue')
const SalesView = () => import('./views/SalesView.vue')
const PublicGalleryView = () => import('./views/PublicGalleryView.vue')
const PublicPricesView = () => import('./views/PublicPricesView.vue')

const mImplemented: Record<string, RouteRecordRaw['component']> = {
  home: HomeView,
  settings: SettingsView,
  prints: PrintsView,
  filaments: FilamentsView,
  projects: ProjectsView,
  shopping: ShoppingView,
  maintenance: MaintenanceView,
  stats: StatsView,
  gallery: GalleryView,
  calculator: CalculatorView,
  sales: SalesView,
}

const aRoutes: RouteRecordRaw[] = [
  { path: '/login', name: 'login', component: LoginView, meta: { bPublic: true } },
  // Public gallery and tier price lists: no sign-in, no app shell
  { path: '/g/precios/:key', name: 'public-prices', component: PublicPricesView, meta: { bPublic: true, sTitle: 'Precios' } },
  { path: '/g/:slug?', name: 'public-gallery', component: PublicGalleryView, meta: { bPublic: true, sTitle: 'Galería' } },
  ...SECTIONS.map(
    (oSection): RouteRecordRaw => ({
      path: oSection.path,
      name: oSection.name,
      component: mImplemented[oSection.name] ?? PlaceholderView,
      props: mImplemented[oSection.name] ? false : { sSectionName: oSection.name },
      meta: { sTitle: oSection.title },
    }),
  ),
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

const oRouter = createRouter({ history: createWebHashHistory(), routes: aRoutes })

oRouter.beforeEach(async (oTo) => {
  const oAuth = useAuthStore()
  if (!oAuth.bConfigLoaded) {
    await oAuth.loadConfig()
    await oAuth.restore()
  }
  if (oTo.meta.bPublic) return oAuth.bLoggedIn && oTo.name === 'login' ? { name: 'home' } : true
  if (!oAuth.bLoggedIn) return { name: 'login', query: { redirect: oTo.fullPath } }
  return true
})

export default oRouter
