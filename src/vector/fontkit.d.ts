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
  export function create(bytes: Uint8Array): Face
}
