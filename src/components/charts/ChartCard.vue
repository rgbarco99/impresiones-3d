<script setup lang="ts">
/* Frame of a chart: title, an optional note and a switch to the same data as a
   table, so no value depends on hovering. */
import { mdiChartBar, mdiTableLarge } from '@mdi/js'
import { ref } from 'vue'

export interface TableColumn {
  sKey: string
  sTitle: string
  bNumeric?: boolean
}

withDefaults(
  defineProps<{
    sTitle: string
    sSubtitle?: string
    sIcon?: string
    aColumns?: TableColumn[]
    aRows?: Record<string, string | number>[]
    bFill?: boolean // fill the grid cell; off for cards stacked in one column, which grow with their content
  }>(),
  { bFill: true },
)

const bTable = ref(false)
</script>

<template>
  <v-card border flat class="chart-card" :class="{ 'chart-card--fill': bFill }">
    <div class="chart-card__head">
      <v-icon v-if="sIcon" :icon="sIcon" size="20" color="primary" class="mt-1" />
      <div class="chart-card__titles">
        <div class="chart-card__title">{{ sTitle }}</div>
        <div v-if="sSubtitle" class="text-body-2 text-medium-emphasis">{{ sSubtitle }}</div>
      </div>
      <div v-if="$slots.actions" class="chart-card__actions"><slot name="actions" /></div>
      <v-btn
        v-if="aColumns && aRows"
        class="chart-card__switch"
        :icon="bTable ? mdiChartBar : mdiTableLarge"
        size="small"
        variant="text"
        :aria-label="bTable ? 'Ver como gráfico' : 'Ver como tabla'"
        :title="bTable ? 'Ver como gráfico' : 'Ver como tabla'"
        :aria-pressed="bTable"
        @click="bTable = !bTable"
      />
    </div>
    <div class="chart-card__body">
      <v-table v-if="bTable && aColumns && aRows" density="compact" class="text-tabular chart-card__table">
        <thead>
          <tr>
            <th v-for="oColumn in aColumns" :key="oColumn.sKey" :class="{ 'text-right': oColumn.bNumeric }">{{ oColumn.sTitle }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(oRow, iRow) in aRows" :key="iRow">
            <td v-for="oColumn in aColumns" :key="oColumn.sKey" :class="{ 'text-right': oColumn.bNumeric }">{{ oRow[oColumn.sKey] }}</td>
          </tr>
        </tbody>
      </v-table>
      <slot v-else />
    </div>
  </v-card>
</template>

<style scoped>
.chart-card {
  display: flex;
  flex-direction: column;
  flex: none;
}
.chart-card--fill {
  height: 100%;
}
.chart-card__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 8px 10px;
  padding: 14px 12px 6px 18px;
}
.chart-card__titles {
  flex: 1 1 200px;
  min-width: 0;
}
.chart-card__actions {
  margin-left: auto;
}
/* Narrow cards: the switches drop below the title, the table button stays beside it */
@media (max-width: 599px) {
  .chart-card__switch {
    order: 2;
  }
  .chart-card__actions {
    order: 3;
    flex-basis: 100%;
    margin-left: 30px;
  }
}
.chart-card__title {
  font-weight: 650;
  font-size: 1rem;
  line-height: 1.4;
}
.chart-card__body {
  padding: 6px 18px 16px;
  flex: 1 1 auto;
}
.chart-card__table {
  background: transparent;
}
</style>
