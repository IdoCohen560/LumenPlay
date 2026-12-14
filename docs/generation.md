# Generate and use a media pack

From a built checkout with Node 22, preview a recipe and create a scene-sized pack. The example uses no account, downloads, API keys or network services.

```sh
node cli/lumen.mjs schema recipe --json
node cli/lumen.mjs generate --file recipes/firefly.json --dry-run --json
node cli/lumen.mjs generate --file recipes/firefly.json --out firefly --json
node cli/lumen.mjs assets pack --project firefly --json
```

The [sample recipe](../recipes/firefly.json) includes an animated wisp, a gem, three moss texture maps, a short score, an effect and two translations. Copy the recipe and edit its data. Empty arrays are valid for unused categories. Keep at least one asset or caption.

- Sprite frames are rectangular arrays of equal-length rows. Each character selects a six-digit palette color. A period leaves a transparent pixel. A one-frame sprite works as an icon. The pivot uses fractions from the top left. Time is in seconds.
- Materials use the seed and material ID to build repeating albedo, normal and roughness textures. Use power-of-two sizes from 16 through 256.
- Tracks use one MIDI note per beat, with zero for a rest. Music loops. Effects play once. The mono 24 kHz PCM output includes peak and timing information in cues.json. The total score and effects budget is 180 seconds.
- Dialogue uses a line ID and locale pair. Add translations as separate lines. The runtime tries the requested locale, then its base language. It returns undefined when neither exists. Render text through textContent.

For optional English speech, add `--speech` to generate and use a new output directory. This invokes local FFmpeg with the Flite SLT voice. The default executable is /usr/bin/ffmpeg. A trusted host may set LUMEN_FFMPEG to an absolute executable path. Missing tools fail explicitly. Omit the flag for captions alone. With the default provider, other languages retain captions. Check your rights to the inputs and voice before redistribution. The license field records your declaration.

## Use from browser code

Copy firefly/asset-pack to the same origin as your game. Use a bundler with the runtime package or copy the compiled modules and import ./dist/media.js directly. Call this function from a user gesture.

```js
import {loadMedia} from 'lumenplay/media'

async function start(canvas, caption) {
  const audio = new AudioContext({sampleRate: 48000})
  try {
    await audio.resume()
    const base = new URL('./asset-pack/', document.baseURI)
    const response = await fetch(new URL('current.json', base), {
      credentials: 'omit', redirect: 'error'
    })
    if (!response.ok) throw Error('Missing manifest')
    const media = await loadMedia(await response.json(), base, audio)
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = false
    const line = media.line('welcome', navigator.language) ?? media.line('welcome', 'en')
    caption.textContent = line.text
    media.play('garden')
    if (line.audio) media.play(line.audio)
    let frame
    function draw(ms) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      media.draw(ctx, 'wisp', ms / 1000, canvas.width / 2, canvas.height / 2, 8)
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      media.destroy()
      return audio.close()
    }
  } catch (error) {
    await audio.close()
    throw error
  }
}
```

Keep the returned cleanup function and call it on unmount. The caller owns the audio context. Pass a GainNode as the second argument to play for custom volume control. The player caps simultaneous sources at 24. Use image(id) for a material map. The default 32 MiB decoded budget covers the entire selected pack. Audio budgets assume output up to 48 kHz. Larger projects can use [asset leases](assets.md) for smaller groups. The collect and prism templates do not automatically load custom media. The [adventure template](adventure.md) loads a cooked level.

## Rebuilds and trust

The file argument resolves from the caller. Output is a single directory under the project. Without --out the directory name includes the revision. Inspect result.output and result.assets in JSON. A dry run validates the recipe and reports the plan without rendering or writing. A normal run stages new output or verifies the existing catalog and file hashes against recipe.lock.json. Change the seed or content and select a fresh destination. Keep the previous pack for rollback.

The lock records a canonical recipe digest, provider version, zero service cost, Node and zlib versions and optional executable digest. Keep the recipe and pin the build environment separately. Shared libraries and host math can affect exact bytes across systems. Hashes detect damage when the lock and manifest are trusted. Use reviewed inputs and a trusted build directory. Browser decode checks run after decoder allocation and cannot contain hostile media.

## Multilingual synthesis

For a local eSpeak NG installation, try the [multilingual recipe](../recipes/voices.json). The CLI uses /usr/bin/espeak-ng by default. A trusted host can set LUMEN_ESPEAK to an absolute executable path. Use a fresh destination after updating system voice data or libraries. The generation lock fingerprints the executable and records the recipe and provider declaration. External data files and linked libraries are outside that fingerprint.

```sh
node cli/lumen.mjs generate --file recipes/voices.json --speech --out greetings --json
node cli/lumen.mjs assets pack --project greetings --json
```

Select the provider with the optional voice object. The recipe must declare a source, license and affirmative permission. Set those values for your own material after checking the relevant rights. The CLI validates and preserves the declaration. It cannot establish ownership or consent. This applies equally to the media object in a [dialogue recipe](audio.md).

With eSpeak NG selected, the supported base language codes are en, es, fr, de, it, pt, nl and pl. Other languages keep their captions. English and Spanish were exercised locally. Text travels through standard input. Executables and language arguments come from the host and a fixed mapping. The generator rejects inline phoneme markup. Each spoken cue carries its measured duration and peak. Only the synthesized PCM and metadata enter the output pack.
