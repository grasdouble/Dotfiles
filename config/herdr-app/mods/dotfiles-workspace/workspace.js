import { exec, home, panes, spaces } from "herdr";

const windowsPath = path => /^(?:[A-Za-z]:[\\/]|\\\\)/.test(path);
const slash = path => windowsPath(path) ? path.replace(/\\/g, "/") : path;
export const basename = path => slash(path).replace(/\/+$/, "").split("/").pop() || path;
export const joinPath = (root, path) => `${slash(root).replace(/\/+$/, "")}/${path}`;

export function activeWorkspace() {
  const space = spaces().find(space => space.active);
  if (!space) return null;
  // Match Projects: use the first terminal folder in space tab order, even on an editor tab.
  const livePanes = panes();
  let folder;
  for (const tab of space.tabs) {
    folder = livePanes.find(pane => pane.tab === tab.id && pane.cwd)?.cwd;
    if (folder) break;
  }
  return { id: space.id, folder: folder || space.folder || (space.machine ? null : home()), machine: space.machine ?? null };
}

// Read-only Git commands must not refresh the index or launch a filesystem monitor.
const READ = ["--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];

export function git(root, machine, args) {
  return exec("git", [...READ, ...args], { cwd: root, on: machine, timeout: 5000 });
}

export async function gitRoot(workspace) {
  if (!workspace?.folder) return null;
  const result = await git(workspace.folder, workspace.machine, ["rev-parse", "--show-toplevel"]);
  if (result.code === 0) return result.stdout.replace(/\r?\n$/, "");
  if (/not a git repository|must be run in a work tree/i.test(result.stderr)) return null;
  throw new Error(result.stderr.trim() || "Cannot locate the Git worktree");
}
