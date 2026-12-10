import { describe, expect, it } from 'vitest'
import { commonTitlePrefix, modelKey, partTitle } from './parts'

describe('naming of prints in parts', () => {
  it('proposes the shared name of the selected prints', () => {
    expect(commonTitlePrefix(['Gato de Schrödinger · placa negra', 'Gato de Schrödinger · placa blanca'])).toBe('Gato de Schrödinger')
    expect(commonTitlePrefix(['Soporte mando PS5 GTA VI · logos (x4)', 'Soporte mando PS5 GTA VI · bases (x4)'])).toBe('Soporte mando PS5 GTA VI')
    expect(commonTitlePrefix(['Figura Mecha Chamaleon', 'Figuras Mecha chamaleon'])).toBe('')
    expect(commonTitlePrefix(['Llavero Ghostface', 'Llavero Ghostface (x4)'])).toBe('Llavero Ghostface')
    expect(commonTitlePrefix(['Busto Spider-Man'])).toBe('Busto Spider-Man')
  })

  it('drops the piece name from the part title', () => {
    expect(partTitle('Gato de Schrödinger · placa negra', 'Gato de Schrödinger')).toBe('Placa negra')
    expect(partTitle('Pokéball 1:1', 'Gato')).toBe('Pokéball 1:1')
    expect(partTitle('Llavero Ghostface (x4)', 'Llavero Ghostface')).toBe('Llavero Ghostface (x4)')
  })

  it('compares model links without profile or query', () => {
    expect(modelKey('https://makerworld.com/es/models/1-x?from=search#profileId-2')).toBe(modelKey('https://makerworld.com/es/models/1-x'))
  })
})

import { bestSpool, usageFromSlice } from './colors'
import type { Filament } from './types'

const spool = (sId: string, material: string, colorHex: string, status: Filament['status'], amsSlot?: Filament['amsSlot']) =>
  ({ id: sId, material, colorHex, status, amsSlot, color: '', name: sId }) as Filament

describe('matching sliced filaments with spools', () => {
  const aSpools = [
    spool('black-pack', 'PLA Basic', '#000000', 'En uso', 'A1'),
    spool('black-refill', 'PLA Basic', '#000000', 'Sin abrir', 'Guardado'),
    spool('red', 'PLA Basic', '#C12E1F', 'En uso', 'Auxiliar'),
    spool('petg-red', 'PETG HF', '#C12E1F', 'En uso', 'Guardado'),
    spool('pink', 'PLA Basic', '#F55A74', 'Sin abrir', 'Guardado'),
  ]
  it('prefers the loaded spool of the same material and colour', () => {
    expect(bestSpool({ type: 'PLA', colorHex: '#000000' }, aSpools)?.id).toBe('black-pack')
    expect(bestSpool({ type: 'PLA', colorHex: '#D32F2F' }, aSpools)?.id).toBe('red')
    expect(bestSpool({ type: 'PETG', colorHex: '#FF0000' }, aSpools)?.id).toBe('petg-red')
    expect(bestSpool({ type: 'PLA', colorHex: '#FF1776' }, aSpools)?.id).toBe('pink')
  })
  it('adds up two slots that land on the same spool', () => {
    expect(usageFromSlice([{ type: 'PLA', colorHex: '#000000', grams: 10 }, { type: 'PLA', colorHex: '#050505', grams: 2.5 }], aSpools)).toEqual([
      { filamentId: 'black-pack', grams: 12.5 },
    ])
  })
})
