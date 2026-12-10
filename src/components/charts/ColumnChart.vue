<script setup lang="ts">
/* Columns over time, stacked when there are several series, or a running total
   as a line. Thin columns from one baseline, 2px surface gap between stacked
   segments, rounded data end, hairline grid; every column is a hover and focus
   target with the full readout. */
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import ChartTooltip, { type TooltipState } from './ChartTooltip.vue'

export interface ColumnSeries {
  sName: string
  sColor: string // CSS colour (a chart custom property)
}
export interface ColumnDatum {
  sKey: string
  sLabel: string // axis label
  sTitle?: string // tooltip title (defaults to the label)
  aValues: number[] // one per series, bottom to top
}

const oProps = withDefaults(
  defineProps<{
    aSeries: ColumnSeries[]
    aData: ColumnDatum[]
    fnFormat: (fValue: number) => string
    fnTick?: (fValue: number) => string
    bCumulative?: boolean // line of the running total instead of columns
    iHeight?: number
  }>(),
  { bCumulative: false, iHeight: 230, fnTick: undefined },
)

/* Width follows the card */
const oBox = ref<HTMLElement | null>(null)
const fWidth = ref(600)
let oObserver: ResizeObserver | null = null
onMounted(() => {
  if (!oBox.value) return
  fWidth.value = oBox.value.clientWidth || 600
  oObserver = new ResizeObserver(([oEntry]) => (fWidth.value = Math.max(240, oEntry.contentRect.width)))
  oObserver.observe(oBox.value)
})
onBeforeUnmount(() => oObserver?.disconnect())

const PAD = { top: 22, right: 8, bottom: 26, left: 52 }
const fPlotW = computed(() => Math.max(10, fWidth.value - PAD.left - PAD.right))
const fPlotH = computed(() => oProps.iHeight - PAD.top - PAD.bottom)

const aTotals = computed(() => oProps.aData.map((oDatum) => oDatum.aValues.reduce((fSum, fValue) => fSum + Math.max(0, fValue), 0)))
const aRunning = computed(() => {
  let fSum = 0
  return aTotals.value.map((fValue) => (fSum += fValue))
})
const aShown = computed(() => (oProps.bCumulative ? aRunning.value : aTotals.value))

/** Clean axis: 0 and 3–5 round steps (1, 2, 2.5, 5 × 10ⁿ). */
const oScale = computed(() => {
  const fMax = Math.max(...aShown.value, 0)
  if (fMax <= 0) return { fTop: 1, aTicks: [0, 1] }
  const fRough = fMax / 4
  const fPower = 10 ** Math.floor(Math.log10(fRough))
  const fStep = [1, 2, 2.5, 5, 10].map((fBase) => fBase * fPower).find((fCandidate) => fCandidate >= fRough) ?? fRough
  const fTop = Math.ceil(fMax / fStep) * fStep
  const aTicks: number[] = []
  for (let fTick = 0; fTick <= fTop + fStep / 2; fTick += fStep) aTicks.push(Math.round(fTick * 1000) / 1000)
  return { fTop, aTicks }
})
const yOf = (fValue: number) => PAD.top + fPlotH.value - (fValue / oScale.value.fTop) * fPlotH.value
const fBand = computed(() => fPlotW.value / Math.max(1, oProps.aData.length))
const fBarW = computed(() => Math.max(4, Math.min(24, fBand.value * 0.56)))
const xOf = (iIndex: number) => PAD.left + fBand.value * (iIndex + 0.5)
const tick = (fValue: number) => (oProps.fnTick ?? oProps.fnFormat)(fValue)

/* Axis labels: all of them if they fit, otherwise every n-th (always the last) */
const iLabelEvery = computed(() => Math.max(1, Math.ceil(46 / fBand.value)))
const showLabel = (iIndex: number) => (oProps.aData.length - 1 - iIndex) % iLabelEvery.value === 0

