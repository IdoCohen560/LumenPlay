# Build and stream a level pack

The [level recipe](../recipes/level.json) joins a media recipe and zero to twelve model recipes. Author sources in JSON and run the CLI from a built checkout. The result is a static asset pack for a game. The host supplies game rules, rendering and decoding.

```sh
node cli/lumen.mjs schema cook --json
node cli/lumen.mjs cook --file recipes/level.json --dry-run --json
node cli/lumen.mjs cook --file recipes/level.json --out forest --json
```

The input file resolves from the calling directory. Its media and model paths resolve relative to the input file. Nested local paths are supported. Symlinks, parent segments, duplicate output IDs and unknown startup or background references fail. Keep the reserved level ID free. The output and local cache live under --project, which defaults to the current directory. Use a dedicated project directory and serve only the exported pack with your site.

Use the [media guide](generation.md) and [model guide](models.md) for authoring. The sample includes a sprite atlas, icon, captions, music, effects, material maps, a skinned character and a grove. Add --speech for local English synthesis. The dry run compiles and validates in a temporary directory, then removes it. It can read existing cache entries. It leaves the project and active revision unchanged.

## Edit and roll back

Change one palette value and repeat the cook command. The result lists compiled jobs, cache hits, written blobs and reused blobs. Input values, generator source, lockfile and local tool versions determine cache keys. The build still assembles the catalog and checks all candidate files, including reconstructing each GLB from its embedded recipe. A media change updates the media provenance digest even when most output hashes stay the same.

The previous revision remains playable while new blobs are staged. Save result.revision after each successful build. To restore an earlier generation, substitute its hash below.

```sh
node cli/lumen.mjs assets activate --out forest --revision HASH --json
```

Keep immutable files available to sessions using older manifests. Retain the source recipes separately. Cache entries under .lumen/cook are disposable and can accumulate across edits. Remove that cache when no builds are running to recover space or rebuild after corruption. Use a trusted workspace and trusted manifest. Hash checks detect damaged files and stale versions. They do not authenticate a directory controlled by another party.

## Load the startup group

Serve the pack under a secure same-origin URL. Pin result.revision from a trusted cook build for the session. The level asset depends on every startup ID. Acquiring it pins the whole group. Optional assets are requested separately. The following example returns verified bytes for host decoders.

```js
import {fetchRegistry, assetStore, fetchAsset} from 'lumenplay/assets'

export async function enterLevel(revision, signal) {
  const base = new URL('./forest/', document.baseURI)
  const policy = {timeoutMs: 10000, retries: 1}
  const registry = await fetchRegistry(revision, base, signal, policy)
  const store = assetStore(registry, 8 * 1024 * 1024,
    (asset, abort) => fetchAsset(asset, base, abort, policy),
    () => {}, {concurrency: 3})
  try {
    const first = await store.acquire(['level'], signal)
    const level = JSON.parse(new TextDecoder().decode(first.values.get('level')))
    const warm = store.prefetch(level.background, signal)
    warm.catch(error => {
      if (!signal.aborted) console.warn('Optional preload failed', error)
    })
    return {
      first, store, warm,
      mediaManifest: {
        schemaVersion: 1, assets: level.media.map(id => registry.get(id))
      },
      destroy() { first.release(); store.destroy() }
    }
  } catch (error) {
    store.destroy()
    throw error
  }
}
```

Use first.values.get('courier_far') immediately. Later call store.acquire(['courier_near'], signal) and release the returned lease when the high-detail mesh leaves the scene. A prefetch releases its lease automatically. The result is true for successful warming and false if foreground pressure preempted it. Caller cancellation and loader errors reject. Abort a level and call destroy on teardown. Treat released values as invalid.

By default four loaders run concurrently. The allowed range is 1 through 64. Foreground work moves ahead of queued speculative work and promotes shared dependencies. Running jobs normally finish. Under budget pressure foreground requests may cancel speculative leases. Loaders must honor cancellation and free temporary allocations. The reservation ceiling covers declared decoded sizes. It cannot measure transient decode memory, driver allocations or retained application references. The mediaManifest subset also works with loadMedia, which has its own cache and loads all media. Avoid decoding the same asset through both stores.

## Compressed material maps

Cook generates opaque BC1 albedo maps with a complete mip chain and retains the PNG variants. For media alone use generate --bc1. WebGL hosts can select exactly one asset before downloading.

```js
import {uploadBC1} from 'lumenplay/texture'

async function loadMoss(gl, store, signal) {
  const supported = gl.getExtension('WEBGL_compressed_texture_s3tc')
  const id = supported ? 'moss_albedo_bc1' : 'moss_albedo'
  const lease = await store.acquire([id], signal)
  try {
    const data = lease.values.get(id)
    if (supported) return uploadBC1(gl, data)
    return await createImageBitmap(new Blob([data], {type: 'image/png'}))
  } finally {
    lease.release()
  }
}
```

The compressed path returns a WebGL texture. Delete it with gl.deleteTexture when finished. The fallback returns an ImageBitmap for the host renderer. Close it after upload. Call uploadBC1 on a context without pending errors. It restores the previous texture binding and rejects malformed KTX data. The supported profile is square, power-of-two RGB BC1 in KTX 1 with no metadata. Normal maps, roughness maps and transparent sprites retain their original images. Embedded model textures remain PNG.
