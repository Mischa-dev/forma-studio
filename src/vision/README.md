# Recognizing objects

`vision.ts` finds the object under a click and follows it through video. It runs
Meta's EdgeTAM (Apache 2.0) in a worker, on the graphics card through WebGPU or
on the processor. Pictures never leave the computer.

```ts
const vision = await Vision.open({ progress, signal }); // add follow: true to track
const look = await vision.look(await createImageBitmap(canvas)); // once per picture
const answers = await vision.pick(look, {
  clicks: [{ x: 0.4, y: 0.6, keep: true }],
});
```

- Clicks and boxes run from 0 to 1 over the picture. The model sees it stretched to a square.
- One click returns three answers: a part, a larger part and the whole, in no fixed order. Two
  clicks or a box return one.
- A mask is 256 × 256 values stretched over the picture. Above 0 is inside. `clean` removes
  specks and `refine` fits the edge to the picture at the size you want (both in `shapes.ts`).
- The model remembers three pictures it has looked at, about 16 MB each.
- To track, call `restart`, `begin` on a picture with clicks, then `follow` for each next one.
- `localStorage['forma-renderer'] = 'processor'` turns the graphics card off.

Measured on a cloud machine with 4 cores and no graphics card, in Chrome: loading 2 s, studying a
picture 1.2 s, a click 0.1 to 0.2 s, following 3 s a frame. One core took about twice as long to study.
