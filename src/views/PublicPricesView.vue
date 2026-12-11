<script setup lang="ts">
/* Public price list of one tier (no sign-in). It only holds the prices of its
   tier; each piece links to its gallery card when it has one. */
import { mdiArrowRight } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { GALLERY_URL } from '../config'
import type { PublicPriceList } from '../domain/priceList'
import { formatEur } from '../lib/format'
import { sizedPhotoUrl } from '../lib/photos'

const oRoute = useRoute()
const sKey = computed(() => String(oRoute.params.key ?? ''))
const oList = ref<PublicPriceList | null>(null)
const sError = ref('')
const bLoading = ref(true)
const aBroken = ref<string[]>([]) // pictures that failed to load: plain background instead

// The same view stays mounted when only the key changes, so load on every key
async function load(sListKey: string) {
  bLoading.value = true
  sError.value = ''
  oList.value = null
  try {
    const oResponse = await fetch(`${GALLERY_URL}precios/${encodeURIComponent(sListKey)}.json`, { cache: 'no-cache' })
    if (oResponse.status === 404) throw new Error('missing')
    if (!oResponse.ok) throw new Error(String(oResponse.status))
    oList.value = (await oResponse.json()) as PublicPriceList
  } catch (oError) {
    sError.value = oError instanceof Error && oError.message === 'missing' ? 'Esta lista de precios no existe o ya no está publicada.' : 'La lista no está disponible ahora. Volver a intentarlo en unos minutos.'
  } finally {
    bLoading.value = false
  }
}
watch(sKey, load, { immediate: true })

const photoUrl = (sPhoto: string) => (/^https?:/i.test(sPhoto) ? sizedPhotoUrl(sPhoto, 480) : `${GALLERY_URL}${sPhoto}`)
const sUpdated = computed(() => (oList.value?.generatedAt ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(oList.value.generatedAt)) : ''))
</script>

<template>
  <div class="public">
    <header class="public__head">
      <div class="public__brand">Impresiones 3D</div>
      <h1 class="public__title">Precios <span v-if="oList" class="public__tier">{{ oList.tier }}</span></h1>
      <p class="public__lead">Precio por unidad de cada pieza. Los pedidos se hacen por mensaje a quien ha compartido este enlace.</p>
      <div v-if="sUpdated" class="public__count">Actualizado el {{ sUpdated }}</div>
    </header>

    <div v-if="bLoading" class="public__grid">
      <v-skeleton-loader v-for="iIndex in 4" :key="iIndex" type="image, list-item-two-line" />
    </div>
    <v-alert v-else-if="sError" type="info" variant="tonal" class="public__notice">{{ sError }}</v-alert>
    <div v-else-if="!oList?.items.length" class="public__notice text-medium-emphasis">Sin piezas con precio todavía.</div>

    <div v-else class="public__grid">
      <component
        :is="oItem.slug ? 'router-link' : 'div'"
        v-for="oItem in oList!.items"
        :key="oItem.title"
        :to="oItem.slug ? { path: `/g/${oItem.slug}`, query: { precios: sKey } } : undefined"
        class="piece"
        :class="{ 'piece--link': !!oItem.slug }"
      >
        <div class="piece__image">
          <img v-if="oItem.photo && !aBroken.includes(oItem.title)" :src="photoUrl(oItem.photo)" :alt="oItem.title" loading="lazy" @error="aBroken.push(oItem.title)" />
          <span class="piece__price text-tabular">{{ formatEur(oItem.price) }}</span>
        </div>
        <div class="piece__body">
          <div class="piece__title">{{ oItem.title }}</div>
          <div class="piece__meta">
            <span class="piece__spools" aria-hidden="true">
              <span v-for="oColor in oItem.colors.slice(0, 6)" :key="oColor.name" class="piece__spool" :style="{ background: oColor.hex ?? 'transparent' }" />
            </span>
            <span class="text-truncate flex-grow-1">{{ oItem.materials.join(', ') }}</span>
            <v-icon v-if="oItem.slug" :icon="mdiArrowRight" size="18" />
          </div>
        </div>
      </component>
    </div>
  </div>
</template>

<style scoped>
.public {
  max-width: 1280px;
  margin: 0 auto;
  padding: 40px 24px 64px;
}
.public__head {
  margin-bottom: 32px;
}
.public__brand {
  font-size: 0.875rem;
  font-weight: 600;
  color: rgb(var(--v-theme-primary));
}
.public__title {
  font-size: clamp(2.5rem, 6vw, 4rem);
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.02em;
  margin: 6px 0 12px;
}
.public__tier {
  display: inline-block;
  font-size: 0.45em;
  vertical-align: middle;
  padding: 4px 12px;
  border-radius: 10px;
  border: 2px solid rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-primary));
  letter-spacing: 0;
}
.public__lead {
  max-width: 52ch;
  font-size: 1.0625rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  margin: 0;
}
.public__count {
  margin-top: 16px;
  font-size: 0.875rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.public__notice {
  max-width: 560px;
  padding: 24px 0;
}
.public__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 20px;
}
.piece {
  display: block;
  color: inherit;
  text-decoration: none;
  border-radius: 16px;
  overflow: hidden;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.piece--link:hover,
.piece--link:focus-visible {
  border-color: rgba(var(--v-theme-primary), 0.8);
  outline: none;
}
.piece__image {
  position: relative;
  aspect-ratio: 1;
  background: rgb(var(--v-theme-surface-bright));
}
.piece__image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
/* The price is the point of this page: a tag on the picture */
.piece__price {
  position: absolute;
  right: 12px;
  bottom: 12px;
  padding: 6px 12px;
  border-radius: 10px;
  font-size: 1.25rem;
  font-weight: 800;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
}
.piece__body {
  padding: 14px 16px 16px;
}
.piece__title {
  font-weight: 700;
  font-size: 1.0625rem;
  line-height: 1.3;
}
.piece__meta {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  min-width: 0;
}
.piece__spools {
  display: inline-flex;
  flex: none;
}
.piece__spool {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 3px solid rgb(var(--v-theme-surface));
  box-shadow: 0 0 0 1px rgba(var(--v-theme-on-surface), 0.28);
  margin-right: -3px;
}
@media (max-width: 959px) {
  .public {
    padding: 28px 16px 48px;
  }
}
</style>
