import type * as Ort from "onnxruntime-web/wasm";
import plainWasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import cardWasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import {
  type Answer,
  type Ask,
  type Followed,
  type Prompt,
  side,
} from "./types";
import { choose, enlarge } from "./shapes";

// EdgeTAM sees every picture as a square of this size.
const size = 1024;
const grid = 64,
  cells = grid * grid,
  depth = 256,
  width = 64;
// How many earlier pictures it can hold in mind, and how many object summaries.
const recent = 6,
  summaries = 16,
  anchors = 3;
const names = ["see", "pick", "recall", "remember"] as const;
type Name = (typeof names)[number];
type Features = Record<"feats0" | "feats1" | "feats2", Ort.Tensor>;
type Memory = {
  at: number;
  tokens: Float32Array;
  places: Float32Array;
  pointer: Float32Array;
};

let ort: typeof Ort;
let provider: "webgpu" | "wasm" = "wasm";
const sessions = {} as Record<Name, Ort.InferenceSession>;
let times: Float32Array, nothing: Float32Array;
const looks = new Map<number, Features>();
let serial = 0;
let given: Memory[] = [],
  past: Memory[] = [];

async function hasCard(choice: string) {
  if (choice === "processor") return false;
  try {
    const gpu = (
      navigator as unknown as {
        gpu?: { requestAdapter(): Promise<{ info?: object } | null> };
      }
    ).gpu;
    const adapter = await gpu?.requestAdapter();
    if (choice === "any") return !!adapter;
    // A pretend card runs on the processor, where the ordinary way is faster.
    const info = adapter as unknown as {
      isFallbackAdapter?: boolean;
      info?: { isFallbackAdapter?: boolean };
    };
    return (
      !!adapter && !(info.isFallbackAdapter || info.info?.isFallbackAdapter)
    );
  } catch {
    return false;
  }
}
async function setUp(card: boolean) {
  provider = card ? "webgpu" : "wasm";
  ort = card
    ? ((await import("onnxruntime-web/webgpu")) as unknown as typeof Ort)
    : await import("onnxruntime-web/wasm");
  ort.env.wasm.wasmPaths = {
    wasm: new URL(card ? cardWasm : plainWasm, self.location.origin).href,
  };
  ort.env.wasm.numThreads =
    self.crossOriginIsolated && !card
      ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1))
      : 1;
  ort.env.logLevel = "error";
}
const files = new Map<string, Promise<ArrayBuffer>>();
let loaded = 0,
  wanted = 1;
function load(file: string, progress: (n: number) => void) {
  let data = files.get(file);
  if (!data) {
    data = (async () => {
      const response = await fetch("/models/" + file);
      if (
        !response.ok ||
        !response.body ||
        response.headers.get("content-type")?.includes("text/html")
      )
        throw Error(
          "Forma couldn’t load what it needs to recognize objects. Check your connection, then try again.",
        );
      const parts: Uint8Array<ArrayBuffer>[] = [];
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        loaded += value.length;
        progress(Math.min(1, loaded / wanted));
      }
      return new Blob(parts).arrayBuffer();
    })();
    files.set(file, data);
    data.catch(() => files.delete(file));
  }
  return data;
}
const megabytes = { see: 10, pick: 11.1, recall: 10.5, remember: 3.4 };
async function open(
  follow: boolean,
  choice: string,
  progress: (n: number) => void,
) {
  const need = names.filter(
    (n) => !sessions[n] && (follow || n === "see" || n === "pick"),
  );
  if (!need.length) return;
  loaded = 0;
  wanted = need.reduce((n, name) => n + megabytes[name] * 1e6, 0);
  if (!ort) await setUp(await hasCard(choice));
  const start = async () => {
    for (const name of need)
      sessions[name] ??= await ort.InferenceSession.create(
        new Uint8Array(await load(name + ".onnx", progress)),
        {
          executionProviders: [provider],
        },
      );
  };
  await Promise.all(need.map((name) => load(name + ".onnx", progress)));
  try {
    await start();
  } catch (e) {
    if (provider === "wasm") throw e;
    // Some cards are listed but can't run the model.
    for (const name of names) delete sessions[name];
    looks.clear();
    await setUp(false);
    await start();
  }
  if (!times) {
    const data = new Float32Array(await load("recall.bin", progress));
    times = data.subarray(0, 7 * width);
    nothing = data.subarray(7 * width);
  }
  // The sessions hold their own copy now.
  files.clear();
}

const mean = [0.485, 0.456, 0.406],
  spread = [0.229, 0.224, 0.225];