/* Stacked segments: 2px surface gap between them; only the top one gets the rounded end */
const GAP = 2
const RADIUS = 4
interface Segment {
  sPath: string
  sColor: string
}
function topRounded(fX: number, fY: number, fW: number, fH: number): string {
  const fR = Math.min(RADIUS, fH, fW / 2)
  return `M${fX},${fY + fH}V${fY + fR}Q${fX},${fY} ${fX + fR},${fY}H${fX + fW - fR}Q${fX + fW},${fY} ${fX + fW},${fY + fR}V${fY + fH}Z`
}
const aColumns = computed(() =>
  oProps.aData.map((oDatum, iIndex) => {
    const fX = xOf(iIndex) - fBarW.value / 2
    const aParts = oDatum.aValues.map((fValue, iSeries) => ({ fValue: Math.max(0, fValue), iSeries })).filter((oPart) => oPart.fValue > 0)
    const aSegments: Segment[] = []
    let fBase = 0
    aParts.forEach((oPart, iPart) => {
      const fBottom = yOf(fBase)
      fBase += oPart.fValue
      const fTop = yOf(fBase)
      const bLast = iPart === aParts.length - 1
      const fH = Math.max(1, fBottom - fTop - (iPart > 0 ? GAP : 0))
      const fY = fBottom - fH - (iPart > 0 ? GAP : 0)
      aSegments.push({
        sPath: bLast ? topRounded(fX, fY, fBarW.value, fH) : `M${fX},${fY}h${fBarW.value}v${fH}h${-fBarW.value}Z`,
        sColor: oProps.aSeries[oPart.iSeries]?.sColor ?? 'currentColor',
      })
    })
    return { oDatum, aSegments, fTotal: aTotals.value[iIndex] }
  }),
)

/* Selective direct labels: the highest value and the last one */
const aLabelled = computed(() => {
  const aValues = aShown.value
  if (aValues.length === 0) return new Set<number>()
  const iMax = aValues.indexOf(Math.max(...aValues))
  const oSet = new Set<number>()
  if (aValues[iMax] > 0) oSet.add(iMax)
  if (aValues.at(-1)! > 0) oSet.add(aValues.length - 1)
  return oSet
})

/* Running total line */
const sLinePath = computed(() => aRunning.value.map((fValue, iIndex) => `${iIndex ? 'L' : 'M'}${xOf(iIndex)},${yOf(fValue)}`).join(''))
const sAreaPath = computed(() =>
  aRunning.value.length ? `${sLinePath.value}L${xOf(aRunning.value.length - 1)},${yOf(0)}L${xOf(0)},${yOf(0)}Z` : '',
)
const sLineColor = computed(() => oProps.aSeries[0]?.sColor ?? 'currentColor')

/* Hover and focus */
const oTip = reactive<TooltipState>({ bShow: false, fX: 0, fY: 0, sTitle: '', aLines: [] })
const iActive = ref(-1)
function show(iIndex: number) {
  const oDatum = oProps.aData[iIndex]
  iActive.value = iIndex
  oTip.sTitle = oDatum.sTitle ?? oDatum.sLabel
  if (oProps.bCumulative) {
    oTip.aLines = [
      { sLabel: 'acumulado', sValue: oProps.fnFormat(aRunning.value[iIndex]), sColor: sLineColor.value },
      { sLabel: 'en el periodo', sValue: oProps.fnFormat(aTotals.value[iIndex]) },
    ]
  } else {
    const aLines = oProps.aSeries.map((oSeries, iSeries) => ({ sLabel: oSeries.sName, sValue: oProps.fnFormat(oDatum.aValues[iSeries] ?? 0), sColor: oSeries.sColor }))
    oTip.aLines = oProps.aSeries.length > 1 ? [{ sLabel: 'total', sValue: oProps.fnFormat(aTotals.value[iIndex]) }, ...aLines.reverse()] : aLines
  }
  oTip.fX = xOf(iIndex)
  oTip.fY = Math.min(yOf(aShown.value[iIndex]), PAD.top + fPlotH.value * 0.6)
  oTip.bShow = true
}
const hide = () => {
  oTip.bShow = false
  iActive.value = -1
}
const ariaOf = (iIndex: number) => {
  const oDatum = oProps.aData[iIndex]
  return `${oDatum.sTitle ?? oDatum.sLabel}: ${oProps.fnFormat(aShown.value[iIndex])}`
}
</script>

