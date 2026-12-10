<script setup lang="ts">
/* Colour names of a print, each shown with its swatch. Offers the user's spools,
   names already used and the whole Bambu Lab catalogue; free text is allowed. */
import { mdiAlbum } from '@mdi/js'
import { computed } from 'vue'
import ColorSwatch from './ColorSwatch.vue'
import { colorSwatch, printColorOptions } from '../domain/colors'
import type { Filament } from '../domain/types'

const aModel = defineModel<string[]>({ required: true })
const oProps = defineProps<{ aFilaments: Filament[]; aUsedNames: string[]; aSpoolColors?: string[] }>()

const aOptions = computed(() => printColorOptions(oProps.aFilaments, oProps.aUsedNames))
const swatchOf = (sName: string) => colorSwatch(sName, oProps.aFilaments)

const remove = (sName: string) => (aModel.value = aModel.value.filter((sColor) => sColor !== sName))

/** Adds the colours of the spools picked for this print. */
const fromSpools = () => {
  const aMerged = [...aModel.value]
  for (const sName of oProps.aSpoolColors ?? []) if (sName && !aMerged.includes(sName)) aMerged.push(sName)
  aModel.value = aMerged
}
const bCanFill = computed(() => (oProps.aSpoolColors ?? []).some((sName) => sName && !aModel.value.includes(sName)))
</script>

<template>
  <v-combobox
    v-model="aModel"
    :items="aOptions"
    item-title="title"
    item-value="title"
    :return-object="false"
    label="Colores"
    multiple
    :hide-no-data="false"
  >
    <template #chip="{ item }">
      <v-chip size="small" closable class="color-chip" @click:close="remove(typeof item === 'string' ? item : item.title)">
        <ColorSwatch :s-color="swatchOf(typeof item === 'string' ? item : item.title)" :i-size="14" class="mr-2" />
        {{ typeof item === 'string' ? item : item.title }}
      </v-chip>
    </template>
    <template #item="{ props: oItemProps, item }">
      <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle">
        <template #prepend><ColorSwatch :s-color="item.sSwatch" :i-size="20" class="mr-3" /></template>
      </v-list-item>
    </template>
    <template v-if="bCanFill" #append-inner>
      <v-btn
        :icon="mdiAlbum"
        size="small"
        variant="text"
        aria-label="Añadir los colores de las bobinas"
        title="Añadir los colores de las bobinas"
        @mousedown.stop
        @click.stop="fromSpools"
      />
    </template>
  </v-combobox>
</template>

<style scoped>
.color-chip {
  margin: 2px 4px 2px 0;
}
</style>