let surface: OffscreenCanvas | undefined;
async function look(picture: ImageBitmap): Promise<Features> {
  surface ??= new OffscreenCanvas(size, size);
  const ctx = surface.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(picture, 0, 0, size, size);
  picture.close();
  const { data } = ctx.getImageData(0, 0, size, size);
  const pixels = new Float32Array(3 * size * size);
  for (let c = 0; c < 3; c++) {
    const scale = 1 / (255 * spread[c]),
      shift = mean[c] / spread[c],
      start = c * size * size;
    for (let k = 0, j = c; k < size * size; k++, j += 4)
      pixels[start + k] = data[j] * scale - shift;
  }
  return (await sessions.see.run({
    pixel_values: new ort.Tensor("float32", pixels, [1, 3, size, size]),
  })) as unknown as Features;
}
async function decode(f: Features, seen: Ort.Tensor, prompt?: Prompt) {
  const points: number[] = [],
    labels: number[] = [];
  if (prompt?.box) {
    const [a, b, c, d] = prompt.box;
    points.push(a, b, c, d);
    labels.push(2, 3);
  }
  for (const click of prompt?.clicks || []) {
    points.push(click.x, click.y);
    labels.push(+click.keep);
  }
  const real = labels.length;
  if (!real) {
    points.push(0, 0);
    labels.push(-1);
  }
  const out = await sessions.pick.run({
    feats0: f.feats0,
    feats1: f.feats1,
    feats2: seen,
    input_points: new ort.Tensor(
      "float32",
      Float32Array.from(points, (n) => n * size),
      [1, 1, labels.length, 2],
    ),
    input_labels: new ort.Tensor("int32", Int32Array.from(labels), [
      1,
      1,
      labels.length,
    ]),
  });
  const masks = out.masks.data as Float32Array,
    scores = out.iou_scores.data as Float32Array,
    pointers = out.object_pointers.data as Float32Array;
  // One click can mean a part or the whole, so the model offers three. With
  // more to go on, its first answer is the one to trust.
  const use = real > 1 ? [0] : [1, 2, 3];
  const answers = use.map((k) => ({
    mask: masks.slice(k * side * side, (k + 1) * side * side),
    pointer: pointers.slice(k * depth, (k + 1) * depth),
    score: scores[k],
  }));
  return {
    answers,
    visible: (out.object_score_logits.data as Float32Array)[0] > 0,
  };
}
const best = <T extends { score: number }>(rows: T[]) =>
  rows.reduce((a, b) => (b.score > a.score ? b : a));

