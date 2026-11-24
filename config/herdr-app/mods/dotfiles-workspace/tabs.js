import { appHome, exec, machines, notify, panes, run, setShared, shared, spaces } from "herdr";
import { basename } from "./workspace.js";

const MOD = "dotfiles-workspace";
const INDEX = "dotfiles-workspace.tab-index";
const openings = globalThis[Symbol.for(`${MOD}.openings`)] ??= new Map();
const OPEN_TIMEOUT = 5000;

function identity({ view, machine, path, root, scope }) {
  return JSON.stringify(view === "editor" ? [view, machine, path] : [view, machine, root, path, scope]);
}

function reveal(pane, model) {
  run("tab.select", { id: pane.tab });
  const hiddenBy = model.find(other => other.tab === pane.tab && other.zoomed && other.pane !== pane.pane);
  if (hiddenBy) run("pane.zoom", { pane: hiddenBy.pane });
  run("pane.focus", { pane: pane.pane });
}

export function tabVisible(config) {
  const tab = spaces().find(space => space.active)?.tabs.find(tab => tab.active)?.id;
  const record = shared(INDEX)?.[identity(config)];
  return !!tab && panes().some(pane => pane.tab === tab && pane.mod === MOD && (!record || pane.pane === record.pane));
}

export function tabHasFocus(config) {
  const record = shared(INDEX)?.[identity(config)];
  return panes().some(pane => pane.focused && pane.mod === MOD && (!record || pane.pane === record.pane));
}

async function canonicalPath(path, machine) {
  // Resolve aliases on hosts with realpath; Herdr still handles the original path on other hosts.
  try {
    const response = await exec("realpath", ["--", path], { on: machine, timeout: 2000 });
    if (response.code === 0 && response.stdout) return response.stdout.replace(/\r?\n$/, "");
  } catch {}
  return path;
}

export function openTab({ space, ...config }, cx) {
  if (!space) return;
  const label = basename(config.path);
  cx.spawn(async () => {
    if (config.view === "editor") config.path = await canonicalPath(config.path, config.machine);
    const key = identity(config);
    const now = Date.now();
    for (const [pathKey, deadline] of openings) if (deadline <= now) openings.delete(pathKey);
    if (openings.has(key)) return;
    const model = panes();
    const indexed = shared(INDEX)?.[key];
    const pane = model.find(pane => pane.pane === indexed?.pane && pane.mod === MOD);
    if (pane) { reveal(pane, model); return; }
    // Closing the caller can cancel its task before finally runs.
    const deadline = now + OPEN_TIMEOUT + 1000;
    openings.set(key, deadline);
    try {
      const name = config.view === "editor" ? label : `${label} · ${config.scope === "staged" ? "Staged" : "Unstaged"}`;
      // run() queues commands but does not return their IDs. The native CLI returns the exact pane,
      // so we can reuse it after a restart without guessing from a tab title or focus changes.
      const result = await exec("env", [`HERDR_APP_HOME=${appHome()}`, "herdr-app", "do", "tab.new",
        JSON.stringify({ space, name, mod: MOD, props: config })], { timeout: OPEN_TIMEOUT });
      if (result.code !== 0) throw new Error((result.stderr || result.stdout).trim());
      const created = JSON.parse(result.stdout);
      if (!created.pane) throw new Error("Herdr did not return a pane ID");
      const live = new Set(panes().filter(pane => pane.mod === MOD).map(pane => pane.pane));
      const ready = new Set(machines().filter(machine => machine.layout === "ready").map(machine => machine.name));
      // Only prune known local layouts and ready remote layouts; an offline pane can reappear.
      const next = Object.fromEntries(Object.entries(shared(INDEX) ?? {}).filter(([, record]) =>
        live.has(record.pane) || (record.machine != null && !ready.has(record.machine))));
      next[key] = { pane: created.pane, machine: config.machine };
      setShared(INDEX, next);
    } catch (error) {
      notify({ title: `Cannot open ${label}`, body: error.message ?? String(error), level: "error" });
    } finally {
      if (openings.get(key) === deadline) openings.delete(key);
    }
  });
}
