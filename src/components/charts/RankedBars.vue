<script setup lang="ts">
/* Ranked horizontal bars, one hue: a name, a bar from a shared baseline and
   one number at its end. Extra figures live in the hover/focus readout and in
   the card's table view. */
import { computed, reactive, ref } from 'vue'
import ChartTooltip, { type TooltipLine, type TooltipState } from './ChartTooltip.vue'

export interface RankedRow {
  sKey: string
  sLabel: string
  fValue: number
  sValue: string // the one number at the end of the bar
  sSwatch?: string // filament colour beside the name (identity, not encoding)
  aTip?: TooltipLine[]
  sTo?: string // route opened on click
}

const oProps = withDefaults(defineProps<{ aRows: RankedRow[]; sColor: string; iLimit?: number; fMax?: number; sEmpty?: string }>(), {
  iLimit: 8,
  fMax: undefined,
  sEmpty: 'Sin datos en el periodo.',
})
const emit = defineEmits<{ select: [oRow: RankedRow] }>()

const bAll = ref(false)
const aVisible = computed(() => (bAll.value ? oProps.aRows : oProps.aRows.slice(0, oProps.iLimit)))
const fTop = computed(() => oProps.fMax ?? Math.max(...oProps.aRows.map((oRow) => oRow.fValue), 0))
const widthOf = (fValue: number) => (fTop.value > 0 ? `${Math.max(fValue > 0 ? 1.5 : 0, (fValue / fTop.value) * 100)}%` : '0%')

const oBox = ref<HTMLElement | null>(null)
const oTip = reactive<TooltipState>({ bShow: false, fX: 0, fY: 0, sTitle: '', aLines: [] })
const sActive = ref('')
function show(oRow: RankedRow, oEvent: Event) {
  if (!oRow.aTip?.length || !oBox.value) return
  const oRect = (oEvent.currentTarget as HTMLElement).getBoundingClientRect()
  const oBoxRect = oBox.value.getBoundingClientRect()
  sActive.value = oRow.sKey
  oTip.sTitle = oRow.sLabel
  oTip.aLines = oRow.aTip
  oTip.fX = oRect.left - oBoxRect.left + oRect.width / 2
  oTip.fY = oRect.top - oBoxRect.top
  oTip.bShow = true
}
const hide = () => {
  oTip.bShow = false
  sActive.value = ''
}
const fBoxWidth = computed(() => oBox.value?.clientWidth ?? 400)
</script>

<template>
  <div ref="oBox" class="ranked" @pointerleave="hide">
    <div v-if="aRows.length === 0" class="text-body-2 text-medium-emphasis py-4">{{ sEmpty }}</div>
    <div
      v-for="oRow in aVisible"
      :key="oRow.sKey"
      class="ranked__row"
      :class="{ 'is-active': sActive === oRow.sKey, 'is-link': !!oRow.sTo }"
      :tabindex="oRow.aTip?.length || oRow.sTo ? 0 : -1"
      :aria-label="`${oRow.sLabel}: ${oRow.sValue}`"
      @pointerenter="show(oRow, $event)"
      @focus="show(oRow, $event)"
      @blur="hide"
      @click="emit('select', oRow)"
      @keydown.enter="emit('select', oRow)"
    >
      <div class="ranked__label">
        <span v-if="oRow.sSwatch" class="ranked__swatch" :style="{ background: oRow.sSwatch }" />
        <span class="ranked__name">{{ oRow.sLabel }}</span>
      </div>
      <div class="ranked__track">
        <div class="ranked__lane">
          <div class="ranked__bar" :style="{ width: widthOf(oRow.fValue), background: sColor }" />
          <span class="ranked__value text-tabular">{{ oRow.sValue }}</span>
        </div>
      </div>
    </div>
    <v-btn v-if="aRows.length > iLimit" size="small" variant="text" class="mt-1 px-1" @click="bAll = !bAll">
      {{ bAll ? 'Ver menos' : `Ver ${aRows.length - iLimit} más` }}
    </v-btn>
    <ChartTooltip :o-state="oTip" :f-box-width="fBoxWidth" />
  </div>
</template>

<style scoped>
.ranked {
  position: relative;
}
.ranked__row {
  display: grid;
  grid-template-columns: minmax(96px, 38%) minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  padding: 5px 6px;
  border-radius: 8px;
  outline: none;
}
.ranked__row.is-active,
.ranked__row:focus-visible {
  background: rgba(var(--v-theme-on-surface), 0.05);
}
.ranked__row.is-link {
  cursor: pointer;
}
.ranked__label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 0.875rem;
}
.ranked__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ranked__swatch {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  flex: none;
  box-shadow: inset 0 0 0 1px rgba(var(--v-theme-on-surface), 0.25);
}
.ranked__track {
  /* the padding keeps room for the number after the longest bar */
  padding-right: 76px;
  min-width: 0;
}
.ranked__lane {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ranked__bar {
  height: 12px;
  border-radius: 0 4px 4px 0;
  flex: none;
}
.ranked__value {
  flex: none;
  font-size: 0.8125rem;
  font-weight: 600;
  white-space: nowrap;
}
@media (max-width: 599px) {
  .ranked__row {
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
  }
}
</style>
