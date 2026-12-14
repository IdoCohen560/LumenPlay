import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
const cli = path.resolve("cli/lumen.mjs");
function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp projects "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const run = (args, exit = 0, env = process.env) => {
    const r = spawnSync(process.execPath, [cli, ...args, "--json"], {
      cwd: root,
      env,
      encoding: "utf8",
      timeout: 90000,
    });
    assert.equal(r.status, exit, r.stdout + r.stderr);
    const data = JSON.parse(r.stdout);
    assert.equal(data.ok, exit === 0);
    return data;
  };
  return { run, root };
}
import { unzipSync } from "fflate";
import { hash } from "../cli/common.mjs";
test("Every starter transfers editable documents and a reproducible static site", (t) => {
  const { run, root } = workspace(t);
  for (const { id } of run(["templates"]).result) {
    const { revision } = run(["init", id, "--template", id]);
    const local = path.join(root, id);
    fs.mkdirSync(path.join(local, ".lumen"), { recursive: true });
    for (const name of [".lumen/history", "AGENTS.md", ".env"])
      fs.writeFileSync(path.join(local, name), "private sentinel");
    const pack = [
      "handoff",
      "pack",
      "--project",
      id,
      "--base",
      "/test/",
      "--revision",
      revision,
      "--zip",
    ];
    const dir = path.join(local, "transfer");
    const dry = run([...pack, "--dry-run"]);
    assert.equal(fs.existsSync(dir), false);
    assert.deepEqual(dry.artifacts, []);
    const { result, artifacts } = run(pack);
    assert.equal(result.digest, dry.result.digest);
    assert.deepEqual(result.site, dry.result.site);
    assert.deepEqual(
      artifacts.map((a) => a.hash),
      [result.digest, result.site.hash],
    );
    const file = path.join(dir, "handoff.json");
    const body = fs.readFileSync(file);
    assert.equal(hash(body), result.digest);
    assert.ok(!body.includes("private sentinel"));
    const zip = fs.readFileSync(path.join(dir, "site.zip"));
    assert.equal(hash(zip), result.site.hash);
    const site = unzipSync(zip);
    assert.equal(hash(site["lumen-build.json"]), result.build.manifestHash);
    const { hashes, base } = JSON.parse(Buffer.from(site["lumen-build.json"]));
    assert.equal(base, "/test/");
    assert.deepEqual(
      Object.keys(site).sort(),
      [...Object.keys(hashes), "lumen-build.json"].sort(),
    );
    for (const [name, digest] of Object.entries(hashes))
      assert.equal(hash(site[name]), digest);
    const out = "new-" + id;
    const received = path.join(root, out);
    const incoming = ["--file", file, "--digest", result.digest];
    const inspect = run([
      "handoff",
      "inspect",
      ...incoming,
      ...(id === "collect" ? ["--play"] : []),
    ]);
    assert.equal(inspect.result.played, id === "collect");
    assert.equal(inspect.result.output, null);
    assert.equal(fs.existsSync(path.join(root, "transfer")), false);
    const open = ["handoff", "open", ...incoming, "--out", out];
    assert.equal(run([...open, "--dry-run"]).revision, revision);
    assert.equal(fs.existsSync(received), false);
    assert.equal(run(open).revision, revision);
    assert.equal(run(open, 3).diagnostics[0].code, "DESTINATION_EXISTS");
    assert.equal(fs.existsSync(path.join(received, ".lumen")), false);
    assert.equal(fs.existsSync(path.join(received, ".env")), false);
    assert.ok(
      !fs
        .readFileSync(path.join(received, "AGENTS.md"))
        .includes("private sentinel"),
    );
    for (const { name } of result.documents)
      assert.deepEqual(
        fs.readFileSync(path.join(received, name)),
        fs.readFileSync(path.join(local, name)),
      );
    const rebuilt = run(["build", "--project", out, "--base", "/test/"]);
    assert.equal(rebuilt.result.manifestHash, result.build.manifestHash);
    for (const [name, bytes] of Object.entries(site))
      assert.deepEqual(
        fs.readFileSync(path.join(received, "build", name)),
        Buffer.from(bytes),
      );
  }
});
test("Reject untrusted handoffs before publishing any project", (t) => {
  const { root, run } = workspace(t);
  run(["init", "Fruit"]);
  const pack = ["handoff", "pack", "--project", "Fruit"];
  const other = "sha256:" + "0".repeat(64);
  assert.equal(
    run([...pack, "--revision", other], 3).diagnostics[0].code,
    "REVISION_CONFLICT",
  );
  run(pack);
  const file = path.join(root, "Fruit/transfer/handoff.json");
  const original = JSON.parse(fs.readFileSync(file));
  const open = [
    "handoff",
    "open",
    "--file",
    "incoming",
    "--out",
    "Destination",
  ];
  const input = path.join(root, "incoming");
  function reject(exit, code, ...options) {
    assert.equal(run([...open, ...options], exit).diagnostics[0].code, code);
    assert.equal(fs.existsSync(path.join(root, "Destination")), false);
  }
  fs.symlinkSync(file, input);
  reject(4, "LINK_DENIED");
  fs.unlinkSync(input);
  fs.writeFileSync(input, Buffer.alloc(1024 * 1024 + 1));
  reject(4, "UNSAFE_FILE");
  fs.copyFileSync(file, input);
  reject(6, "HANDOFF_DIGEST_MISMATCH", "--digest", other);
  reject(2, "INVALID_HANDOFF_OPTIONS", "--zip");
  const docs = original.documents;
  for (const [changes, exit, code] of [
    [{ documents: { ...docs, "../outside": "{}" } }, 2, "INVALID_FIELDS"],
    [
      { documents: { ...docs, "rules.json": " ".repeat(65537) } },
      2,
      "INVALID_HANDOFF_DOCUMENT",
    ],
    [
      { documents: { ...docs, "rules.json": docs["rules.json"] + " " } },
      6,
      "HANDOFF_REVISION_MISMATCH",
    ],
    [{ manifestHash: other }, 6, "HANDOFF_BUILD_MISMATCH"],
    [{ base: "/../" }, 2, "INVALID_HANDOFF"],
    [{ speech: true }, 2, "UNEXPECTED_OPTION"],
    [{ engineVersion: "0" }, 2, "INCOMPATIBLE_HANDOFF"],
  ]) {
    fs.writeFileSync(input, JSON.stringify({ ...original, ...changes }));
    reject(exit, code);
  }
  assert.equal(fs.existsSync(path.join(root, "outside")), false);
  fs.appendFileSync(
    path.join(root, "Fruit/game.js"),
    "\n// local modification",
  );
  assert.equal(
    run([...pack, "--out", "changed"], 4).diagnostics[0].code,
    "UNREVIEWED_SOURCE",
  );
  run(["init", "Story", "--template", "turns"]);
  run(["handoff", "pack", "--project", "Story"]);
  const story = JSON.parse(
    fs.readFileSync(path.join(root, "Story/transfer/handoff.json")),
  );
  fs.writeFileSync(input, JSON.stringify({ ...story, speech: true }));
  reject(2, "HANDOFF_SPEECH_OPTION");
});

