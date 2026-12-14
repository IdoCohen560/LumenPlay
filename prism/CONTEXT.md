# Prism

This is the reviewed game source for the prism CLI template. The generator copies these files with dist/scene.js and the engine license. Board logic has no DOM dependencies. The CLI imports the reviewed board module and treats user-provided scenes as data.

## Check

Run npm run build then node --test tests/scene.mjs tests/cli.mjs from the repository root. See [the guide](../docs/scenes.md) for end-to-end use. Recreate fixtures after source edits.
