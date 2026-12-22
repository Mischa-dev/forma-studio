import { type Box, side } from "./types";

/** Resize a field of values smoothly. Both are stretched over the same picture. */
export function enlarge(
  from: Float32Array,
  w: number,
  h: number,
  W: number,
  H: number,
) {
  const out = new Float32Array(W * H);
  const left = new Int32Array(W),
    right = new Int32Array(W),
    part = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const u = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / W - 0.5));
    left[x] = Math.floor(u);
    right[x] = Math.min(w - 1, left[x] + 1);
    part[x] = u - left[x];
  }
  for (let y = 0; y < H; y++) {
    const v = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / H - 0.5)),
      a = Math.floor(v) * w,
      b = Math.min(h - 1, Math.floor(v) + 1) * w,
      s = v - Math.floor(v);
    for (let x = 0, k = y * W; x < W; x++, k++) {
      const l = left[x],
        r = right[x],
        t = part[x];
      const top = from[a + l] + (from[a + r] - from[a + l]) * t,
        low = from[b + l] + (from[b + r] - from[b + l]) * t;
      out[k] = top + (low - top) * s;
    }
  }
  return out;
}
/** The answer closest to a mask that someone already chose. */
export function choose<T extends { mask: Float32Array }>(
  answers: T[],
  wanted: Float32Array,
) {
  const overlap = (m: Float32Array) => {
    let both = 0,
      any = 0;
    for (let k = 0; k < m.length; k++) {
      const a = m[k] > 0,
        b = wanted[k] > 0;
      if (a && b) both++;
      if (a || b) any++;
    }
    return any ? both / any : 0;
  };
  return answers.reduce((a, b) => (overlap(b.mask) > overlap(a.mask) ? b : a));
}
export const area = (mask: Float32Array) => {
  let n = 0;
  for (const v of mask) if (v > 0) n++;
  return n / mask.length;
};
/** Remove stray specks and close pinholes, which flicker when a mask moves. */
export function clean(mask: Float32Array, w = side, share = 0.04) {
  const out = Float32Array.from(mask),
    seen = new Uint8Array(mask.length),
    stack = new Int32Array(mask.length);
  const regions: { inside: boolean; cells: Int32Array; edge: boolean }[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (seen[start]) continue;
    const inside = mask[start] > 0;
    let end = 0,
      edge = false;
    stack[end++] = start;
    seen[start] = 1;
    for (let j = 0; j < end; j++) {
      const p = stack[j],
        x = p % w;
      if (!x || x === w - 1 || p < w || p >= mask.length - w) edge = true;
      const add = (q: number, ok: boolean) => {
        if (ok && !seen[q] && mask[q] > 0 === inside) {
          seen[q] = 1;
          stack[end++] = q;
        }
      };
      add(p - 1, x > 0);
      add(p + 1, x < w - 1);
      add(p - w, p >= w);
      add(p + w, p < mask.length - w);
    }
    regions.push({ inside, cells: stack.slice(0, end), edge });
  }
  const largest = Math.max(
    0,
    ...regions.filter((r) => r.inside).map((r) => r.cells.length),
  );
  for (const { inside, cells, edge } of regions) {
    if (inside && cells.length < largest * share)
      for (const p of cells) out[p] = -8;
    if (!inside && !edge && cells.length < largest * share * 0.25)
      for (const p of cells) out[p] = 8;
  }
  return out;
}
/** The box around everything inside, or nothing when the object is hidden. */
export function bounds(
  values: ArrayLike<number>,
  w: number,
  over = 0,
): Box | undefined {
  let a = w,
    b = Infinity,
    c = -1,
    d = -1;
  const h = values.length / w;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (values[y * w + x] > over) {
        if (x < a) a = x;
        if (x > c) c = x;
        if (y < b) b = y;
        d = y;
      }
  return c < 0 ? undefined : [a / w, b / h, (c + 1) / w, (d + 1) / h];
}
function blur(from: Float32Array, w: number, h: number, r: number) {
  const mid = new Float32Array(from.length),
    out = new Float32Array(from.length);
  const pass = (
    a: Float32Array,
    b: Float32Array,
    n: number,
    lines: number,
    step: number,
    jump: number,
  ) => {
    for (let l = 0; l < lines; l++) {
      const s = l * jump;
      let sum = 0;
      for (let k = -r; k <= r; k++)
        sum += a[s + Math.min(n - 1, Math.max(0, k)) * step];
      for (let k = 0; k < n; k++) {
        b[s + k * step] = sum / (2 * r + 1);
        sum +=
          a[s + Math.min(n - 1, k + r + 1) * step] -
          a[s + Math.max(0, k - r) * step];
      }
    }
  };
  pass(from, mid, w, h, 1, w);
  pass(mid, out, h, w, w, 1);
  return out;
}
/**
 * Turn the model's coarse answer into a soft mask that follows the edges in
 * the picture (He et al., "Guided Image Filtering"). `light` is the picture's
 * brightness from 0 to 1 at the size that is wanted.
 */
export function refine(
  mask: Float32Array,
  light: Float32Array,
  w: number,
  h: number,
) {
  const n = w * h;
  const rough = enlarge(mask, side, side, w, h);
  for (let k = 0; k < n; k++) rough[k] = 1 / (1 + Math.exp(-rough[k]));
  const r = Math.max(2, Math.round(Math.max(w, h) / 130));
  const mul = (a: Float32Array, b: Float32Array) => a.map((v, k) => v * b[k]);
  const mI = blur(light, w, h, r),
    mP = blur(rough, w, h, r),
    II = blur(mul(light, light), w, h, r),
    IP = blur(mul(light, rough), w, h, r);
  const slope = new Float32Array(n),
    base = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    slope[k] = (IP[k] - mI[k] * mP[k]) / (II[k] - mI[k] * mI[k] + 4e-4);
    base[k] = mP[k] - slope[k] * mI[k];
  }
  const a = blur(slope, w, h, r),
    b = blur(base, w, h, r);
  const out = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    // Only the edge is in question. The rest is what the model said.
    const v =
      rough[k] > 0.985 ? 1 : rough[k] < 0.015 ? 0 : a[k] * light[k] + b[k];
    const level = Math.round(255 * ((v - 0.5) * 1.5 + 0.5));
    out[k] = level < 8 ? 0 : level > 247 ? 255 : level;
  }
  return out;
}
