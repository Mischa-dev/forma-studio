import workerFile from "./worker?worker&url";
import type { Answer, Ask, Followed, Prompt, Reply } from "./types";

type Waiting = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  progress?: (n: number) => void;
};
const broken =
  "Recognizing objects stopped unexpectedly. Close other tabs to free some memory, then try again.";

/**
 * Finds objects in pictures and follows them through video. Everything runs
 * on this computer, on the graphics card when there is one. Nothing is sent.
 *
 *   const vision = await Vision.open()
 *   const look = await vision.look(picture)         // slow part, once per picture
 *   const answers = await vision.pick(look, prompt) // quick, once per click
 */
export class Vision {
  private waiting = new Map<number, Waiting>();
  private serial = 0;
  private closed = false;
  /** Whether the graphics card does the work. Without one, following is far slower. */
  card = false;
  private constructor(
    private port: MessagePort,
    private frame: HTMLIFrameElement,
  ) {
    port.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.error !== undefined && !data.id)
        return this.fail(Error(data.error || broken));
      const w = this.waiting.get(data.id);
      if (!w) return;
      if (data.progress !== undefined) return w.progress?.(data.progress);
      this.waiting.delete(data.id);
      if (data.error !== undefined) w.reject(Error(data.error || broken));
      else w.resolve(data.result);
    };
  }
  /** Set `follow` to also load what is needed to track an object through video. */
  static async open(
    options: {
      follow?: boolean;
      progress?: (n: number) => void;
      signal?: AbortSignal;
    } = {},
  ) {
    const { signal } = options;
    signal?.throwIfAborted();
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.src = "/models/room.html";
    const ready = new Promise<void>((resolve, reject) => {
      const done = (fn: () => void) => {
        clearTimeout(timer);
        window.removeEventListener("message", hear);
        signal?.removeEventListener("abort", stop);
        fn();
      };
      const hear = (e: MessageEvent) => {
        if (e.source === frame.contentWindow && e.data?.room) done(resolve);
      };
      const stop = () => done(() => reject(signal!.reason));
      const timer = setTimeout(
        () =>
          done(() =>
            reject(
              Error(
                "Forma couldn’t load what it needs to recognize objects. Reload and try again.",
              ),
            ),
          ),
        20000,
      );
      window.addEventListener("message", hear);
      signal?.addEventListener("abort", stop);
    });
    document.body.append(frame);
    try {
      await ready;
    } catch (e) {
      frame.remove();
      throw e;
    }
    const { port1, port2 } = new MessageChannel();
    frame.contentWindow!.postMessage({ worker: workerFile }, location.origin, [
      port2,
    ]);
    const vision = new Vision(port1, frame);
    const stop = () => vision.close();
    signal?.addEventListener("abort", stop, { once: true });
    try {
      vision.card =
        (await vision.ask<string>(
          {
            do: "open",
            follow: !!options.follow,
            card: localStorage.getItem("forma-renderer") || "",
          },
          [],
          options.progress,
        )) === "webgpu";
      signal?.throwIfAborted();
    } catch (e) {
      vision.close();
      throw signal?.aborted ? signal.reason : e;
    } finally {
      signal?.removeEventListener("abort", stop);
    }
    return vision;
  }
  private ask<T>(
    ask: Ask,
    transfer: Transferable[] = [],
    progress?: (n: number) => void,
  ) {
    return new Promise<T>((resolve, reject) => {
      if (this.closed) return reject(Error("Closed."));
      const id = ++this.serial;
      this.waiting.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        progress,
      });
      this.port.postMessage({ ...ask, id }, transfer);
    });
  }
  private fail(e: Error) {
    for (const w of this.waiting.values()) w.reject(e);
    this.waiting.clear();
  }
  /** Study a picture. The bitmap is used up. Returns a number to pick from it with. */
  look(picture: ImageBitmap) {
    return this.ask<number>({ do: "look", picture }, [picture]);
  }
  /**
   * The object at the clicks or in the box. One click gives three answers, from
   * different readings of what was meant. More clicks, or a box, give one.
   */
  pick(look: number, prompt: Prompt) {
    return this.ask<Answer[]>({ do: "pick", look, prompt });
  }
  forget(look: number) {
    return this.ask<void>({ do: "forget", look });
  }
  /** Start following an object from a picture, or correct it there. */
  begin(look: number, at: number, prompt: Prompt, choice?: Float32Array) {
    return this.ask<Answer>({ do: "begin", look, at, prompt, choice });
  }
  /** The same object in the next picture. */
  follow(picture: ImageBitmap, at: number) {
    return this.ask<Followed>({ do: "follow", picture, at }, [picture]);
  }
  /** Forget the object that was being followed. */
  restart() {
    return this.ask<void>({ do: "restart" });
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.fail(new DOMException("Closed.", "AbortError"));
    this.port.close();
    // Its worker ends with it.
    this.frame.remove();
  }
}
