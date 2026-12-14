# Engine source

TypeScript inputs compile to ES modules and declarations in `../dist`. Keep renderer-specific packages, game rules and content out of the runtime. Preserve the ability to import from Node without a DOM.

## Check

Run `npm test` and inspect `npm pack --dry-run` at the repository root.