test("An explicit pinned rebuild preserves old handoff bytes and verifies the new game", (t) => {
  const { root, run } = workspace(t);
  const { revision } = run(["init", "Hills", "--template", "platform"]);
  const packed = run([
    "handoff",
    "pack",
    "--project",
    "Hills",
    "--base",
    "/games/",
    "--zip",
  ]).result;
  const raw = fs.readFileSync(path.join(root, "Hills/transfer/handoff.json"));
  const data = JSON.parse(raw);
  const other = "sha256:" + "a".repeat(64);
  data.manifestHash = other;
  const prior = Buffer.from(JSON.stringify(data));
  const input = path.join(root, "old.json"),
    dest = path.join(root, "Updated");
  fs.writeFileSync(input, prior);
  const args = ["--file", "old.json", "--out", "Updated"];
  assert.equal(
    run(["handoff", "open", ...args], 6).diagnostics[0].code,
    "HANDOFF_BUILD_MISMATCH",
  );
  const rebuild = ["handoff", "rebuild", ...args, "--zip"];
  assert.equal(
    run([...rebuild, "--dry-run"], 2).diagnostics[0].code,
    "MISSING_HANDOFF_DIGEST",
  );
  const pinned = [...rebuild, "--digest", hash(prior)];
  const preview = run([...pinned, "--dry-run"]);
  assert.equal(preview.revision, revision);
  assert.deepEqual(preview.result.previous, {
    digest: hash(prior),
    manifestHash: other,
  });
  assert.equal(preview.result.digest, packed.digest);
  assert.equal(preview.result.played, false);
  assert.equal(run(pinned, 2).diagnostics[0].code, "MISSING_HANDOFF_TARGET");
  assert.equal(
    run([...pinned, "--target", other], 6).diagnostics[0].code,
    "HANDOFF_TARGET_MISMATCH",
  );
  const apply = [...pinned, "--target", packed.digest];
  fs.appendFileSync(input, " ");
  assert.equal(run(apply, 6).diagnostics[0].code, "HANDOFF_DIGEST_MISMATCH");
  fs.writeFileSync(input, prior);
  assert.equal(fs.existsSync(dest), false);
  const missing = run(apply, 5, {
    ...process.env,
    PLAYWRIGHT_BROWSERS_PATH: path.join(root, "empty-cache"),
  });
  assert.equal(missing.diagnostics[0].code, "BROWSER_UNAVAILABLE");
  assert.equal(fs.existsSync(dest), false);
  const done = run(apply);
  assert.equal(done.result.played, true);
  assert.deepEqual(done.result.site, packed.site);
  assert.deepEqual(
    fs.readFileSync(path.join(dest, "backup/handoff.json")),
    prior,
  );
  assert.deepEqual(fs.readFileSync(input), prior);
  assert.deepEqual(fs.readFileSync(path.join(dest, "handoff.json")), raw);
  for (const [name, text] of Object.entries(data.documents))
    assert.equal(
      fs.readFileSync(path.join(dest, "project", name), "utf8"),
      text,
    );
  assert.equal(
    run(["inspect", "--project", "Updated/project"]).revision,
    revision,
  );
  const report = JSON.parse(fs.readFileSync(path.join(dest, "migration.json")));
  assert.equal(report.previous.digest, hash(prior));
  assert.equal(report.digest, packed.digest);
  assert.equal(report.played, true);
  assert.equal(
    run([
      "handoff",
      "inspect",
      "--file",
      "Updated/handoff.json",
      "--digest",
      packed.digest,
    ]).revision,
    revision,
  );
  assert.equal(run(apply, 3).diagnostics[0].code, "DESTINATION_EXISTS");
  data.documents["platform.json"] += " ";
  fs.writeFileSync(input, JSON.stringify(data));
  assert.equal(
    run([...rebuild, "--dry-run", "--digest", hash(fs.readFileSync(input))], 6)
      .diagnostics[0].code,
    "HANDOFF_REVISION_MISMATCH",
  );
});
