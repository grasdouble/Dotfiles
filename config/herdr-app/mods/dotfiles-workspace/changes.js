import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, theme, window } from "herdr";
import { activeWorkspace, git, gitRoot } from "./workspace.js";
import { openTab } from "./tabs.js";

const REFRESH_MS = 3000;
const MAX_FILES = 1000;
const ROW_HEIGHT = 27;
const CONFLICTS = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);
const LABELS = {
  A: "Added", D: "Deleted", M: "Modified", T: "Type changed", U: "Unmerged", "?": "Untracked",
};

export function displayPath(path) {
  return path.replace(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g, char =>
    char === "\n" ? "\\n" : char === "\r" ? "\\r" : char === "\t" ? "\\t" : `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export async function readStatus(root, machine, path) {
  const result = await git(root, machine, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all",
    "--ignore-submodules=none", ...(path === undefined ? [] : ["--", path])]);
  if (result.code !== 0) throw new Error((result.stderr || result.stdout).trim() || `Git status exited with code ${result.code}`);
  return result.stdout;
}

export function* statusEntries(status) {
  let start = 0;
  for (let end; (end = status.indexOf("\0", start)) !== -1; start = end + 1) {
    if (end - start < 4 || status[start + 2] !== " ") continue;
    const xy = status.slice(start, start + 2);
    yield { xy, path: status.slice(start + 3, end), conflict: CONFLICTS.has(xy) };
  }
}

function changeRows(status) {
  const staged = [], unstaged = [];
  let stagedCount = 0, unstagedCount = 0;
  for (const { xy, path, conflict } of statusEntries(status)) {
    if (!conflict && xy !== "??" && xy !== "!!" && xy[0] !== " ") {
      if (++stagedCount <= MAX_FILES) staged.push({ path, code: xy[0], scope: "staged", id: JSON.stringify(["staged", path]) });
    }
    if (xy !== "!!" && (conflict || xy[1] !== " ")) {
      if (++unstagedCount <= MAX_FILES) unstaged.push({ path, code: conflict ? "U" : xy[1], scope: "unstaged", id: JSON.stringify(["unstaged", path]) });
    }
  }
  return [
    { id: "staged", label: "Staged", count: stagedCount },
    ...(staged.length ? staged : [{ id: "staged-empty", note: "No staged changes" }]),
    ...(stagedCount > MAX_FILES ? [{ id: "staged-limit", note: "Showing the first 1,000 staged files" }] : []),
    { id: "unstaged", label: "Unstaged", count: unstagedCount },
    ...(unstaged.length ? unstaged : [{ id: "unstaged-empty", note: "No unstaged changes" }]),
    ...(unstagedCount > MAX_FILES ? [{ id: "unstaged-limit", note: "Showing the first 1,000 unstaged files" }] : []),
  ];
}

const workspaceKey = workspace => workspace && JSON.stringify([workspace.id, workspace.folder, workspace.machine]);

export class ChangesPanel {
  constructor(_config, _cx) {
    this.visit = null;
  }

  refresh(visit, cx) {
    visit.task = cx.spawn(async cx => {
      try {
        const root = await gitRoot(visit.workspace);
        if (this.visit !== visit) return;
        const status = root === null ? null : await readStatus(root, visit.workspace.machine);
        if (this.visit !== visit) return;
        if (visit.rows === undefined || visit.root !== root || visit.status !== status || visit.error) {
          visit.root = root;
          visit.status = status;
          visit.rows = status === null ? null : changeRows(status);
          visit.error = null;
          cx.notify();
        }
      } catch (error) {
        if (this.visit !== visit) return;
        const detail = String(error.message ?? error).trim().slice(0, 400);
        if (detail !== visit.error) {
          visit.error = detail || "Unknown Git error";
          cx.notify();
        }
      } finally {
        if (this.visit === visit) {
          visit.task = null;
          // A hidden layout block is retained. Ask for one render but do not scan again until it draws.
          visit.wake = cx.timer.after(REFRESH_MS, cx => {
            visit.wake = null;
            if (this.visit === visit && window()?.visible !== false) cx.notify();
          });
        }
      }
    });
  }

  close() {
    const visit = this.visit;
    this.visit = null;
    visit?.task?.cancel();
    visit?.wake?.cancel();
  }

  row(row, visit, t) {
    const base = h_flex().id(row.id).w_full().h(ROW_HEIGHT).px(10).gap(8).items_center();
    if (row.label) return base.bg(t.raised)
      .child(div().flex_1().font_semibold().child(row.label))
      .child(div().text_color(t.muted).text_size(11).child(String(row.count)));
    if (row.note) return base.text_size(11).text_color(t.dim).truncate().child(row.note);

    const { workspace, root } = visit;
    const path = displayPath(row.path), label = LABELS[row.code] ?? row.code;
    const color = row.code === "A" || row.code === "?" ? t.ansi2 : row.code === "D" || row.code === "U" ? t.ansi1 : t.accent;
    return base.cursor_pointer().hover(style => style.bg(t.hover)).tooltip(`${label}: ${path}`)
      .on_click((_event, cx) => {
        if (this.visit !== visit || workspaceKey(activeWorkspace()) !== visit.key) return;
        openTab({ space: workspace.id, view: "diff", path: row.path, machine: workspace.machine, root, scope: row.scope }, cx);
      })
      .child(div().w(14).flex_none().text_color(color).text_size(11).font_semibold().child(row.code))
      .child(div().flex_1().min_w(0).truncate().child(path));
  }

  render(cx) {
    const workspace = activeWorkspace(), key = workspaceKey(workspace);
    if (this.visit?.key !== key) {
      this.close();
      this.visit = { workspace, key };
    }
    const visit = this.visit, t = theme();
    if (!checking() && workspace?.folder && !visit.task && !visit.wake &&
        (visit.rows === undefined || window()?.visible !== false)) this.refresh(visit, cx);

    const view = v_flex().id("dotfiles-changes").size_full().min_h(0).min_w(0).bg(t.surface).text_color(t.foreground).text_size(12)
      .child(h_flex().h(35).px(10).items_center().flex_none().border_b(1).border_color(t.border).font_semibold().child("Changes"));
    const message = !workspace?.folder ? "No workspace folder" : visit.error ? `Cannot read changes: ${visit.error}`
      : visit.rows === undefined ? "Loading changes…" : visit.root === null ? "Not a Git worktree" : null;
    if (message) return view.child(div().p(10).text_color(visit.error ? t.ansi1 : t.dim).child(message));

    const rows = visit.rows;
    if (visit.status && !visit.status.endsWith("\0")) view.child(div().p(8).text_color(t.dim).child("Git status output was truncated."));
    return view.child(div().flex_1().min_h(0).relative()
      .child(v_flex().id("workspace-change-rows").absolute().inset_0().overflow_y_scrollbar()
        .children(rows.map(row => this.row(row, visit, t)))));
  }
}