<template>
  <div ref="oBox" class="column-chart" @pointerleave="hide">
    <svg :width="fWidth" :height="iHeight" :viewBox="`0 0 ${fWidth} ${iHeight}`" role="img" class="column-chart__svg">
      <!-- Grid and axis -->
      <g class="column-chart__grid">
        <line v-for="fTick in oScale.aTicks" :key="fTick" :x1="PAD.left" :x2="PAD.left + fPlotW" :y1="yOf(fTick)" :y2="yOf(fTick)" :class="{ 'is-base': fTick === 0 }" />
      </g>
      <g class="column-chart__ticks">
        <text v-for="fTick in oScale.aTicks" :key="fTick" :x="PAD.left - 8" :y="yOf(fTick) + 4" text-anchor="end">{{ tick(fTick) }}</text>
        <template v-for="(oDatum, iIndex) in aData" :key="oDatum.sKey">
          <text v-if="showLabel(iIndex)" :x="xOf(iIndex)" :y="iHeight - 8" text-anchor="middle">{{ oDatum.sLabel }}</text>
        </template>
      </g>

      <!-- Columns -->
      <template v-if="!bCumulative">
        <g v-for="(oColumn, iIndex) in aColumns" :key="oColumn.oDatum.sKey" :class="{ 'is-dim': iActive >= 0 && iActive !== iIndex }" class="column-chart__column">
          <path v-for="(oSegment, iSegment) in oColumn.aSegments" :key="iSegment" :d="oSegment.sPath" :fill="oSegment.sColor" />
        </g>
      </template>
      <!-- Running total -->
      <template v-else>
        <path :d="sAreaPath" :fill="sLineColor" fill-opacity="0.1" />
        <path :d="sLinePath" fill="none" :stroke="sLineColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        <line v-if="iActive >= 0" class="column-chart__crosshair" :x1="xOf(iActive)" :x2="xOf(iActive)" :y1="PAD.top" :y2="PAD.top + fPlotH" />
        <circle
          v-for="iIndex in [...aLabelled, ...(iActive >= 0 ? [iActive] : [])]"
          :key="`dot-${iIndex}`"
          :cx="xOf(iIndex)"
          :cy="yOf(aRunning[iIndex])"
          r="4"
          :fill="sLineColor"
          class="column-chart__dot"
        />
      </template>

      <!-- Direct labels -->
      <g class="column-chart__labels">
        <template v-for="iIndex in aLabelled" :key="`label-${iIndex}`">
          <text :x="xOf(iIndex)" :y="yOf(aShown[iIndex]) - 8" :text-anchor="iIndex === aData.length - 1 && aData.length > 1 && bCumulative ? 'end' : 'middle'">
            {{ fnFormat(aShown[iIndex]) }}
          </text>
        </template>
      </g>

      <!-- Hit targets: the whole band of each column -->
      <rect
        v-for="(oDatum, iIndex) in aData"
        :key="`hit-${oDatum.sKey}`"
        :x="PAD.left + fBand * iIndex"
        :y="PAD.top"
        :width="fBand"
        :height="fPlotH"
        class="column-chart__hit"
        tabindex="0"
        :aria-label="ariaOf(iIndex)"
        @pointerenter="show(iIndex)"
        @pointermove="show(iIndex)"
        @focus="show(iIndex)"
        @blur="hide"
      />
    </svg>
    <ChartTooltip :o-state="oTip" :f-box-width="fWidth" />
  </div>
</template>

<style scoped>
.column-chart {
  position: relative;
  width: 100%;
}
.column-chart__svg {
  display: block;
  overflow: visible;
  font-family: inherit;
}
.column-chart__grid line {
  stroke: var(--chart-grid);
  stroke-width: 1;
  shape-rendering: crispEdges;
}
.column-chart__grid line.is-base {
  stroke: var(--chart-axis);
}
.column-chart__ticks text {
  fill: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.column-chart__labels text {
  fill: rgb(var(--v-theme-on-surface));
  font-size: 12px;
  font-weight: 600;
}
.column-chart__column {
  transition: opacity 0.12s;
}
.column-chart__column.is-dim {
  opacity: 0.45;
}
.column-chart__crosshair {
  stroke: var(--chart-axis);
  stroke-width: 1;
}
.column-chart__dot {
  stroke: rgb(var(--v-theme-surface));
  stroke-width: 2;
}
.column-chart__hit {
  fill: transparent;
  outline: none;
  cursor: default;
}
.column-chart__hit:focus-visible {
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 1.5;
}
@media (prefers-reduced-motion: reduce) {
  .column-chart__column {
    transition: none;
  }
}
</style>
