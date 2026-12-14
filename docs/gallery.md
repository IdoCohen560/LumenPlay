# Embed games on a website

Use the gallery to assemble several trusted static exports into one folder. It supports genre filters, optional screenshot covers and one live game at a time. Only the selected game loads. Restart replaces the iframe. Library or Escape closes it and returns focus to its card. A game can consume Escape with preventDefault. Closing discards the current session unless the game implements saving.

## Build a collection from the terminal

Use a fresh directory with the [installed CLI](installed.md). From a built source checkout use `node cli/lumen.mjs` in place of `lumen` and skip the examples command.

```sh
lumen examples
lumen platform --file recipes/bellrise.json --out bells --json
lumen platform --file recipes/bellrise.json --skin recipes/bellrise-skin.json --score recipes/bellrise-score.json --out scored --json
lumen schema gallery --json
lumen gallery --file recipes/gallery.json --sites . --dry-run --json
lumen gallery --file recipes/gallery.json --sites . --out arcade --json
lumen gallery --file recipes/gallery.json --sites . --build arcade --json
python3 -m http.server 4191 --bind 127.0.0.1 --directory arcade
```

Visit [the local collection](http://127.0.0.1:4191/). Serve the whole arcade directory at a static path ending in a slash. Preserve nested paths and JavaScript MIME types. Games should resolve assets relative to their own index.html. The sample shows two looks for Bellrise. A collection can mix different genres and renderers.

## Inputs and checks

- Edit the [catalog](../recipes/gallery.json). Include one to 24 games, each with a unique lowercase id, title, genre and description. The CLI reads only the corresponding folders under --sites. Each must contain an index.html.
- Add --covers DIR for a PNG named after each id, such as bells.png. Use landscape images near 16∶10. The CLI checks the header and dimensions. Keep each within 4 MiB and 16,777,216 pixels. Without covers the cards use numbered artwork.
- Read result.inventory before sharing. It lists the destination path, byte length and SHA-256 of each file. The CLI copies all supported files inside selected export folders. Use dedicated public folders without secrets, private drafts or source projects. It rejects links, case collisions between file paths, hidden files other than the exact adventure marker and unsupported extensions. Inputs are bounded to 2,048 directory entries, 12 subdirectory levels, 32 MiB per game file and 128 MiB total game and cover bytes.
- Use a new output name for each revision. Repeat the same input arguments with --build to check every exported byte and reject unexpected files. The gallery command never runs imported scripts. Verify each game individually before including it. Only host code you trust on your website's origin. The iframe shares access to that origin.
- `platform --build` also opens the reviewed player in a temporary gallery and checks loading on demand, offscreen rendering and audio suspension, resume, restart and keyboard focus. Inspect result.embedding. The check uses Chromium's real animation clock in a mobile-sized viewport. Physical-device trials remain separate.

## Add a game to your own page

Import the runtime module in your site's JavaScript. Keep an empty container with a height set in your stylesheet. Use a descriptive frame title and visible Play and Close buttons. For example, set the container height to 75dvh and its iframe to 100% width and height with no border.

```js
import { gameSlot } from "lumenplay/embed";

const slot = gameSlot(document.querySelector("#player"));
document.querySelector("#play").onclick = () => {
  const frame = slot.open("games/bells", "Bellrise");
  frame.focus();
};
document.querySelector("#close").onclick = () => slot.close();
```

The folder can be relative to the current document or start with a single slash. Use letters, numbers, hyphens and underscores in path segments. The slot appends index.html and restricts navigation to HTTP or HTTPS on the same origin. Configure the host's frame policy to allow its own origin. Opening another game removes the previous frame. Closing preserves other children of the container. Call slot.destroy() on component teardown. Create a new slot on remount.