/** The picture's features, with nothing remembered yet. */
function fresh(f: Features) {
  const data = Float32Array.from(f.feats2.data as Float32Array);
  for (let c = 0; c < depth; c++)
    for (let k = c * cells; k < (c + 1) * cells; k++) data[k] += nothing[c];
  return new ort.Tensor("float32", data, [1, depth, grid, grid]);
}
function turned(data: Float32Array) {
  const out = new Float32Array(data.length);
  for (let c = 0; c < depth; c++)
    for (let k = 0; k < cells; k++) out[k * depth + c] = data[c * cells + k];
  return out;
}
let positions: Float32Array | undefined;
/** Where each cell is, as the model was taught: waves across and down. */
function places() {
  if (positions) return positions;
  positions = new Float32Array(cells * depth);
  const half = depth / 2;
  for (let y = 0; y < grid; y++)
    for (let x = 0; x < grid; x++) {
      const at = (y * grid + x) * depth;
      const v = ((y + 1) / (grid + 1e-6)) * 2 * Math.PI,
        u = ((x + 1) / (grid + 1e-6)) * 2 * Math.PI;
      for (let k = 0; k < half; k++) {
        const wave = 10000 ** ((2 * Math.floor(k / 2)) / half);
        positions[at + k] = k % 2 ? Math.cos(v / wave) : Math.sin(v / wave);
        positions[at + half + k] =
          k % 2 ? Math.cos(u / wave) : Math.sin(u / wave);
      }
    }
  return positions;
}
/** The picture's features in the light of what the object looked like before. */
async function recall(f: Features, at: number) {
  // Without a graphics card, look back less far. It is much quicker and nearly as steady.
  const quick = provider === "wasm";
  const near = given
    .slice()
    .sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))
    .slice(0, quick ? 1 : anchors);
  if (!near.length) return fresh(f);
  const last = past.slice(quick ? -2 : -recent);
  const rows = [
    ...near.map((m) => ({ m, age: 7 })),
    ...last.map((m, k) => ({ m, age: last.length - k })),
  ];
  const block = near[0].tokens.length;
  const memory = new Float32Array(rows.length * block),
    where = new Float32Array(rows.length * block);
  rows.forEach(({ m, age }, n) => {
    memory.set(m.tokens, n * block);
    for (let k = 0; k < block; k++)
      where[n * block + k] =
        m.places[k] + times[(age - 1) * width + (k % width)];
  });
  const all = [...near, ...past.slice(-(summaries - near.length)).reverse()];
  const pointers = new Float32Array(all.length * depth);
  all.forEach((m, n) => pointers.set(m.pointer, n * depth));
  const list = (data: Float32Array, wide: number) =>
    new ort.Tensor("float32", data, [data.length / wide, 1, wide]);
  const out = await sessions.recall.run({
    current_vision_features: list(turned(f.feats2.data as Float32Array), depth),
    current_vision_position_embeddings: list(places(), depth),
    spatial_memory: list(memory, width),
    spatial_memory_position_embeddings: list(where, width),
    pointer_memory: list(pointers, width),
    pointer_memory_position_embeddings: list(
      new Float32Array(pointers.length),
      width,
    ),
  });
  const seen = out.conditioned_features.data as Float32Array;
  const back = new Float32Array(seen.length);
  for (let k = 0; k < cells; k++)
    for (let c = 0; c < depth; c++) back[c * cells + k] = seen[k * depth + c];
  return new ort.Tensor("float32", back, [1, depth, grid, grid]);
}
async function remember(
  f: Features,
  at: number,
  mask: Float32Array,
  pointer: Float32Array,
  asked: boolean,
) {
  const out = await sessions.remember.run({
    vision_features: f.feats2,
    pred_masks_high_res: new ort.Tensor(
      "float32",
      enlarge(mask, side, side, size, size),
      [1, 1, size, size],
    ),
    is_mask_from_pts: new ort.Tensor("bool", new Uint8Array([+asked]), [1]),
  });
  const memory: Memory = {
    at,
    tokens: Float32Array.from(out.memory_tokens.data as Float32Array),
    places: Float32Array.from(out.memory_pos_enc.data as Float32Array),
    pointer,
  };
  if (asked)
    given = [...given.filter((m) => Math.abs(m.at - at) > 1e-4), memory];
  else past = [...past, memory].slice(-summaries);
}
async function answer(
  ask: Ask,
  progress: (n: number) => void,
): Promise<unknown> {
  switch (ask.do) {
    case "open":
      await open(ask.follow, ask.card, progress);
      return provider;
    case "look": {
      const f = await look(ask.picture);
      looks.set(++serial, f);
      // Each look holds about 16 MB.
      for (const id of looks.keys()) if (looks.size > 3) looks.delete(id);
      return serial;
    }
    case "forget":
      return void looks.delete(ask.look);
    case "pick": {
      const f = looks.get(ask.look);
      if (!f) throw Error("Move to another frame and back, then click again.");
      const { answers } = await decode(f, fresh(f), ask.prompt);
      return answers.map(({ mask, score }): Answer => ({ mask, score }));
    }
    case "restart":
      given = [];
      past = [];
      return;
    case "begin": {
      const f = looks.get(ask.look);
      if (!f) throw Error("Move to another frame and back, then click again.");
      past = [];
      // A correction starts from what is already known about the object.
      const { answers } = await decode(f, await recall(f, ask.at), ask.prompt);
      const chosen = ask.choice ? choose(answers, ask.choice) : best(answers);
      await remember(
        f,
        ask.at,
        ask.choice || chosen.mask,
        chosen.pointer,
        true,
      );
      return { mask: ask.choice || chosen.mask, score: chosen.score };
    }
    case "follow": {
      const f = await look(ask.picture);
      const { answers, visible } = await decode(f, await recall(f, ask.at));
      const { mask, pointer, score } = best(answers);
      await remember(f, ask.at, mask, pointer, false);
      const result: Followed = { mask, score, visible };
      return result;
    }
  }
}
let queue = Promise.resolve();
function listen(port: MessagePort) {
  port.onmessage = ({ data }: MessageEvent<Ask & { id: number }>) => {
    const { id } = data;
    // One at a time. The model can't answer two questions at once.
    queue = queue.then(async () => {
      try {
        const result = await answer(data, (progress) =>
          port.postMessage({ id, progress }),
        );
        port.postMessage({ id, result: result ?? null });
      } catch (e) {
        port.postMessage({
          id,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    });
  };
}
self.onmessage = ({ data }: MessageEvent<{ port: MessagePort }>) =>
  listen(data.port);
