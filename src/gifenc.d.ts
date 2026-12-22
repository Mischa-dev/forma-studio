declare module 'gifenc' {
  type Palette = number[][]
  type Pixels = Uint8Array | Uint8ClampedArray
  type Format = 'rgb565' | 'rgb444' | 'rgba4444'
  export function GIFEncoder(): {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options: {
        palette: Palette
        delay: number
        repeat?: number
        transparent?: boolean
        transparentIndex?: number
        dispose?: number
      },
    ): void
    finish(): void
    bytes(): Uint8Array<ArrayBuffer>
  }
  export function quantize(pixels: Pixels, colors: number, options?: { format?: Format }): Palette
  export function applyPalette(pixels: Pixels, palette: Palette, format?: Format): Uint8Array
}
