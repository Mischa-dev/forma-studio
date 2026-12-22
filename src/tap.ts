// Apart from touch.ts, so code that also runs without the interface doesn't load React.
/** A tap is over before it is acted on, so a drag that starts from one ends at once. */
export const wasTap = (e: object) => 'tapped' in e
