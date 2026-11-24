import { createHash, randomUUID } from "crypto";
import { readFile, readdir, unlink, writeFile } from "fs/promises";
import { join } from "path";
import { appHome, exec, home } from "herdr";

const NAME = /^[0-9a-f]{64}\.json$/;
const pendingName = name => `.pending-${name}`;
const owners = globalThis[Symbol.for("dotfiles-workspace.draftOwners")] ??= new Set();
let prepared = null;

function directory() {
  return join(appHome(), "data", "dotfiles-workspace", "drafts-v1");
}

function filename(path) {
  return `${createHash("sha256").update(path).digest("hex")}.json`;
}

// Editor and recovery copies have different localStorage files. Take ownership
// before mutating the common on-disk record, and keep mutations serial within it.
export function claimDraft(path) {
  const key = join(directory(), filename(path));
  if (owners.has(key)) return null;
  owners.add(key);
  let owned = true;
  return () => {
    if (owned) owners.delete(key);
    owned = false;
  };
}

async function prepare() {
  const dir = directory();
  if (prepared !== dir) {
    const result = await exec("sh", ["-c", 'umask 077; mkdir -p -- "$1" && chmod 700 "$1"', "drafts", dir]);
    if (result.code !== 0) throw new Error(result.stderr.trim() || "Cannot create the private drafts directory");
    prepared = dir;
  }
  return dir;
}

function missing(error) {
  return error?.code === "ENOENT" || /no such file or directory|os error 2\b/i.test(String(error));
}

// The built-in fs read grant covers HOME, even when HERDR_APP_HOME is elsewhere.
function inHome(dir) {
  const prefix = home().replace(/\/$/, "");
  return dir === prefix || dir.startsWith(`${prefix}/`);
}

async function read(dir, name, pending = false) {
  const file = join(dir, pending ? pendingName(name) : name);
  let raw;
  if (inHome(dir)) {
    try { raw = await readFile(file, "utf8"); }
    catch (error) { if (missing(error)) return null; throw error; }
  } else {
    const result = await exec("sh", ["-c", '[ -e "$1" ] || exit 3; exec cat -- "$1"', "drafts", file]);
    if (result.code === 3) return null;
    if (result.code !== 0) throw new Error(result.stderr.trim() || `Cannot read draft ${name}`);
    raw = result.stdout;
  }
  const draft = JSON.parse(raw);
  if (!draft || typeof draft.path !== "string" || filename(draft.path) !== name
      || typeof draft.revision !== "string" || !Number.isFinite(draft.updated)
      || (draft.active !== null && (typeof draft.active?.base !== "string" || typeof draft.active?.text !== "string"))
      || !Array.isArray(draft.previous) || !draft.previous.every(text => typeof text === "string")) {
    throw new Error(`Invalid draft record ${name}`);
  }
  return draft;
}

async function replace(dir, name) {
  const result = await exec("sh", ["-c", 'chmod 600 "$1" && exec mv -f -- "$1" "$2"',
    "drafts", join(dir, pendingName(name)), join(dir, name)]);
  if (result.code !== 0) throw new Error(result.stderr.trim() || "Cannot replace the draft");
}

async function latest(dir, name, promote = false) {
  let pending, warning;
  try { pending = await read(dir, name, true); }
  catch (error) { warning = `Interrupted draft write (${name}): ${error}`; }
  if (pending && promote) await replace(dir, name);
  return { draft: pending ?? await read(dir, name), warning };
}

export async function readDraft(path) {
  return latest(await prepare(), filename(path), true);
}

export function draftRecord(path, active, previous) {
  return active || previous.length ? { path, active, previous, revision: randomUUID(), updated: Date.now() } : null;
}

async function remove(file) {
  try { await unlink(file); }
  catch (error) { if (!missing(error)) throw error; }
}

export async function writeDraft(path, record) {
  const dir = await prepare();
  const name = filename(path);
  const staged = join(dir, pendingName(name));
  if (record === null) {
    await remove(staged);
    await remove(join(dir, name));
    return;
  }
  // fs/promises has no rename binding. Stage beside the target and atomically
  // replace it. A complete staged write is recoverable even if the app quit
  // before the final rename; malformed staging never hides the committed copy.
  await writeFile(staged, JSON.stringify(record));
  await replace(dir, name);
}

export async function listDrafts() {
  const dir = await prepare();
  let names;
  if (inHome(dir)) names = await readdir(dir);
  else {
    const result = await exec("ls", ["-A1", "--", dir]);
    if (result.code !== 0) throw new Error(result.stderr.trim() || "Cannot list drafts");
    names = result.stdout.split("\n");
  }
  const drafts = [], errors = [];
  for (const name of new Set(names.map(name => name.replace(/^\.pending-/, "")))) {
    if (!NAME.test(name)) continue;
    try {
      const { draft, warning } = await latest(dir, name);
      if (draft) drafts.push(draft);
      if (warning) errors.push(warning);
    } catch (error) { errors.push(`Cannot read ${name}: ${error}`); }
  }
  return { drafts: drafts.sort((a, b) => b.updated - a.updated), errors };
}
