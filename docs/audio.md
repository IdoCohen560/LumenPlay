# Spatial mixes and branching dialogue

Run `npm run build` in the checkout. Chromium is needed for the offline stereo renderer. The examples use original text and procedural music. All output directories must be fresh.

```sh
node cli/lumen.mjs schema audio --json
node cli/lumen.mjs audio --file recipes/audio.json --dry-run --json
node cli/lumen.mjs audio --file recipes/audio.json --out harbor-mix --json
node cli/lumen.mjs assets pack --project harbor-mix --json
node cli/lumen.mjs schema dialogue --json
node cli/lumen.mjs dialogue --file recipes/radio.json --dry-run --json
node cli/lumen.mjs dialogue --file recipes/radio.json --out radio --speech --json
python3 -m http.server 8765 --bind 127.0.0.1 --directory radio
```

Omit `--speech` to build with captions and music only. The [voice guide](generation.md) covers providers and declaration requirements. Visit [the local inspector](http://127.0.0.1:8765/). Play audio starts the current line and background loop. Choose a reply, save, reload and restore. Switch between English and Spanish. Skip voice keeps the caption and choices available.

## Render a stereo path

The [mix recipe](../recipes/audio.json) gives one listener position per beat. X points right. Each entry also sets obstruction, room send and optional transient strength between zero and one. Specify the first stem at beat zero and later stems in increasing order. Each note occupies one beat. The renderer crossfades over one beat using a fixed four-tap impulse response. The preview runs the full offline render without writing. Inspect changes in seconds, left and right RMS levels per beat, duration, normalized peak and the WAV digest. Compare digests on the same browser and platform. The export adds mix.wav, report.json and an asset catalog for packing.

## Browser integration

Use the optional `lumenplay/audio` module. Create and resume the context from a user gesture. Keep music on its own bus. The caller owns the audio context.

```js
import { soundstage, room, noiseBurst, score } from "lumenplay/audio";
const ctx = new AudioContext();
await ctx.resume();
const mix = soundstage(ctx, 16);
mix.volume("music", 0.6);
await mix.streamMusic("music/harbor.ogg");
const line = mix.play(voiceBuffer, "speech");
const space = room(ctx, mix.buses.effects, impulseResponse);
space.move([2, 0, 1], listenerPosition, obstruction, 0.25);
const sound = ctx.createBufferSource();
sound.buffer = noiseBurst(ctx, 42);
sound.connect(space.input);
sound.start();
```

- The decoded voice pool rejects lower priority newcomers with null and replaces the oldest equally low priority voice when full. Default priorities are 10 for speech and zero for effects and music. Stop a handle with `line?.stop()`. Speech reduces music to 25% until the last speech handle ends. Direct node connections and the stream are outside the pool.
- `streamMusic` uses one looping HTML audio element. Serve trusted local relative media paths with range support and a same-origin media policy. It bypasses the decoded asset store. The browser decides how much to buffer. On context suspension the mixer stops speech, clears ducking and pauses the stream. Call `mix.interrupt()` for application interruptions and `await mix.resume()` from a gesture to resume.
- Use `room` with a caller-provided impulse and update positions in listener-aligned coordinates. Attenuation starts beyond one unit. Supply an obstruction estimate from your own geometry or physics ray tests. Stereo panning, low-pass filtering and convolution run in the audio graph. The caller controls impulse normalization and master headroom.
- For beat-driven playback stop the stream and create `const music = score(ctx, mix.buses.music, 120)`. Call `music.switchTo(stem, requestedContextTime)` with decoded loops of whole beats. It returns the actual boundary. Requests serialize at least one beat apart. The first loop starts at full gain. Later transitions use complementary linear ramps. Up to 16 active or queued stems are supported.
- On teardown disconnect your nodes, dispose the score, room and mixer, then close the context. Avoid clipping when combining sources. The offline renderer rejects silent or clipped PCM.

## Author a conversation

The [radio script](../recipes/radio.json) embeds an audio-only media recipe. Each node ID matches a dialogue line in the default locale. Add translated lines with the same ID. Every choice supplies localized labels, a target node, required flags and flags to set. An empty choice list ends a branch. The CLI checks at most 512 reachable combinations of node and flags. It rejects broken references, unused choices, locked branches and states with no route to an ending. The ending count includes distinct flag combinations.

```js
import { conversation } from "lumenplay/dialogue";
const script = await (await fetch("./script.json")).json();
const session = conversation(script);
session.choose("clear");
session.language("es-MX");
const line = session.view();
caption.textContent = line.text;
const restored = conversation(script, session.save());
```

Render strings with textContent. The runtime checks exact locale, language and script default. Missing audio retains text. Calling `skip()` suppresses the audio reference until the next choice or language change. Stop any active voice in the host. The [inspector](../dialogue-preview/preview.js) invalidates pending decodes as well. Saves include revision, locale, skipped state and up to 256 choices. Restore replays legal choices to rebuild flags and restarts the current line. Treat client saves as untrusted for any server-side rewards.

See [audio and dialogue checks](plan/evidence/audio.md) for measurements and remaining limits.

## Sequence notes on simulation ticks

Use `lumenplay/sequencer` to drive a synthesizer or map notes to samples in any fixed-step game. This module has no browser dependencies.

```js
import { sequencer } from "lumenplay/sequencer";

const notesAt = sequencer({
  bpm: 120,
  subdivisions: 2,
  steps: [[57, 64], [], [69], [72]],
});
function update(tick, playNote) {
  for (const hz of notesAt(tick)) playNote(hz);
}
```

Start at tick zero. At 60 ticks per second this loop plays a chord at tick 0, rests at tick 15, plays single notes at 30 and 45, then repeats at 60. Call once per simulation tick including catch-up ticks. The result lists new note attacks in Hz. Sustain and release belong to the instrument. A second call at the same tick returns the same attacks. Seeking requires no clock reset.

The optional second argument sets ticks per second from 16 to 1000. Choose an integer tempo from 30 to 240 BPM and one to four equal steps per beat. Provide one to 128 steps of up to four integer MIDI notes each. The sequencer snapshots the pattern, precomputes frozen frequency arrays and places fractional boundaries on the next available tick. The standalone `noteHz(note)` function takes MIDI numbers 0 through 127 and maps 69 to 440 Hz.

For a complete player, try the [platform score workflow](platform.md#compose-a-score).
