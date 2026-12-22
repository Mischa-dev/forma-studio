/** A click on a picture, from 0 to 1 across and down. */
export type Click = { x: number; y: number; keep: boolean };
/** Left, top, right and bottom, from 0 to 1. */
export type Box = [number, number, number, number];
export type Prompt = { clicks: Click[]; box?: Box };
/** What the model returns for a square picture: above 0 is inside the object. */
export const side = 256;
export type Answer = {
  /** `side` × `side` values stretched over the whole picture. */
  mask: Float32Array;
  /** How sure the model is of the outline, from 0 to 1. */
  score: number;
};
export type Followed = Answer & { visible: boolean };

export type Ask =
  | { do: "open"; follow: boolean; card: string }
  | { do: "look"; picture: ImageBitmap }
  | { do: "pick"; look: number; prompt: Prompt }
  | { do: "forget"; look: number }
  | {
      do: "begin";
      look: number;
      at: number;
      prompt: Prompt;
      choice?: Float32Array;
    }
  | { do: "follow"; picture: ImageBitmap; at: number }
  | { do: "restart" };
export type Reply = {
  id: number;
  progress?: number;
  result?: unknown;
  error?: string;
};
