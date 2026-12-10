<script setup lang="ts">
import { computed } from 'vue'
import { SECTIONS } from '../sections'

const oProps = defineProps<{ sSectionName: string }>()
const oSection = computed(() => SECTIONS.find((oCandidate) => oCandidate.name === oProps.sSectionName))
</script>

<template>
  <v-empty-state
    v-if="oSection"
    :icon="oSection.icon"
    :headline="oSection.title"
    :title="`Disponible en la fase ${oSection.phase}`"
    :text="oSection.summary"
  />
</template>
