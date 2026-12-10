<script setup lang="ts">
/* Readout of a hovered or focused mark: the value leads, the name follows.
   Positioned inside the chart's own box and kept within it. */
import { computed, ref, watch } from 'vue'

export interface TooltipLine {
  sLabel: string
  sValue: string
  sColor?: string // short line key in the series colour
}
export interface TooltipState {
  bShow: boolean
  fX: number // anchor inside the chart box, px
  fY: number
  sTitle: string
  aLines: TooltipLine[]
}

const oProps = defineProps<{ oState: TooltipState; fBoxWidth: number }>()
const oEl = ref<HTMLElement | null>(null)
const fWidth = ref(180)
watch(
  () => [oProps.oState.bShow, oProps.oState.sTitle],
  () => requestAnimationFrame(() => (fWidth.value = oEl.value?.offsetWidth ?? 180)),
)
const oStyle = computed(() => {
  const fLeft = Math.min(Math.max(0, oProps.oState.fX - fWidth.value / 2), Math.max(0, oProps.fBoxWidth - fWidth.value))
  return { left: `${fLeft}px`, top: `${Math.max(0, oProps.oState.fY - 8)}px` }
})
</script>

<template>
  <div v-show="oState.bShow" ref="oEl" class="chart-tip text-tabular" :style="oStyle" role="status">
    <div class="chart-tip__title">{{ oState.sTitle }}</div>
    <div v-for="oLine in oState.aLines" :key="oLine.sLabel" class="chart-tip__line">
      <span v-if="oLine.sColor" class="chart-tip__key" :style="{ background: oLine.sColor }" />
      <strong>{{ oLine.sValue }}</strong>
      <span class="chart-tip__label">{{ oLine.sLabel }}</span>
    </div>
  </div>
</template>

<style scoped>
.chart-tip {
  position: absolute;
  z-index: 3;
  transform: translateY(-100%);
  pointer-events: none;
  min-width: 140px;
  max-width: 260px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgb(var(--v-theme-surface-bright));
  border: 1px solid rgba(var(--v-border-color), 0.16);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22);
  font-size: 0.8125rem;
  line-height: 1.45;
}
.chart-tip__title {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  margin-bottom: 2px;
}
.chart-tip__line {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.chart-tip__key {
  width: 12px;
  height: 2px;
  border-radius: 1px;
  flex: none;
}
.chart-tip__label {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
