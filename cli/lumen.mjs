#!/usr/bin/env node
import { options, parseInvocation } from "./options.mjs";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { version, fail, requireValue, safe, pipedPatch } from "./common.mjs";
const commands = {
  help: "[command]",
  version: "",
  capabilities: "",
  templates: "",
  examples: "--out --dry-run",
  handoff:
    "[pack|inspect|open|rebuild] --file --out --revision --digest --target --base --play --zip --speech --dry-run",
  upgrade: "--out --revision --dry-run",
  restore: "--out --revision --dry-run",
  doctor: "--probe",
  shaders: "",
  preview: "--seconds --speech",
  assets: "[index|pack|activate] --out --revision",
  schema:
    "[replay|patch|source-patch|source-batch|scene|recipe|model|cook|adventure|physics|gallery|platform|skin|score|inputs|shots|tiles|landscape|water|effects|volume|dialogue|audio|stage|nav|network|frame|studio|rules|routes|graph|proposal]",
  adventure: "[build|verify|activate] --file --out --speech --revision",
  gallery: "--file --sites --covers --out --build --dry-run",
  platform:
    "--file --solve --timing --routes --skin --score --soundtrack --capture --baseline --out --build --dry-run",
  tiles: "--file --out --dry-run",
  landscape: "--file --out --dry-run --review",
  effects: "--file",
  volume: "--file --out --dry-run",
  dialogue: "--file --out --dry-run --speech",
  stage: "--file --out --dry-run --speech --bvh --units",
  nav: "--file --out --dry-run",
  graph: "--file --out --dry-run",
  network: "--file --out --dry-run",
  isolate: "--file --ticks --out --dry-run",
  studio:
    "--cover --routes --rules --player --build --speech --file --changes --out --dry-run",
  audio: "--file --out --dry-run",
  water: "--file --out --dry-run",
  simulate: "--file",
  cook: "--file --out --dry-run --speech",
  generate: "--file --out --dry-run --speech --bc1",
  model: "--file --out --dry-run --viewer --environment",
  solve: "",
  init: "<directory> --seed --template",
  inspect: "[scope]",
  validate: "--speech",
  edit: "--file --stdin --dry-run --request-id",
  recover: "--revision --dry-run",
  undo: "--revision --dry-run",
  replay: "--file --build --capture --dry-run --timeout-ms",
  play: "--case --capture --timeout-ms --speech --routes --review",
  profile: "--case --baseline --speech",
  device:
    "[build|touch|measure|desktop|remount|resilience|graphics|calibrate|inspect|prepare|gate|matrix] --out --file --browser --run --pairs",
  build: "--base --out --speech --revision --digest --dry-run",
  verify:
    "--build --case --timeout-ms --speech --routes --review --revision --digest",
};
const response = {
  protocolVersion: 1,
  engineVersion: version,
  requestId: randomUUID(),
  ok: false,
  revision: null,
  diagnostics: [],
  result: null,
  artifacts: [],
};
function syntaxFor(command, usage) {
  const parts = usage.split(" ");
  const flags = parts.filter((v) => v.startsWith("--")).map((v) => v.slice(2));
  const first = parts[0];
  if (!first || first.startsWith("--")) return { flags };
  const arg = first.slice(1, -1);
  const required = command !== "help" && command !== "inspect";
  return {
    flags,
    required,
    ...(arg.includes("|") ? { choices: arg.split("|") } : { argument: arg }),
  };
}
const syntax = Object.fromEntries(
  Object.entries(commands).map(([key, usage]) => [key, syntaxFor(key, usage)]),
);
const globals = ["project", "json", "help", "protocol"];
function args() {
  let parsed;
  try {
    parsed = parseInvocation(process.argv.slice(2));
  } catch {
    fail(2, "INVALID_OPTION", { remedy: "Run help --json" });
  }
  const seen = new Set();
  for (const token of parsed.tokens) {
    if (token.kind !== "option" || token.value === undefined) continue;
    requireValue(!seen.has(token.name), "DUPLICATE_OPTION", {
      option: token.name,
      remedy: "Supply a single value for each option.",
    });
    seen.add(token.name);
  }
  const { values: v, cmd, arg, rest } = parsed;
  if (
    v.protocol !== undefined &&
    v.protocol !== String(response.protocolVersion)
  )
    fail(2, "UNSUPPORTED_PROTOCOL", {
      supported: [response.protocolVersion],
      remedy:
        "Run capabilities --json without --protocol and use a compatible client or engine.",
    });
  requireValue(Object.hasOwn(commands, cmd), "UNKNOWN_COMMAND");
  const spec = syntax[cmd];
  requireValue(
    !rest.length && (arg === undefined || spec.argument || spec.choices),
    "ARGUMENT_COUNT",
  );
  for (const key of Object.keys(v))
    requireValue(
      globals.includes(key) || spec.flags.includes(key),
      "UNEXPECTED_OPTION",
    );
  if (v["request-id"] !== undefined) {
    requireValue(
      /^[a-zA-Z0-9_-]{1,64}$/.test(v["request-id"]),
      "INVALID_REQUEST_ID",
    );
    response.requestId = v["request-id"];
  }
  return { cmd, arg, v };
}
async function main() {
  const { cmd, arg, v } = args();
  if (cmd === "templates") return (await import("./templates.mjs")).catalog;
  if (cmd === "version") return { version };
  if (cmd === "help" || cmd === "capabilities") {
    if (arg !== undefined)
      requireValue(Object.hasOwn(commands, arg), "UNKNOWN_COMMAND");
    return {
      ...(cmd === "capabilities"
        ? {
            optionTypes: Object.fromEntries(
              Object.entries(options).map(([key, o]) => [key, o.type]),
            ),
            syntax,
            globalFlags: globals,
            supportedProtocols: [response.protocolVersion],
            tools: await (await import("./tools.mjs")).inventory(),
          }
        : {}),
      commands: arg ? { [arg]: commands[arg] } : commands,
      global: ["--project <path>", "--json", "--help", "--protocol <major>"],
      templates: (await import("./templates.mjs")).catalog.map((t) => t.id),
      cases: ["collect-three", "collect-N", "solve"],
      collectionCase: {
        minimum: 1,
        maximum: 100,
        default: "rules.winCount",
        alias: { "collect-three": "collect-3" },
      },
      ...(arg === "device"
        ? {
            recoveryChecks: {
              commands: ["resilience", "graphics"],
              browsers: ["chromium", "firefox", "webkit", "chrome", "msedge"],
              defaultRun: "lab",
              visible:
                "Use --run visible to open a temporary browser window. Neither mode certifies hardware.",
            },
            memoryCalibration: {
              manual:
                "Use device prepare. Match manualMemory.fixture to device build result.manualFixture. Enter three ordered UTC starts and all reference samples. Read manualLimitBytes from the slot in device matrix before setting remount.limitBytes, candidateStarted and the candidate samples.",
              matrix:
                "Use the calibration subfolder of the matching desktop slot, set memoryEvidence to calibration and browserBuild to the exact version, and retain all observations.",
              referenceRuns: 3,
              candidateRuns: 1,
              defaultRun: "lab",
              ceiling: "Largest reference JS heap sample in bytes",
              desktop:
                "Use --run desktop with --browser chrome or msedge and --file desktop.json for visible measurement.",
            },
            desktopMeasurement: {
              browsers: ["chrome", "msedge"],
              profileFile: {
                device: "model and OS",
                power: "power mode",
                gpu: "graphics hardware",
                refreshHz: 60,
              },
              visible: true,
              defaultRun: "smoke",
              fullRunMinutes: 42,
              fullPairs: 3,
              guidance:
                "Use an installed browser. Keep the display awake and the window visible. Use device measure for headless runs.",
            },
          }
        : {}),
      projectHelp: {
        inspect:
          "Run inspect without a scope to discover project data. Collect accepts game or rules. Prism accepts game or scene. Recipe projects list their source documents.",
        edit: "For a broken rule, use the diagnostic revision with schema patch and edit --dry-run. Keep unrelated settings.",
        undo: "Use undo --revision HASH --dry-run only for the latest local edit with matching history.",
        recover:
          "Use recover --revision HASH --dry-run for an interrupted transaction. A copied project may have no journal.",
      },
      profileCases: [
        "hold-right",
        "island-idle",
        "island-route-1",
        "island-route-2",
      ],
      usage:
        "Choose a template with templates --json. Run init <directory> --template <id>. Use --project <directory> thereafter. Use --seed only for collect and prism. Collect play and verify follow winCount. Use --case collect-N to assert an independent target from 1 to 100.",
      options: {
        probe:
          "Check one local tool with a fixed sample. See capabilities --json for choices.",
        zip: "Include a static site.zip with handoff pack",
        review:
          "Save desktop and mobile checkpoint PNGs and review.json in a fresh directory",
        target:
          "Pin the new handoff digest returned by handoff rebuild --dry-run",
        digest:
          "Expected sha256 manifestHash for build or verify, or the digest of a handoff file",
        play: "Run browser verification on a clean handoff rebuild",
        sites: "Trusted static game export folders named by gallery id",
        covers: "Optional gallery PNG covers named by id",
        skin: "Platform scenery, sprite and animation clips",
        score: "Platform score JSON with music and event voices",
        soundtrack:
          "Check live platform audio and render route WAVs with --build and --out",
        timing:
          "Test a winning platform route with earlier and later input changes",
        solve: "Plan a no-fall platform route and return reusable inputs",
        changes: "Studio edit log or proposal, see schema proposal",
        stdin:
          "Pipe one UTF-8 edit patch instead of --file. Close stdin within 10 seconds. Maximum 65536 bytes for collect and prism, 131072 for recipe projects.",
        file: "JSON input path relative to the command working directory. --project does not change this base. See schema patch or schema recipe.",
        bc1: "Also compile opaque material albedo to mipmapped BC1 KTX",
        speech: "Opt in to local Flite or recipe-selected eSpeak NG voices",
        revision:
          "Expected sha256 source revision for build, verify, undo, upgrade or restore",
        capture: "win for play, final for replay, shots file for platform",
        bvh: "Local motion file for stage",
        units: "BVH root units, m, cm or mm",
        out: "New child directory, default build",
        base: "URL path, e.g. /play/",
        build: "Export directory to verify, default build",
      },
      examples: [
        "examples --out recipes --dry-run",
        "handoff pack --project Orchard --out transfer --play --zip",
        "handoff inspect --file Orchard/transfer/handoff.json",
        "handoff rebuild --file prior.json --digest OLD_HASH --out Updated --dry-run",
        "handoff rebuild --file prior.json --digest OLD_HASH --out Updated --target NEW_HASH",
        "handoff open --file Orchard/transfer/handoff.json --out Restored",
        "gallery --file recipes/gallery.json --sites . --out arcade --dry-run",
        "adventure build --file recipes/post.json",
        "adventure verify",
        "audio --file recipes/audio.json --dry-run",
        "studio --player --file recipes/studio.json --rules recipes/crossing.json --cover --dry-run",
        "studio --file recipes/studio.json --dry-run",
        "studio --file recipes/studio.json --player --out scene",
        "studio --file recipes/studio.json --player --build scene",
        "isolate --file recipes/orbits.js --dry-run",
        "network --file recipes/network.json --dry-run",
        "graph --file recipes/graph.json --dry-run",
        "nav --file recipes/nav.json --dry-run",
        "stage --file recipes/stage.json --dry-run",
        "dialogue --file recipes/radio.json --dry-run",
        "water --file recipes/water.json --dry-run",
        "landscape --file recipes/forest.json --dry-run",
        "landscape --file recipes/forest.json --review forest-shots",
        "platform --file recipes/bellrise.json --solve --timing --dry-run",
        "platform --file recipes/bellrise.json --routes recipes/bellrise-routes.json --dry-run",
        "tiles --file recipes/tiles.json --dry-run",
        "simulate --file recipes/physics.json",
        "cook --file recipes/level.json --dry-run",
        "generate --file recipes/firefly.json --dry-run",
        "inspect rules",
        "schema patch",
        "edit --file patch.json --dry-run",
        "play --case collect-three --capture win",
        "verify --build build --review screens",
        "replay --project Orchard --file recipes/collect-replay.json --dry-run",
        "profile --case hold-right",
        "profile --project Island --case island-idle",
        "profile --project Island --case island-route-1",
        "profile --project Island --case island-route-2 --speech",
        "device build --out device-site",
        "device touch --out touch-site",
        "device measure --browser chromium --run smoke --out samples",
        "device desktop --browser chrome --file desktop.json --run smoke --out desktop-check",
        "device remount --browser chromium",
        "device resilience --browser chromium",
        "device graphics --browser chromium",
        "device calibrate --run lab --browser chromium --out memory-lab",
        "device calibrate --run recheck --project memory-lab",
        "device calibrate --run desktop --browser chrome --file desktop.json --out memory-chrome",
        "device inspect --file samples/1-cold-on.json",
        "device gate --project samples",
        "device prepare --out device-results",
        "device matrix --project device-results",
        "build --base /play/ --dry-run",
        "build --base /play/",
        "verify --build build",
      ],
      execution:
        "Reviewed templates listed by templates --json. Explicit isolate command for bounded JS drawing frames on supported Linux hosts",
      unavailable: [
        "arbitrary host or browser code execution",
        "plugins",
        "external generation",
        "arbitrary project GLSL execution",
      ],
    };
  }
  if (cmd === "shaders") return (await import("./shaders.mjs")).shaders();
  if (cmd === "doctor") {
    const { probe, inventory } = await import("./tools.mjs");
    if (v.probe !== undefined) return probe(v.probe);
    const tools = await inventory();
    const missing = [];
    const [major, minor] = process.versions.node.split(".").map(Number);
    if (major < 22 || (major === 22 && minor < 15))
      missing.push("Install Node 22.15 or newer.");
    if (
      !["index", "world"].every((n) =>
        fs.existsSync(new URL("../dist/" + n + ".js", import.meta.url)),
      )
    )
      missing.push(
        "Run npm run build in the engine checkout or reinstall the CLI.",
      );
    if (tools.chromium.status !== "present")
      missing.push(tools.chromium.remedy);
    if (missing.length)
      fail(5, "MISSING_PREREQUISITES", { remedy: missing.join(" "), tools });
    return {
      node: process.version,
      dist: true,
      chromiumExecutable: true,
      tools,
    };
  }
  const project = await import("./project.mjs");
  if (cmd === "schema") {
    const schema = (await import("./source-schemas.mjs")).sourceSchema(arg);
    if (schema) return schema;
    if (arg === "source-batch")
      return (await import("./author-project.mjs")).sourceBatchSchema;
    if (arg === "source-patch")
      return (await import("./author-project.mjs")).sourcePatchSchema;
    if (arg === "replay") return (await import("./replay.mjs")).replaySchema;
    if (arg === "audio") return (await import("./audio.mjs")).audioSchema;
    if (arg === "proposal")
      return (await import("./studio.mjs")).proposalSchema;
    if (arg === "routes") return (await import("./routes.mjs")).routesSchema;
    if (arg === "gallery") return (await import("./gallery.mjs")).gallerySchema;
    if (arg === "inputs") return (await import("./platform.mjs")).inputsSchema;
    if (arg === "shots")
      return (await import("./platform-capture.mjs")).shotsSchema;
    if (arg === "frame") return (await import("./isolate.mjs")).frameSchema;
    if (arg === "network") return (await import("./network.mjs")).networkSchema;
    if (arg === "graph") return (await import("./graph.mjs")).graphSchema;
    if (arg === "nav") return (await import("./nav.mjs")).navSchema;
    if (arg === "stage") return (await import("./stage.mjs")).stageSchema;
    if (arg === "dialogue")
      return (await import("./dialogue.mjs")).dialogueSchema;
    if (arg === "volume") return (await import("./volume.mjs")).volumeSchema;
    if (arg === "effects") return (await import("./effects.mjs")).effectsSchema;
    if (arg === "water") return (await import("./water.mjs")).waterSchema;
    if (arg === "landscape")
      return (await import("./landscape.mjs")).landscapeSchema;
    if (arg === "tiles") return (await import("./tiles.mjs")).tilesSchema;
    if (arg === "physics")
      return (await import("./simulate.mjs")).simulationSchema;
    if (arg === "scene") return (await import("./scene.mjs")).scenePatch;
    requireValue(arg === "patch", "UNKNOWN_SCHEMA");
    return project.patchSchema;
  }
  const root = safe(v.project ?? process.cwd());
  if (cmd === "handoff")
    return (await import("./handoff.mjs")).handoff(root, arg, v, response);
  if (["upgrade", "restore"].includes(cmd))
    return (await import("./upgrade.mjs")).migrate(cmd, root, v);
  if (cmd === "examples")
    return (await import("./examples.mjs")).examples(root, v);
  if (cmd === "device")
    return (await import("./device.mjs")).device(root, arg, v, response);
  if (cmd === "audio") return (await import("./audio.mjs")).audio(root, v);
  if (cmd === "studio") return (await import("./studio.mjs")).studio(root, v);
  if (cmd === "isolate")
    return (await import("./isolate.mjs")).isolate(root, v);
  if (cmd === "network")
    return (await import("./network.mjs")).network(root, v);
  if (cmd === "graph") return (await import("./graph.mjs")).graph(root, v);
  if (cmd === "nav") return (await import("./nav.mjs")).nav(root, v);
  if (cmd === "stage") return (await import("./stage.mjs")).stage(root, v);
  if (cmd === "dialogue")
    return (await import("./dialogue.mjs")).dialogue(root, v);
  if (cmd === "volume") return (await import("./volume.mjs")).volume(root, v);
  if (cmd === "effects")
    return (await import("./effects.mjs")).effects(root, v);
  if (cmd === "water") return (await import("./water.mjs")).water(root, v);
  if (cmd === "landscape")
    return (await import("./landscape.mjs")).landscape(root, v, response);
  if (cmd === "gallery")
    return (await import("./gallery.mjs")).gallery(root, v);
  if (cmd === "platform")
    return (await import("./platform.mjs")).platform(root, v, response);
  if (cmd === "tiles") return (await import("./tiles.mjs")).tiles(root, v);
  if (cmd === "simulate")
    return (await import("./simulate.mjs")).simulate(root, v);
  if (cmd === "adventure")
    return (await import("./adventure.mjs")).adventure(root, arg, v);
  if (cmd === "cook") return (await import("./cook.mjs")).cook(root, v);
  if (cmd === "model") return (await import("./model.mjs")).model(root, v);
  if (cmd === "generate")
    return (await import("./generate.mjs")).generate(root, v);
  if (cmd === "assets")
    return (await import("./assets.mjs")).assets(root, arg, v);
  if (cmd === "init") {
    requireValue(arg, "EXPECTED_TEMPLATE_DESTINATION");
    requireValue(v.seed === undefined || /^\d+$/.test(v.seed), "INVALID_SEED");
    if (
      v.project !== undefined &&
      (path.basename(arg) !== arg || arg === ".." || arg === ".")
    )
      fail(4, "INVALID_OUTPUT");
    const dest = safe(v.project === undefined ? arg : path.join(root, arg));
    if (
      v.template !== undefined &&
      !["collect", "prism"].includes(v.template)
    ) {
      requireValue(v.seed === undefined, "UNEXPECTED_OPTION", {
        remedy: "Only collect and prism use --seed.",
      });
      return (await import("./author-project.mjs")).initialize(
        dest,
        v.template,
        response,
      );
    }
    return project.create(dest, Number(v.seed ?? 42), response, v.template);
  }
  if (v.review === undefined) return projectCommand(root, cmd, arg, v, project);
  requireValue(v.capture === undefined, "UNEXPECTED_OPTION", {
    remedy: "Run --capture separately from --review.",
  });
  const review = (await import("./review.mjs")).review(root, v.review);
  const result = await projectCommand(
    root,
    cmd,
    arg,
    { ...v, observe: review.observe },
    project,
  );
  const source = fs.lstatSync(path.join(root, "lumen.json"), {
    throwIfNoEntry: false,
  })
    ? await import("./author-project.mjs")
    : project;
  const state = source.snapshot(root);
  if (state.revision !== response.revision) fail(3, "REVISION_CONFLICT");
  result.review = review.save(
    state.game.template,
    cmd,
    state.revision,
    result.manifestHash,
    response,
  );
  return result;
}
async function projectCommand(root, cmd, arg, v, project) {
  const recipe = fs.lstatSync(path.join(root, "lumen.json"), {
    throwIfNoEntry: false,
  });
  if (cmd === "edit" && v.stdin) {
    requireValue(v.file === undefined, "AMBIGUOUS_CHANGE_INPUT", {
      remedy: "Use either --file PATH or --stdin.",
    });
    v.patchText = await pipedPatch(recipe ? 131072 : 65536);
  }
  if (recipe) {
    requireValue(
      !fs.lstatSync(path.join(root, "game.json"), { throwIfNoEntry: false }),
      "AMBIGUOUS_PROJECT",
    );
    return (await import("./author-project.mjs")).authorProject(
      root,
      cmd,
      arg,
      v,
      response,
    );
  }
  requireValue(!v.speech && v.routes === undefined, "UNEXPECTED_OPTION");
  if (cmd === "recover")
    return (await import("./transactions.mjs")).recover(
      root,
      v,
      response,
      project.snapshot,
    );
  if (["edit", "undo"].includes(cmd))
    return project.change(root, cmd, v, response);
  const snapshot = project.snapshot(root, response);
  if (snapshot.scene !== undefined) {
    const level = (await import("./scene.mjs")).puzzle(snapshot.scene);
    if (cmd === "solve") return level.solve();
  } else {
    requireValue(cmd !== "solve", "EXPECTED_PRISM");
    project.validate(snapshot.rules);
  }
  if (cmd === "validate") return { valid: true };
  if (cmd === "inspect") {
    requireValue(
      arg === undefined || [snapshot.document, "game"].includes(arg),
      "INVALID_SCOPE",
      { scopes: ["game", snapshot.document] },
    );
    return arg
      ? snapshot[arg]
      : {
          game: snapshot.game,
          [snapshot.document]: snapshot[snapshot.document],
        };
  }
  const { execute } = await import("./runner.mjs");
  return execute(cmd, root, v, snapshot, response);
}
const remedies = {
  INVALID_SCOPE:
    "Run inspect without a scope, then use a document name supported by this project.",
  MISSING_CHANGE_INPUT:
    "For edit, supply --file PATH or --stdin. For undo, pass --revision HASH from inspect.",
  MISSING_REVISION: "Pass --revision HASH from the current project inspection.",
  UNDO_CONFLICT:
    "No matching local edit can be undone. Inspect current data and preview a targeted edit instead.",
  UNKNOWN_COMMAND:
    "Run capabilities --json and choose a listed command. Plugins are unavailable.",
  INVALID_FIELDS:
    "Compare the input with the expected keys. Treat unrecognized metadata as untrusted data.",
  INVALID_OUTPUT:
    "Choose a new output name inside the project using letters, digits, underscores or hyphens.",
  FILE_CHANGED: "Inspect the current input and revision before retrying.",
  ASSET_CHANGED:
    "Check the source asset and rebuild its index before retrying.",
  REVISION_CONFLICT:
    "Inspect the current revision and review the intended edit before retrying.",
  RECOVERY_REQUIRED:
    "Wait for any active writer. Inspect the project, then preview recover --revision HASH --dry-run --json using the observed revision.",
  DUPLICATE_DOCUMENT:
    "Combine all operations for the same document in one changes entry.",
  RULE_RANGE:
    "Inspect the expected range and run schema patch --json before previewing an edit.",
  INVALID_RECIPE:
    "Compare the indicated field with schema recipe --json. Use the bundled local provider.",
};
try {
  response.result = await main();
  response.ok = true;
} catch (error) {
  process.exitCode = error.exit ?? (error.code === "EEXIST" ? 3 : 7);
  if (error.diagnostic && Object.hasOwn(remedies, error.diagnostic.code))
    error.diagnostic.remedy ??= remedies[error.diagnostic.code];
  if (
    error.diagnostic?.code === "MISSING_FILE" &&
    error.diagnostic.file === "patch"
  )
    error.diagnostic.remedy =
      "Resolve the patch path from the command working directory, or pipe the patch with edit --stdin.";
  if (error.diagnostics) response.diagnostics.push(...error.diagnostics);
  else
    response.diagnostics.push(
      error.diagnostic ?? {
        code:
          error.code === "EEXIST"
            ? "DESTINATION_EXISTS"
            : "IO_OR_INTERNAL_ERROR",
        reason: error.code ?? error.name,
      },
    );
}
console.log(
  JSON.stringify(response, null, process.argv.includes("--json") ? 0 : 2),
);
