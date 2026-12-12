<script setup lang="ts">
import { mdiLogout, mdiPrinter3dNozzle, mdiWeatherNight, mdiWeatherSunny } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDisplay, useTheme } from 'vuetify'
import PhotoLightbox from './components/PhotoLightbox.vue'
import QuickActionsHost from './components/QuickActionsHost.vue'
import ThumbPreview from './components/ThumbPreview.vue'
import SyncIndicator from './components/SyncIndicator.vue'
import UpdateBanner from './components/UpdateBanner.vue'
import ShopAutoPublish from './components/ShopAutoPublish.vue'
import { THEME_STORAGE_KEY } from './plugins/vuetify'
import { SECTIONS } from './sections'
import { useAuthStore } from './stores/auth'
import { useDataStore } from './stores/data'

const oAuth = useAuthStore()
const oDataStore = useDataStore()
const oRoute = useRoute()
const oRouter = useRouter()
const oTheme = useTheme()
const { mdAndUp } = useDisplay()

// Drawer: always open on desktop, slide-in on mobile
const bDrawer = ref(mdAndUp.value)
watch(mdAndUp, (bWide) => (bDrawer.value = bWide))
const onNavigate = () => {
  if (!mdAndUp.value) bDrawer.value = false
}
const bShowShell = computed(() => oAuth.bLoggedIn && !oRoute.meta.bPublic && !oRoute.meta.bBare)
const sTitle = computed(() => (oRoute.meta.sTitle as string | undefined) ?? 'Impresiones 3D')
const aMobileTabs = SECTIONS.filter((oSection) => oSection.mobileTab)
const bDark = computed(() => oTheme.global.current.value.dark)

const toggleTheme = () => {
  const sNext = bDark.value ? 'light' : 'dark'
  void oTheme.change(sNext)
  localStorage.setItem(THEME_STORAGE_KEY, sNext)
}

const logout = async () => {
  oAuth.logout()
  oDataStore.reset()
  await oRouter.replace({ name: 'login' })
}

// Load data as soon as there is a session (login, restore or setup)
watch(
  () => oAuth.bLoggedIn,
  (bLoggedIn) => {
    if (bLoggedIn) void oDataStore.init()
  },
  { immediate: true },
)
</script>

<template>
  <v-app>
    <template v-if="bShowShell">
      <v-navigation-drawer v-model="bDrawer" :permanent="mdAndUp" :temporary="!mdAndUp" width="232">
        <v-list-item class="py-3" :prepend-icon="mdiPrinter3dNozzle" title="Impresiones 3D" subtitle="Bambu Lab X2D" />
        <v-divider />
        <v-list nav density="comfortable">
          <v-list-item
            v-for="oSection in SECTIONS"
            :key="oSection.path"
            :to="oSection.path"
            :prepend-icon="oSection.icon"
            :title="oSection.title"
            @click="onNavigate"
          >
            <template v-if="!oSection.ready" #append>
              <v-chip size="x-small" variant="tonal">Fase {{ oSection.phase }}</v-chip>
            </template>
          </v-list-item>
        </v-list>
        <template #append>
          <v-list nav density="comfortable">
            <v-list-item :prepend-icon="mdiLogout" title="Cerrar sesión" @click="logout" />
          </v-list>
        </template>
      </v-navigation-drawer>

      <v-app-bar flat border="b" density="comfortable">
        <v-app-bar-nav-icon v-if="!mdAndUp" @click="bDrawer = !bDrawer" />
        <v-app-bar-title>{{ sTitle }}</v-app-bar-title>
        <template #append>
          <SyncIndicator />
          <v-btn
            :icon="bDark ? mdiWeatherSunny : mdiWeatherNight"
            :aria-label="bDark ? 'Tema claro' : 'Tema oscuro'"
            variant="text"
            @click="toggleTheme"
          />
        </template>
      </v-app-bar>

      <v-main>
        <v-container class="py-5 px-4 px-md-6" fluid max-width="1560">
          <router-view />
        </v-container>
      </v-main>

      <QuickActionsHost />
      <UpdateBanner />
      <ShopAutoPublish />

      <v-bottom-navigation v-if="!mdAndUp" grow>
        <v-btn v-for="oTab in aMobileTabs" :key="oTab.path" :to="oTab.path" :exact="oTab.path === '/'">
          <v-icon :icon="oTab.icon" />
          <span>{{ oTab.title }}</span>
        </v-btn>
      </v-bottom-navigation>
    </template>

    <v-main v-else>
      <router-view />
    </v-main>
    <PhotoLightbox />
    <ThumbPreview />
  </v-app>
</template>
