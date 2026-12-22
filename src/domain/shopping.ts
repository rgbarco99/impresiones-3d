/* What each shopping item is, at a glance: an icon guessed from its name, its
   block and what it is for. Only to be looked at — nothing is decided with it. */

import {
  mdiCubeOutline,
  mdiPackageVariantClosed,
  mdiPrinter3dNozzleOutline,
  mdiScrewdriver,
  mdiSpray,
  mdiSquareOutline,
  mdiTapeMeasure,
  mdiTools,
  mdiTune,
  mdiWrenchOutline,
} from '@mdi/js'

/** First match wins, so the narrower words go first. */
const ICONS: { oPattern: RegExp; sIcon: string }[] = [
  { oPattern: /boquilla|nozzle|hotend|fusor|garganta|heatbreak|extrusor|ptfe|bowden/i, sIcon: mdiPrinter3dNozzleOutline },
  { oPattern: /placa|plate|pei|cama|bandeja|cristal/i, sIcon: mdiSquareOutline },
  { oPattern: /filamento|bobina|pla|petg|abs|asa|tpu|pc |nylon|resina/i, sIcon: mdiCubeOutline },
  { oPattern: /tornill|tuerca|arandela|muelle|rodamiento|varilla|correa|polea|husillo|engranaje/i, sIcon: mdiScrewdriver },
  { oPattern: /llave|alicate|destornillador|herramienta|espátula|espatula|cúter|cuter|lima|pinza/i, sIcon: mdiTools },
  { oPattern: /grasa|lubricante|aceite|alcohol|limpiador|pegamento|cola |resina epox|imprimación|imprimacion|pintura|spray/i, sIcon: mdiSpray },
  { oPattern: /cinta|kapton|film|adhesiv|velcro|brida/i, sIcon: mdiTapeMeasure },
  { oPattern: /caja|bolsa|embalaje|burbuja|precinto|etiqueta|sobre|desecante|s[ií]lice/i, sIcon: mdiPackageVariantClosed },
  { oPattern: /sensor|ventilador|fan|placa base|cable|fuente|motor|l[eé]d|c[aá]mara|ams|hub/i, sIcon: mdiTune },
]

/** Icon for an item, from its name and, failing that, from what it is for. */
export function shoppingIcon(oItem: { item: string; purpose?: string; block?: string; isPrinterSpare?: boolean }): string {
  const sText = `${oItem.item} ${oItem.purpose ?? ''} ${oItem.block ?? ''}`
  for (const oEntry of ICONS) if (oEntry.oPattern.test(sText)) return oEntry.sIcon
  return oItem.isPrinterSpare ? mdiPrinter3dNozzleOutline : mdiWrenchOutline
}

/** Icon for a block, taken from the block's own name. */
export const blockIcon = (sBlock: string): string => shoppingIcon({ item: sBlock })
