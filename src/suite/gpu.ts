import type { Area } from './grade'
import { type Paper, paper, paperSettings, writeDeep } from './paper'

// Runs picture effects on the graphics card. Everything here is optional: any
// failure returns false or undefined, and the caller uses the processor.
export type Shader<T> = {
  name: string
  fragment: string
  // Set the uniforms and textures. Unit 0 always holds the picture.
  bind: (tools: ShaderTools, setup: T) => void
}
export type ShaderTools = {
  gl: WebGL2RenderingContext
  uniform: (name: string) => WebGLUniformLocation | null
  // Upload a table once and reuse it until the data object changes.
  table: (name: string, unit: number, data: object, width: number, height: number, fill: () => Float32Array) => void
  cube: (name: string, unit: number, data: Float32Array, size: number) => void
}
type Program = { program: WebGLProgram; uniforms: Map<string, WebGLUniformLocation | null> }
type Table = { texture: WebGLTexture; data?: object }

const vertex = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`
// Large pictures are drawn in tiles, so the output buffer stays small.
const tile = 4096
// Ask the driver about errors only when memory could be short. The question
// makes the processor wait for the card.
const large = 12e6
const software = /swiftshader|llvmpipe|softpipe|software|basic render/i

type Deep = WebGL2RenderingContext & { drawingBufferStorage(format: number, w: number, h: number): void }
export class Card {
  private programs = new Map<string, Program | undefined>()
  private tables = new Map<string, Table>()
  private picture: WebGLTexture
  private limit: number
  private stored = false
  /**
   * Copy results through memory. Some computers cannot draw a deep picture
   * from the card straight onto a canvas.
   */
  copies = false
  private sheet?: { frame: WebGLFramebuffer; store: WebGLRenderbuffer; width: number; height: number }
  private constructor(
    private node: HTMLCanvasElement,
    readonly gl: WebGL2RenderingContext,
    readonly paper: Paper,
  ) {
    this.limit = gl.getParameter(gl.MAX_TEXTURE_SIZE)
    this.picture = this.texture(gl.TEXTURE_2D)
    gl.bindVertexArray(gl.createVertexArray())
    gl.disable(gl.BLEND)
    gl.disable(gl.DITHER)
  }
  static open(any = false, on: Paper = { deep: false, space: 'srgb' }) {
    const node = document.createElement('canvas')
    node.width = node.height = 1
    const gl = node.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      failIfMajorPerformanceCaveat: !any,
    })
    if (!gl) return
    if (!any) {
      // A pretend graphics card is slower than Forma's own processor code.
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
      if (software.test(name)) {
        gl.getExtension('WEBGL_lose_context')?.loseContext()
        return
      }
    }
    const range = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)
    if (!range || range.precision < 23) return
    if (on.deep) {
      if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return
      if (!('drawingBufferStorage' in gl)) return
      gl.drawingBufferColorSpace = gl.unpackColorSpace = on.space
    }
    return new Card(node, gl, on)
  }
  get lost() {
    return this.gl.isContextLost()
  }
  private texture(kind: number) {
    const { gl } = this,
      t = gl.createTexture()
    gl.bindTexture(kind, t)
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }
  private compile(shader: Shader<never>) {
    if (this.programs.has(shader.name)) return this.programs.get(shader.name)
    const { gl } = this,
      program = gl.createProgram()
    for (const [kind, text] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, shader.fragment],
    ] as const) {
      const part = gl.createShader(kind)!
      gl.shaderSource(part, this.paper.deep ? text.replace('\n', '\n#define DEEP\n') : text)
      gl.compileShader(part)
      gl.attachShader(program, part)
      gl.deleteShader(part)
    }
    gl.linkProgram(program)
    const ok = gl.getProgramParameter(program, gl.LINK_STATUS)
    if (!ok && !gl.isContextLost())
      console.warn('Graphics card effect unavailable · ' + shader.name, gl.getProgramInfoLog(program))
    const entry = ok ? { program, uniforms: new Map() } : undefined
    this.programs.set(shader.name, entry)
    return entry
  }
  // Replace the pixels of a canvas with the result of a shader. The canvas is
  // untouched when this returns false.
  run<T>(shader: Shader<T>, c: HTMLCanvasElement, setup: T, area?: Area) {
    const { gl, node } = this,
      { width: w, height: h } = c
    if (this.lost || w > this.limit || h > this.limit) return false
    const entry = this.compile(shader as unknown as Shader<never>)
    if (!entry) return false
    try {
      const tw = Math.min(tile, w),
        th = Math.min(tile, h)
      // Grow only. Resizing for every layer would allocate again each time.
      const { deep } = this.paper
      if (node.width < tw || node.height < th || (deep && !this.stored)) {
        if (node.width < tw) node.width = tw
        if (node.height < th) node.height = th
        // Resizing goes back to 8 bits a color.
        if (deep) (gl as Deep).drawingBufferStorage(gl.RGBA16F, node.width, node.height)
        this.stored = true
      }
      if (gl.drawingBufferWidth < tw || gl.drawingBufferHeight < th) return false
      const uniform = (name: string) => {
        if (!entry.uniforms.has(name)) entry.uniforms.set(name, gl.getUniformLocation(entry.program, name))
        return entry.uniforms.get(name)!
      }
      gl.useProgram(entry.program)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      shader.bind({ gl, uniform, table: this.table(uniform), cube: this.cube(uniform) }, setup)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.picture)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      if (deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, c)
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c)
      gl.uniform1i(uniform('picture'), 0)
      gl.uniform2i(uniform('size'), w, h)
      gl.uniform4i(uniform('area'), area?.x || 0, area?.y || 0, area?.width || w, area?.height || h)
      if (w * h > large && gl.getError()) return false
      const ctx = c.getContext('2d')!
      // The card can be lost between tiles. Collect them first, so a picture
      // is never left half finished for the processor to work on again.
      const single = w <= tile && h <= tile,
        sheet = single ? c : document.createElement('canvas')
      if (!single) {
        sheet.width = w
        sheet.height = h
      }
      const out = single ? ctx : sheet.getContext('2d', paperSettings())
      if (!out) return false
      ctx.save()
      ctx.resetTransform()
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      ctx.imageSmoothingEnabled = false
      try {
        for (let y = 0; y < h; y += tile)
          for (let x = 0; x < w; x += tile) {
            const a = Math.min(tile, w - x),
              b = Math.min(tile, h - y)
            if (deep && this.copies) this.stage()
            gl.viewport(0, node.height - b, a, b)
            // Tile origin, and the height used to turn the output upside down.
            gl.uniform3i(uniform('origin'), x, y, node.height)
            gl.drawArrays(gl.TRIANGLES, 0, 3)
            // Reading a lost card gives an empty picture. Stop before copying.
            if (gl.isContextLost()) return false
            if (deep && this.copies) {
              this.collect(out, x, y, a, b)
              continue
            }
            out.clearRect(x, y, a, b)
            out.drawImage(node, 0, 0, a, b, x, y, a, b)
          }
        if (!single) {
          ctx.clearRect(0, 0, w, h)
          ctx.drawImage(sheet, 0, 0)
        }
      } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        ctx.restore()
        // Hand back the memory of an unusually large picture.
        if (w * h > large) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      }
      return true
    } catch (e) {
      console.warn('Graphics card effect failed', e)
      return false
    }
  }
  /** Draw into memory of its own instead of the card's canvas. */
  private stage() {
    const { gl } = this,
      { width, height } = this.node
    this.sheet ??= { frame: gl.createFramebuffer(), store: gl.createRenderbuffer(), width: 0, height: 0 }
    const { sheet } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.frame)
    if (sheet.width === width && sheet.height === height) return
    gl.bindRenderbuffer(gl.RENDERBUFFER, sheet.store)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA16F, width, height)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, sheet.store)
    Object.assign(sheet, { width, height })
  }
  private collect(out: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    const { gl } = this,
      row = w * 4,
      rows = Math.max(1, Math.floor(2e6 / w)),
      flipped = new Float32Array(row * Math.min(h, rows))
    for (let top = 0; top < h; top += rows) {
      const n = Math.min(rows, h - top),
        data = new Float32Array(row * n)
      gl.readPixels(0, this.node.height - top - n, w, n, gl.RGBA, gl.FLOAT, flipped)
      for (let r = 0; r < n; r++)
        for (let j = 0, from = (n - 1 - r) * row, to = r * row; j < row; j += 4) {
          const a = flipped[from + j + 3],
            k = a > 0 ? 255 / a : 0
          data[to + j] = flipped[from + j] * k
          data[to + j + 1] = flipped[from + j + 1] * k
          data[to + j + 2] = flipped[from + j + 2] * k
          data[to + j + 3] = a * 255
        }
      writeDeep(out, { data, width: w, height: n }, x, y + top)
    }
  }
  private slot(name: string, kind: number, unit: number) {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0 + unit)
    let t = this.tables.get(name)
    if (!t) this.tables.set(name, (t = { texture: this.texture(kind) }))
    else gl.bindTexture(kind, t.texture)
    return t
  }
  private table =
    (uniform: ShaderTools['uniform']): ShaderTools['table'] =>
    (name, unit, data, width, height, fill) => {
      const { gl } = this,
        t = this.slot(name, gl.TEXTURE_2D, unit)
      gl.uniform1i(uniform(name), unit)
      if (t.data === data) return
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, fill())
      t.data = data
    }
  private cube =
    (uniform: ShaderTools['uniform']): ShaderTools['cube'] =>
    (name, unit, data, size) => {
      const { gl } = this,
        t = this.slot(name, gl.TEXTURE_3D, unit)
      gl.uniform1i(uniform(name), unit)
      if (t.data === data) return
      const rgba = new Float32Array(size ** 3 * 4)
      for (let j = 0; j < size ** 3; j++) rgba.set(data.subarray(j * 3, j * 3 + 3), j * 4)
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA32F, size, size, size, 0, gl.RGBA, gl.FLOAT, rgba)
      t.data = data
    }
}

type Slot = { card?: Card; asked: boolean; failures: number }
// One for ordinary pictures, and one for each kind of deep one.
const slots = new Map<string, Slot>()
// For support: set "forma-renderer" in this browser's storage to "processor"
// to rule the card out, or "any" to accept a software one.
function preference() {
  try {
    return localStorage.getItem('forma-renderer')
  } catch {
    return null
  }
}
export function graphicsCard() {
  const on = paper(),
    key = on.deep ? on.space : ''
  let slot = slots.get(key)
  if (!slot) slots.set(key, (slot = { asked: false, failures: 0 }))
  if (slot.card?.lost) {
    // The driver restarted or the computer slept. Try again, but not forever.
    slot.card = undefined
    slot.asked = ++slot.failures > 3
  }
  if (!slot.asked) {
    slot.asked = true
    const choice = preference()
    try {
      if (typeof document !== 'undefined' && choice !== 'processor')
        slot.card = Card.open(choice === 'any', on)
    } catch {
      slot.card = undefined
    }
  }
  return slot.card
}
