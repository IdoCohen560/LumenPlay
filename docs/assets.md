# Local asset packs

See [level packs](levels.md) for foreground priority, optional prefetch, BC1 textures and incremental generation.

For procedural content and browser playback see [media generation](generation.md).

The asset commands operate independently of the game template. Use trusted, reviewed source files. See [Night Relay's catalog](../demo/assets.json) for examples.

```sh
node cli/lumen.mjs assets index --project demo --json
node cli/lumen.mjs assets pack --project demo --out asset-pack --json
```

The index command reads assets.json in the selected directory. Each entry contains an ID, relative file path, provenance, license label and dependencies by ID. Validate the license yourself. Labels record assertions by the author. The tool checks formats, presence and references. Neither an attribution label nor a hash establishes legal rights.

The current importer handles non-interlaced 8-bit RGB and RGBA PNG with limited metadata, PCM16 WAV containers, opaque BC1 KTX, bounded JSON and [locally compiled GLBs](models.md). The validator checks sizes, PNG chunk checksums, bounded decompression, scanline filters and audio alignment. These are preliminary checks. Use a trusted decoder and enforce real decoded limits when adding new media. The packer caps source data at 128 MiB and 256 items per index. It is intended for small local asset collections.

Pack creates immutable blobs and versioned manifests. The returned revision is the SHA-256 of the manifest. Keep old blobs while any client might reference them. Once all writes succeed, current.json selects the new version. Run `node cli/lumen.mjs assets activate --project demo --out asset-pack --revision HASH --json` to select an existing verified revision. Use a dedicated output directory. Back up source assets separately. These commands do not deploy files or automatically wire packs into the starter.

## Load a level in the browser

```js
import {fetchRegistry,assetStore,fetchAsset} from 'lumenplay/assets'
const base = new URL('./asset-pack/', document.baseURI)
const revision = 'REPLACE_WITH_RESULT_REVISION'
const policy = {timeoutMs: 10000, retries: 1}
const registry = await fetchRegistry(revision, base, undefined, policy)
const cache = assetStore(registry, 32 * 1024 * 1024,
  (asset,signal) => fetchAsset(asset,base,signal,policy), () => {})
const level = new AbortController()
const lease = await cache.acquire(['lines'],level.signal)
const lines = JSON.parse(new TextDecoder().decode(lease.values.get('lines')))
lease.release()
cache.destroy()
```

Serve the manifest and blobs on the same origin in a secure browser context. Pin trusted manifests outside the cache when authenticity matters. Hash checks compare downloaded bytes with the manifest, so an attacker replacing both inputs falls outside that guarantee.

Acquire the first-play assets before optional work. The store shares in-flight dependencies, reserves declared decoded bytes, and evicts unpinned items when needed. A release returns references to the cache. A cancellation drops the consumer and aborts unshared pending work. Loaders must honor their signal and dispose any resources they allocate before rejecting. Pass a cleanup function for GPU or audio resources. Do not use released values. The example returns raw bytes. The memory counter is an estimate, not a measurement of browser memory.

## Download policy

Pass the 64 lowercase hex characters in result.revision from a trusted pack or cook build to fetchRegistry. Include the trailing slash on the pack directory URL. The loader requests the immutable revision JSON and reads at most 256 KiB. It checks SHA-256 before decoding UTF-8, parsing JSON and validating the registry. No mutable pointer is needed. An active revision change takes effect when the host changes its pin. Plan to keep older resources available until existing clients finish.

Both fetchRegistry and fetchAsset accept a caller AbortSignal followed by an optional DownloadPolicy. The default is one attempt with a 20 second deadline. The timeout applies even with a caller signal. Set timeoutMs to an integer from 1 to 120000 and retries to 0, 1 or 2. Each retry starts from the first byte with a fresh deadline and requests a cache reload. Waits before retries are 250 and 500 ms. Cancellation interrupts pending requests and waits.

Network errors, timeouts and HTTP 408, 500, 502, 503 or 504 can retry. An HTTP error with Retry-After ends the operation so the host can decide when to resume. The loader refuses redirects, sends no credentials and rejects unsafe asset paths. It does not retry length or digest mismatches. Supply only a validated asset or a trusted path, exact byte count and SHA-256 descriptor. Asset paths follow the same relative filename rules as the registry. The deadline covers fetching and streaming. Budget additional time for hashing, decoding and rendering.
