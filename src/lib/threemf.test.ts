import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { modelUrlOf, readThreeMf } from './threemf'

/* A .3mf as a CAD or a model page writes it: the model, its package thumbnail and nothing else */
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='), (sChar) => sChar.charCodeAt(0))
const plainThreeMf = (): File => {
  const aZip = zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    '_rels/.rels': strToU8('<Relationships/>'),
    '3D/3dmodel.model': strToU8(
      '<model unit="millimeter"><metadata name="Title">Muestra · Bisagra y alojamiento</metadata>' +
        '<resources><object id="2" type="model" name="Bisagra y alojamiento"><mesh/></object></resources></model>',
    ),
    'Metadata/thumbnail.png': PNG,
  })
  return new File([aZip as BlobPart], 'Prueba_bisagra.3mf', { type: 'model/3mf' })
}

describe('a .3mf that does not come from Bambu Studio', () => {
  it('takes its picture from the package thumbnail and names its only plate', async () => {
    const oFile = await readThreeMf(plainThreeMf())
    expect(oFile.sTitle).toBe('Muestra · Bisagra y alojamiento')
    expect(oFile.aPlates).toHaveLength(1)
    expect(oFile.aPlates[0].index).toBe(1)
    expect(oFile.aPlates[0].objects).toEqual(['Bisagra y alojamiento'])
    expect(oFile.aPlates[0].oImage?.size).toBe(PNG.length)
    expect(oFile.aPlates[0].iPredictedMinutes).toBeUndefined() // not sliced: time and grams are typed in
  })
})

describe('link of the model in the .3mf metadata', () => {
  it('takes a link to a model site and leaves image servers out', () => {
    expect(modelUrlOf({ DesignerCover: 'https://makerworld.bblmw.com/makerworld/model/x.jpg', Description: 'Remix de https://www.printables.com/model/123-gato.' })).toBe(
      'https://www.printables.com/model/123-gato',
    )
    expect(modelUrlOf({ Origin: 'https://makerworld.com/es/models/3583443-gta-6#profileId-4103545' })).toBe('https://makerworld.com/es/models/3583443-gta-6#profileId-4103545')
  })
  it('decodes escaped HTML in descriptions and ranks their links last', () => {
    const sEscaped = 'Kit: &lt;a href=&#34;https://makerworld.com/en/models/1507281-kit#profileId-1577611&#34;&gt;&lt;span&gt;'
    expect(modelUrlOf({ Description: sEscaped })).toBe('https://makerworld.com/en/models/1507281-kit#profileId-1577611')
    expect(modelUrlOf({ Description: sEscaped.replaceAll('&', '&amp;') })).toBe('https://makerworld.com/en/models/1507281-kit#profileId-1577611')
    expect(modelUrlOf({ Description: sEscaped, DesignModelId: '525704', DesignProfileId: '445292' })).toBe(
      'https://makerworld.com/es/models/525704#profileId-445292',
    )
    expect(modelUrlOf({ Description: 'Cover https://makerworld.bblmw.com/a.jpg and model https://www.printables.com/model/9-x' })).toBe(
      'https://www.printables.com/model/9-x',
    )
  })
  it('builds the MakerWorld page from its ids, and finds nothing otherwise', () => {
    expect(modelUrlOf({ DesignModelId: '3339362', DesignProfileId: '3700000' })).toBe('https://makerworld.com/es/models/3339362#profileId-3700000')
    expect(modelUrlOf({ Designer: 'Studio Wymr', License: 'BY-NC-SA' })).toBeUndefined()
  })
})
