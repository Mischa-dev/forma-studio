declare module 'fontkit' {
  export type Glyph = { id: number; path: { toSVG: () => string } }
  interface Face {
    unitsPerEm: number
    variationAxes: { wght?: { min: number; max: number } }
    getVariation: (axes: { wght: number }) => Face
    layout: (s: string) => {
      glyphs: Glyph[]
      positions: { xOffset: number; yOffset: number; xAdvance: number }[]
      advanceWidth: number
    }
  }
  export interface Font extends Face {
    familyName?: string
    subfamilyName?: string
    postscriptName?: string
    italicAngle?: number
    name: { records: Record<string, Record<string, string> | undefined> }
    'OS/2'?: {
      usWeightClass: number
      usWidthClass: number
      fsType?: { noEmbedding: boolean }
      fsSelection?: { italic: boolean; oblique: boolean }
    }
  }
  export function create(bytes: Uint8Array): Font
}
