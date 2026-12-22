import { cubeSize, warpSize } from './model'
import type { Shader } from './gpu'
import type { GradeSetup } from './grade'
import type { WarpSetup } from './warp'

export const shaderHeader = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
uniform sampler2D picture;
uniform ivec2 size;
uniform ivec4 area;
uniform ivec3 origin;
out vec4 result;
ivec2 position() {
  return ivec2(int(gl_FragCoord.x) + origin.x, origin.z - 1 - int(gl_FragCoord.y) + origin.y);
}
`
/** Read a color table between its entries, as `sampleRGB` does in lut.ts. */
export const lookupTable = (size: number) => `vec3 at(ivec3 p) { return texelFetch(cube, p, 0).rgb; }
vec3 lookup(vec3 c) {
  float top = float(${size - 1});
  vec3 p = clamp(c * (top / 255.0), 0.0, top);
  ivec3 i = min(ivec3(p), ivec3(${size - 2}));
  vec3 f = p - vec3(i);
  float u = f.x, w = f.y, t = f.z;
  ivec3 du = ivec3(1, 0, 0), dw = ivec3(0, 1, 0), dt = ivec3(0, 0, 1);
  if (u < w) { float q = u; u = w; w = q; ivec3 d = du; du = dw; dw = d; }
  if (w < t) { float q = w; w = t; t = q; ivec3 d = dw; dw = dt; dt = d; }
  if (u < w) { float q = u; u = w; w = q; ivec3 d = du; du = dw; dw = d; }
  return (1.0 - u) * at(i) + (u - w) * at(i + du) + (w - t) * at(i + du + dw) + t * at(i + ivec3(1));
}`
// These follow processPixels in grade.ts line by line, in the same 0 to 255
// units and with the same rounding. Change both together.
export const gradeShader: Shader<GradeSetup> = {
  name: 'grade',
  fragment:
    shaderHeader +
    `
