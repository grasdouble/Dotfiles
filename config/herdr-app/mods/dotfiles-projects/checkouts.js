import { agents, exec, panes, run, spaces, terminals } from "herdr";

export const locationKey = (machine, path) => JSON.stringify([machine, path]);
export const basename = path => path.split(/[/\\]/).filter(Boolean).pop() || path;
export const projectName = path => basename(path).replace(/\.git$/, "") || basename(path);

export function spaceLocations() {
  const tabFolders = new Map(), paneFolders = new Map();
  for (const pane of panes()) {
    if (!pane.cwd) continue;
    paneFolders.set(pane.pane, pane.cwd);
    if (!tabFolders.has(pane.tab)) tabFolders.set(pane.tab, pane.cwd);
  }
  const entries = spaces().map(space => {
    const cwd = space.tabs.map(tab => tabFolders.get(tab.id)).find(Boolean) || space.folder;
    return { space, key: cwd ? locationKey(space.machine ?? null, cwd) : null };
  });
  return { entries, paneFolders, tabFolders };
}

export function locations() {
  const { entries, paneFolders, tabFolders } = spaceLocations();
  const changedByTab = new Map();
  for (const { space } of entries) for (const tab of space.tabs) changedByTab.set(tab.id, tab.changed_at);
  const bySpace = new Map(entries.map(entry => [entry.space.id, entry]));
  const listed = agents();
  const seen = new Set(listed.map(agent => agent.address));
  const children = new Map();
  for (const terminal of terminals()) {
    if (terminal.state !== "live" || !terminal.parent || seen.has(terminal.address)) continue;
    if (!children.has(terminal.parent)) children.set(terminal.parent, []);
    children.get(terminal.parent).push(terminal);
  }
  const sessions = listed.flatMap(agent => {
    const owner = bySpace.get(agent.space);
    if (!owner) return [];
    const cwd = paneFolders.get(agent.pane);
    const machine = owner.space.machine ?? null;
    return [{ agent: { ...agent, changedAt: changedByTab.get(agent.tab) }, machine, key: cwd ? locationKey(machine, cwd) : owner.key }];
  });
  // Workers without a pane inherit their parent's space, but use their own cwd when known.
  for (const { agent, machine, key } of sessions) {
    for (const worker of children.get(agent.address) ?? []) {
      if (seen.has(worker.address)) continue;
      seen.add(worker.address);
      sessions.push({
        agent: { ...worker, space: agent.space, title: worker.name || worker.template, status: worker.status === "error" ? "blocked" : worker.status },
        machine,
        key: worker.cwd ? locationKey(machine, worker.cwd) : key,
      });
    }
  }
  return { entries, sessions, tabFolders };
}

export function checkoutKeys({ entries, sessions }) {
  return new Set([...entries, ...sessions].map(entry => entry.key).filter(Boolean));
}

const BRANCH_FIELD = "branch refs/heads/";

function parseWorktrees(output) {
  const worktrees = [];
  let entry;
  for (const field of output.split("\0")) {
    if (field.startsWith("worktree ")) {
      entry = { path: field.slice(9), branch: "Detached HEAD" };
      worktrees.push(entry);
    } else if (entry && field.startsWith(BRANCH_FIELD)) {
      entry.branch = field.slice(BRANCH_FIELD.length);
    } else if (entry && (field === "bare" || field === "prunable" || field.startsWith("prunable "))) {
      entry.hidden = true;
    }
  }
  return worktrees;
}

async function inspect(key) {
  const [machine, cwd] = JSON.parse(key);
  const options = { cwd, on: machine, timeout: 5000 };
  const root = await exec("git", ["rev-parse", "--show-toplevel"], options);
  if (root.code !== 0) {
    if (/not a git repository|must be run in a work tree/i.test(root.stderr)) return null;
    throw new Error(root.stderr);
  }
  const result = await exec("git", ["worktree", "list", "--porcelain", "-z"], options);
  if (result.code !== 0) throw new Error(result.stderr);
  const worktrees = parseWorktrees(result.stdout);
  const checkout = root.stdout.replace(/\r?\n$/, "");
  if (!worktrees.some(tree => tree.path === checkout)) return null;
  // Git lists the primary checkout first even when queried from a linked worktree.
  return { checkout, worktrees, project: locationKey(machine, worktrees[0].path) };
}

export function probeCheckouts(keys, found) {
  let next = 0;
  return Promise.all(Array.from({ length: Math.min(4, keys.length) }, async () => {
    while (next < keys.length) {
      const key = keys[next++];
      let info, failed = false;
      try { info = await inspect(key); }
      catch { failed = true; }
      await found(key, info, failed);
    }
  }));
}

export function preferredSpace(open) {
  return open.find(space => space.active) ?? open[0];
}

// Match the deepest checkout, so a nested repository is not mistaken for its parent.
export function containingCheckout(folder, trees) {
  const normalize = path => path.replace(/\\/g, "/").replace(/\/+$/, "");
  const path = normalize(folder);
  let best, length = -1;
  for (const tree of trees) {
    const root = normalize(tree.path);
    if (root.length > length && (path === root || path.startsWith(`${root}/`))) {
      best = tree;
      length = root.length;
    }
  }
  return best;
}

export function openCheckout(machine, path, trees, cache) {
  const open = [];
  for (const { space, key } of spaceLocations().entries) {
    if (!key || (space.machine ?? null) !== machine) continue;
    const known = cache.get(key);
    const checkout = known?.info?.checkout ?? (!known || known.failed ? containingCheckout(JSON.parse(key)[1], trees)?.path : null);
    if (checkout === path) open.push(space);
  }
  const target = preferredSpace(open);
  if (target) run("space.select", { id: target.id });
  else run("space.new", { folder: path, machine: machine ?? "" });
}
