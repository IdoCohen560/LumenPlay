import fs from "node:fs";
import path from "node:path";
import {
  atomic,
  writeNew,
  encode,
  exact,
  fail,
  parse,
  read,
  requireValue,
  safe,
} from "./common.mjs";

export const journalLimit = 1024 * 1024;
function busy() {
  fail(3, "WRITER_BUSY", {
    remedy:
      "Wait for the writer to finish. For an interrupted edit inspect the revision, then preview recover --revision HASH --dry-run.",
  });
}

export function writeLocked(dir, fn) {
  if (fs.existsSync(safe(path.join(dir, "recover.lock")))) busy();
  const lock = path.join(dir, "writer.lock");
  try {
    writeNew(lock, String(process.pid));
  } catch (error) {
    if (error.code === "EEXIST") busy();
    throw error;
  }
  try {
    if (fs.existsSync(safe(path.join(dir, "pending.json"))))
      fail(3, "RECOVERY_REQUIRED");
    return fn();
  } finally {
    fs.unlinkSync(lock);
  }
}

// Publish the inverse only after applying the edit. A crash leaves the last
// successful undo intact until the new project revision becomes observable.
export function commit(dir, record, apply) {
  const pending = path.join(dir, "pending.json");
  atomic(pending, encode(record));
  apply();
  fs.renameSync(pending, path.join(dir, "last.json"));
}

export function recover(root, opts, response, snapshot, planRollback) {
  const current = snapshot(root, response);
  requireValue(opts.revision, "MISSING_REVISION");
  if (opts.revision !== current.revision) fail(3, "REVISION_CONFLICT");
  const dir = safe(path.join(root, ".lumen"));
  const lock = safe(path.join(dir, "writer.lock"));
  const pending = safe(path.join(dir, "pending.json"));
  const dryRun = !!opts["dry-run"];
  if (!fs.existsSync(lock) && !fs.existsSync(pending))
    return { dryRun, action: "clean" };
  // A separate exclusive claim serializes recovery attempts. Keep the old
  // writer lock until journal reconciliation has finished.
  let rollback;
  function check() {
    if (fs.existsSync(lock)) {
      const owner = read(lock, "writer.lock", 32);
      if (!/^[1-9][0-9]{0,9}$/.test(owner)) busy();
      try {
        process.kill(Number(owner), 0);
        busy();
      } catch (e) {
        if (e.code !== "ESRCH") busy();
      }
    }
    if (!fs.existsSync(pending)) return "unlock";
    const record = parse(
      read(pending, "pending.json", journalLimit),
      "pending.json",
    );
    exact(record, ["id", "digest", "before", "after", "base"], "pending.json");
    if (current.revision === record.base) return "discard-unapplied";
    if (current.revision === record.after) return "finish-applied";
    if (planRollback && Array.isArray(record.before)) {
      rollback = planRollback(root, current, record);
      if (rollback) return "rollback-partial";
    }
    fail(3, "RECOVERY_CONFLICT", {
      remedy: "Keep the changed project and journal for manual reconciliation.",
    });
  }
  const result = (action) => ({
    dryRun,
    action,
    ...(rollback ? { files: rollback.files, nextRevision: rollback.base } : {}),
  });
  if (dryRun) return result(check());
  const guard = path.join(dir, "recover.lock");
  try {
    writeNew(guard, String(process.pid));
  } catch (e) {
    if (e.code === "EEXIST") busy();
    throw e;
  }
  try {
    const hadLock = fs.existsSync(lock);
    const action = check();
    if (snapshot(root).revision !== current.revision)
      fail(3, "REVISION_CONFLICT");
    if (action === "finish-applied")
      fs.renameSync(pending, path.join(dir, "last.json"));
    if (rollback) {
      rollback.apply();
      response.revision = rollback.base;
    }
    if (rollback || action === "discard-unapplied") fs.unlinkSync(pending);
    if (hadLock) fs.unlinkSync(lock);
    return result(action);
  } finally {
    fs.unlinkSync(guard);
  }
}