uniform sampler2D tables;
uniform sampler3D cube;
uniform vec4 balanceColor; // warm, tint, sepia, mono
uniform vec4 saturation; // sat, vib, hue cos, hue sin
uniform vec4 finish; // fade, grain, invert, solarize
uniform vec4 look; // posterize steps, vignette, sharpen, LUT mix
uniform vec4 key; // color, tolerance
uniform vec2 keying; // softness, spill
uniform int split;
uniform bool keyed, hued, curved, balanced, mixed, lutted;
const vec3 weights = vec3(0.2126, 0.7152, 0.0722);
float ease(float t) {
  t = clamp(t, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
int byte(float n) { return int(clamp(floor(n + 0.5), 0.0, 255.0)); }
// Pictures with 16 bits a color read between the entries and are never rounded.
vec4 table(int row, float n) {
#ifdef DEEP
  n = clamp(n, 0.0, 255.0);
  int i = int(n);
  return mix(texelFetch(tables, ivec2(i, row), 0), texelFetch(tables, ivec2(min(i + 1, 255), row), 0), n - float(i));
#else
  return texelFetch(tables, ivec2(byte(n), row), 0);
#endif
}
float whole(float n) {
#ifdef DEEP
  return n;
#else
  return floor(n + 0.5);
#endif
}
vec4 pixel(ivec2 p) {
  vec4 c = texelFetch(picture, p, 0);
  if (c.a == 0.0) return vec4(0.0);
#ifdef DEEP
  return vec4(min(c.rgb / c.a, 1.0) * 255.0, c.a * 255.0);
#endif
  return vec4(floor(min(c.rgb / c.a, 1.0) * 255.0 + 0.5), floor(c.a * 255.0 + 0.5));
}
float most(vec3 c) { return max(c.r, max(c.g, c.b)); }
float least(vec3 c) { return min(c.r, min(c.g, c.b)); }
${lookupTable(cubeSize)}
float noise(ivec2 p) {
  uint n = (uint(p.x + 1) * 374761393u) ^ (uint(p.y + 1) * 668265263u);
  n = (n ^ (n >> 13)) * 1274126177u;
  n = (n ^ (n >> 16)) * 1540483477u;
  return float(int(n ^ (n >> 15))) / 4294967296.0;
}
void main() {
  ivec2 p = position();
  vec4 source = pixel(p);
  result = vec4(0.0);
  if (source.a == 0.0) return;
  vec3 c = source.rgb;
  float alpha = source.a;
  if (keyed) {
    float delta = distance(c, key.rgb);
    alpha = whole(alpha * ease((delta - key.a) / max(1.0, keying.x)));
    if (alpha == 0.0) return;
    if (keying.y > 0.0) {
      float k = keying.y * (1.0 - ease((delta - key.a) / (keying.x + 175.0)));
      if (key.g > key.r && key.g > key.b) c.g -= max(0.0, c.g - max(c.r, c.b)) * k;
      if (key.b > key.r && key.b > key.g) c.b -= max(0.0, c.b - max(c.r, c.g)) * k;
      if (key.r > key.g && key.r > key.b) c.r -= max(0.0, c.r - max(c.g, c.b)) * k;
    }
  }
  if (split != 0) {
    c.r = pixel(ivec2(clamp(p.x - split, 0, size.x - 1), p.y)).r;
    c.b = pixel(ivec2(clamp(p.x + split, 0, size.x - 1), p.y)).b;
  }
  if (look.z != 0.0 && p.x > 0 && p.y > 0 && p.x < size.x - 1 && p.y < size.y - 1)
    c += look.z * (4.0 * source.rgb - pixel(p - ivec2(1, 0)).rgb - pixel(p + ivec2(1, 0)).rgb
      - pixel(p - ivec2(0, 1)).rgb - pixel(p + ivec2(0, 1)).rgb);
  float light = table(0, dot(c, weights)).g;
  c = vec3(table(0, c.r).r, table(0, c.g).r, table(0, c.b).r) + light
    + vec3(balanceColor.x + balanceColor.y * 0.5, -balanceColor.y, balanceColor.y * 0.5 - balanceColor.x);
  if (balanced) c += table(2, dot(c, weights)).rgb;
  float luminance = dot(c, weights);
  c = luminance + (c - luminance) * (saturation.x
    + saturation.y * (1.0 - clamp((most(c) - least(c)) / 255.0, 0.0, 1.0))) * (1.0 - balanceColor.w);
  if (hued) {
    float u = (2.0 * c.r - c.g - c.b) / 3.0, w = (c.g - c.b) * 0.577350269;
    float a = u * saturation.z - w * saturation.w, k = u * saturation.w + w * saturation.z;
    c = (c.r + c.g + c.b) / 3.0 + vec3(a, -0.5 * a + 0.8660254 * k, -0.5 * a - 0.8660254 * k);
  }
  if (mixed) {
    float hi = most(c), d = hi - least(c);
    if (d > 0.5) {
      float h = hi == c.r ? (c.g - c.b) / d : hi == c.g ? 2.0 + (c.b - c.r) / d : 4.0 + (c.r - c.g) / d;
      if (h < 0.0) h += 6.0;
      vec3 m = texelFetch(tables, ivec2(int(floor(h * 60.0 + 0.5)), 3), 0).rgb;
      float u = (2.0 * c.r - c.g - c.b) / 3.0, w = (c.g - c.b) * 0.577350269;
      float a = u * m.x - w * m.y, k = u * m.y + w * m.x;
      vec3 t = vec3(a, -0.5 * a + 0.8660254 * k, -0.5 * a - 0.8660254 * k);
      c = t + dot(weights, c - t) + m.z * ease(d / 45.0);
    }
  }
  if (balanceColor.z != 0.0)
    c = mix(c, luminance * vec3(1.27, 1.1, 0.87) + vec3(16.0, 7.0, 0.0), balanceColor.z);
  if (curved) c = vec3(table(1, c.r).r, table(1, c.g).g, table(1, c.b).b);
  if (finish.x != 0.0) c = mix(c, vec3(124.0, 125.0, 137.0), finish.x * 0.8);
  if (finish.z != 0.0) c = mix(c, 255.0 - c, finish.z);
  if (finish.w != 0.0) c = mix(c, abs(2.0 * c - 255.0), finish.w);
  if (look.x != 0.0) c = floor(c / look.x + 0.5) * look.x;
  if (lutted) c = mix(c, lookup(c), look.w);
  ivec2 spot = p + area.xy;
  if (look.y != 0.0) {
    vec2 q = 2.0 * vec2(spot) / vec2(area.zw) - 1.0;
    c *= 1.0 - look.y * ease((dot(q, q) - 0.12) * 0.58);
  }
  if (finish.y != 0.0) c += finish.y * noise(spot);
  alpha /= 255.0;
  result = vec4(clamp(vec3(whole(c.r), whole(c.g), whole(c.b)), 0.0, 255.0) / 255.0 * alpha, alpha);
}`,
  bind({ gl, uniform, table, cube }, s) {
    gl.uniform4f(uniform('balanceColor'), s.warm, s.tint, s.sepia, s.mono)
    gl.uniform4f(uniform('saturation'), s.sat, s.vib, s.cs, s.sn)
    gl.uniform4f(uniform('finish'), s.fade, s.grain, s.inv, s.solarize)
    gl.uniform4f(uniform('look'), s.steps, s.vignette, s.sharp, s.lutMix)
    gl.uniform4f(uniform('key'), s.key[0], s.key[1], s.key[2], s.tolerance)
    gl.uniform2f(uniform('keying'), s.softness, s.spill)
    gl.uniform1i(uniform('split'), s.split)
    const flags = {
      keyed: s.keyed,
      hued: s.hue,
      curved: s.applyCurve,
      balanced: s.balance,
      mixed: s.mix,
      lutted: s.lut,
    }
    for (const [name, on] of Object.entries(flags)) gl.uniform1i(uniform(name), on ? 1 : 0)
    // Rows: exposure and light, curves, color wheels, hue families.
    table('tables', 1, s, 361, 4, () => {
      const data = new Float32Array(361 * 4 * 4)
      for (let n = 0; n < 361; n++) {
        const put = (row: number, values: ArrayLike<number>) => data.set(values, (row * 361 + n) * 4)
        if (n < 256) {
          put(0, [s.base[n], s.light[n]])
          put(1, [s.curves[0][n], s.curves[1][n], s.curves[2][n]])
          if (s.balance) put(2, s.balance.subarray(n * 3, n * 3 + 3))
        }
        if (s.mix) put(3, s.mix.subarray(n * 3, n * 3 + 3))
      }
      return data
    })
    cube('cube', 2, s.lut || noCube, s.lut ? cubeSize : 1)
  },
}
// WebGL wants a valid texture behind every sampler, used or not.
const noCube = new Float32Array(3)
const noMesh = {}

// Follows warpRows in warp.ts. The four neighbors are mixed by hand because
// the card's own filter has only 8 bits of position.
export const warpShader: Shader<WarpSetup> = {
  name: 'warp',
  fragment:
    shaderHeader +
    `
uniform sampler2D mesh;
uniform bool meshed;
uniform mat3 plane;
uniform vec2 lens; // strength, inverse zoom
vec2 push(vec2 p) {
  vec2 f = clamp(p, 0.0, 1.0) * float(${warpSize - 1});
  ivec2 i = min(ivec2(f), ivec2(${warpSize - 2}));
  vec2 t = f - vec2(i);
  vec2 a = mix(texelFetch(mesh, i, 0).rg, texelFetch(mesh, i + ivec2(1, 0), 0).rg, t.x);
  vec2 b = mix(texelFetch(mesh, i + ivec2(0, 1), 0).rg, texelFetch(mesh, i + ivec2(1), 0).rg, t.x);
  return mix(a, b, t.y);
}
vec4 at(ivec2 p) {
  if (p.x < 0 || p.y < 0 || p.x >= size.x || p.y >= size.y) return vec4(0.0);
  return texelFetch(picture, p, 0);
}
void main() {
  vec2 full = vec2(size), p = (vec2(position()) + 0.5) / full;
  if (meshed) p += push(p);
  if (lens.x != 0.0 || lens.y != 1.0) {
    vec2 d = (p - 0.5) * lens.y, s = 2.0 * full / max(full.x, full.y);
    p = 0.5 + d * (1.0 + lens.x * dot(d * d, s * s));
  }
  vec3 q = plane * vec3(p, 1.0);
  vec2 t = q.xy / q.z * full - 0.5;
  result = vec4(0.0);
  if (!(t.x > -1.0 && t.y > -1.0 && t.x < full.x && t.y < full.y)) return;
  ivec2 i = ivec2(floor(t));
  vec2 f = t - floor(t);
  result = mix(mix(at(i), at(i + ivec2(1, 0)), f.x), mix(at(i + ivec2(0, 1)), at(i + ivec2(1)), f.x), f.y);
}`,
  bind({ gl, uniform, table }, s) {
    gl.uniformMatrix3fv(uniform('plane'), true, s.matrix)
    gl.uniform2f(uniform('lens'), s.lens, s.zoom)
    gl.uniform1i(uniform('meshed'), s.mesh ? 1 : 0)
    const n = s.mesh ? warpSize : 1
    table('mesh', 1, s.mesh || noMesh, n, n, () => {
      const data = new Float32Array(n * n * 4)
      if (s.mesh) for (let j = 0; j < n * n; j++) data.set(s.mesh.subarray(j * 2, j * 2 + 2), j * 4)
      return data
    })
  },
}
