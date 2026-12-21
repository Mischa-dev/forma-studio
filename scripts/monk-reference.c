/* Renders tests/fixtures/monk-reference.i16 with the original MonkSynth C
 * code, so tests/monk.test.ts can compare Forma's port with it.
 *
 *   git clone https://github.com/JonET/monksynth
 *   git -C monksynth checkout 114fab1b66df22ad95faadb2abd7477a43d5754b
 *   cc -O2 -Imonksynth/dsp scripts/monk-reference.c monksynth/dsp/[a-z]*.c -lm -o monk-reference
 *   ./monk-reference > tests/fixtures/monk-reference.i16
 *
 * One sample at a time keeps the result independent of the block size. */
#include "synth_internal.h"
#include <math.h>
#include <stdio.h>

static MonkSynthEngine *s;
static void run(int frames, int keep) {
    for (int i = 0; i < frames; i++) {
        float l, r;
        monk_synth_process(s, &l, &r, 1);
        if (!keep)
            continue;
        short out[2] = {(short)lrintf(l * 32767), (short)lrintf(r * 32767)};
        fwrite(out, 2, 2, stdout);
    }
}
int main(void) {
    s = monk_synth_new(22050);
    monk_synth_set_sample_rate(s, 22050);
    monk_synth_set_glide(s, 0.3f);
    monk_synth_set_vowel(s, 0.7f);
    monk_synth_set_voice(s, 0.6f);
    monk_synth_set_vibrato(s, 0.5f);
    monk_synth_set_vibrato_rate(s, 0.6f);
    monk_synth_set_aspiration(s, 0.7f);
    monk_synth_set_attack(s, 0.1f);
    monk_synth_set_release(s, 0.3f);
    monk_synth_set_unison(s, 4);
    monk_synth_set_unison_detune(s, 15);
    monk_synth_set_unison_voice_spread(s, 0.15f);
    monk_synth_set_delay_mix(s, 0.5f);
    run(22050, 0); /* settle the smoothed gains */
    s->current_out_gain = -1;
    monk_synth_note_on(s, 48, 1);
    run(6000, 1);
    monk_synth_note_on(s, 55, 1);
    run(1000, 1);
    monk_synth_note_off(s, 48);
    run(7000, 1);
    monk_synth_note_off(s, 55);
    run(8050, 1);
    return 0;
}
