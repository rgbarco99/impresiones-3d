<script setup lang="ts">
/* Shortcut to share the gallery price list of one tier. Each tier has its own
   address with a random part, so a list only shows the prices of its tier. */
import { mdiOpenInNew, mdiShareVariantOutline } from '@mdi/js'
import { computed } from 'vue'
import { useDisplay } from 'vuetify'
import { PUBLIC_SITE_URL } from '../config'
import { pricingOf, tierLabel, type PricingCircle } from '../domain/pricing'
import { useDataStore } from '../stores/data'

const emit = defineEmits<{ copied: [sMessage: string] }>()
const oDataStore = useDataStore()
const { xs } = useDisplay()

const aCircles = computed(() => pricingOf(oDataStore.oData?.settings ?? {}).circles)
const bAnyOnline = computed(() => (oDataStore.oData?.quotes ?? []).some((oQuote) => oQuote.publishedHash))
const urlOf = (oCircle: PricingCircle) => `${PUBLIC_SITE_URL}galeria/precios/${oCircle.shareKey}/`

async function share(oCircle: PricingCircle) {
  if (!oCircle.shareKey) return emit('copied', 'Los enlaces de precios se crean al publicar por primera vez.')
  const sUrl = urlOf(oCircle)
  try {
    if (navigator.share && xs.value) {
      await navigator.share({ title: `Precios ${oCircle.publicName}`, url: sUrl })
      return
    }
    await navigator.clipboard.writeText(sUrl)
    emit('copied', `Enlace de precios ${oCircle.publicName} copiado.`)
  } catch {
    /* share sheet closed */
  }
}
</script>

<template>
  <v-menu location="bottom end">
    <template #activator="{ props: oMenuProps }">
      <v-btn v-bind="oMenuProps" variant="text" :prepend-icon="mdiShareVariantOutline">{{ xs ? 'Precios' : 'Compartir precios' }}</v-btn>
    </template>
    <v-list density="comfortable" min-width="300">
      <v-list-subheader>Enlace de la galería con los precios de</v-list-subheader>
      <v-list-item v-for="oCircle in aCircles" :key="oCircle.key" :title="tierLabel(oCircle)" @click="share(oCircle)">
        <template #append>
          <v-btn
            v-if="oCircle.shareKey"
            :icon="mdiOpenInNew"
            size="small"
            variant="text"
            :href="urlOf(oCircle)"
            target="_blank"
            rel="noopener"
            :aria-label="`Abrir la lista ${oCircle.publicName}`"
            @click.stop
          />
        </template>
      </v-list-item>
      <div class="px-4 pb-2 pt-1 text-caption text-medium-emphasis" style="max-width: 320px">
        {{ bAnyOnline ? 'Cada lista muestra solo los precios de su grupo, con el nombre público (T1, T2…).' : 'Sin presupuestos publicados todavía: las listas saldrán vacías.' }}
        La dirección no es fácil de adivinar, pero el repositorio de la app es público.
      </div>
    </v-list>
  </v-menu>
</template>
