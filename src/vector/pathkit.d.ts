declare module 'pathkit-wasm' {
  interface Path {
    delete(): void
    setFillType(key: number): void
    getFillTypeString(): 'evenodd' | 'nonzero'
    toSVGString(): string
    op(path: Path, op: number): Path | null
    simplify(): Path | null
    stroke(style: { width: number; cap: number; join: number; miter_limit: number }): Path | null
    dash(on: number, off: number, phase: number): Path | null
  }
  export interface Kit {
    FromSVGString(d: string): Path | null
    PathOp: Record<'UNION' | 'DIFFERENCE' | 'XOR' | 'INTERSECT', number>
    FillType: Record<'EVENODD' | 'WINDING', number>
    StrokeCap: Record<string, number>
    StrokeJoin: Record<string, number>
  }
  export default function init(options: {
    locateFile?: (file: string) => string
    wasmBinary?: Uint8Array
  }): Promise<Kit>
}
