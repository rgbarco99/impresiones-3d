<script setup lang="ts">
/* A spool seen from the side: the ring is filled in the filament colour as far as
   the filament that is left. Both edges are outlined so black and white spools
   stay visible on either theme. */
import { computed } from 'vue'

const oProps = withDefaults(defineProps<{ sColor?: string; fRatio: number; iSize?: number; bHub?: boolean }>(), {
  sColor: '#9E9E9E',
  iSize: 72,
  bHub: true,
})

const iStroke = computed(() => Math.max(6, Math.round(oProps.iSize * 0.16)))
const fRadius = computed(() => (oProps.iSize - iStroke.value) / 2)
const fCircumference = computed(() => 2 * Math.PI * fRadius.value)
const fDash = computed(() => fCircumference.value * Math.min(1, Math.max(0, oProps.fRatio)))

</script>

<template>
  <svg :width="iSize" :height="iSize" :viewBox="`0 0 ${iSize} ${iSize}`" aria-hidden="true" class="spool-ring">
    <circle :cx="iSize / 2" :cy="iSize / 2" :r="fRadius" fill="none" class="spool-ring__track" :stroke-width="iStroke" />
    <circle
      :cx="iSize / 2"
      :cy="iSize / 2"
      :r="fRadius"
      fill="none"
      :style="{ stroke: sColor }"
      :stroke-width="iStroke"
      :stroke-dasharray="`${fDash} ${fCircumference}`"
      stroke-linecap="butt"
      :transform="`rotate(-90 ${iSize / 2} ${iSize / 2})`"
    />
    <circle :cx="iSize / 2" :cy="iSize / 2" :r="fRadius + iStroke / 2 - 0.5" fill="none" class="spool-ring__outline" stroke-width="1" />
    <circle :cx="iSize / 2" :cy="iSize / 2" :r="fRadius - iStroke / 2 + 0.5" fill="none" class="spool-ring__outline" stroke-width="1" />
    <circle v-if="bHub" :cx="iSize / 2" :cy="iSize / 2" :r="iSize * 0.12" class="spool-ring__hub" />
  </svg>
</template>

<style scoped>
.spool-ring {
  flex: none;
}
.spool-ring__track {
  stroke: rgba(var(--v-border-color), 0.14);
}
.spool-ring__outline {
  stroke: rgba(var(--v-border-color), 0.35);
}
.spool-ring__hub {
  fill: rgba(var(--v-border-color), 0.16);
}
</style>
