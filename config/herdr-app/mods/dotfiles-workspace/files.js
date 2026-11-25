import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, theme, window } from "herdr";
import { activeWorkspace, basename, git, gitRoot, joinPath } from "./workspace.js";
import { openTab } from "./tabs.js";

const MAX_FOLDER = 500, MAX_ROWS = 5000;
const LIST = `n=0
for entry in "$1"/* "$1"/.[!.]* "$1"/..?*; do
  [ -e "$entry" ] || [ -L "$entry" ] || continue
  name=\${entry##*/}
  [ "$name" = .git ] && continue
  if [ -d "$entry" ] && [ ! -L "$entry" ]; then kind=d; else kind=f; fi
  printf '%s\\0%s\\0' "$kind" "$name"
  n=$((n+1))
  [ "$n" -le ${MAX_FOLDER} ] || break
done
test -d "$1"`;

async function listWindows(path, machine) {
  const quoted = path.replace(/['‘’‚‛]/g, "$&$&");
  const script = "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; & { param($path) "
    + "@(Get-ChildItem -LiteralPath $path -Force -ErrorAction Stop | Where-Object Name -ne '.git' "
    + `| Select-Object -First ${MAX_FOLDER + 1} | ForEach-Object { @{name=$_.Name; dir=($_.PSIsContainer -and -not $_.LinkType)} }) | ConvertTo-Json -Compress } '${quoted}'`;
  const result = await exec("powershell", ["-NoProfile", "-Command", script], { on: machine, timeout: 5000 });
  if (result.code !== 0) throw new Error(result.stderr.trim() || "Cannot list this folder");
  const value = JSON.parse(result.stdout.trim() || "[]");
  return Array.isArray(value) ? value : [value];
}

async function listDirectory(path, machine) {
  if (!machine && window()?.platform === "windows") return listWindows(path, machine);
  let result;
  try { result = await exec("sh", ["-c", LIST, "files", path], { on: machine, timeout: 5000 }); }
  catch (error) {
    if (machine && /cannot start sh: program not found/i.test(String(error))) return listWindows(path, machine);
    throw error;
  }
  if (result.code !== 0) throw new Error(result.stderr.trim() || "Cannot list this folder");
  const fields = result.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export class FilesPanel {
  constructor(_config, cx) {
    this.expansions = new Map();
    if (!checking()) cx.timer.every(1000, cx => {
      if (this.context && !this.context.loading && window()?.active !== false && Date.now() >= this.context.pollAt) cx.notify();
    });
  }

  current(context) {
    return this.context === context && JSON.stringify(activeWorkspace()) === context.key;
  }

  async loadDirectory(context, path) {
    const root = context.root;
    try {
      const entries = await listDirectory(path ? joinPath(root, path) : root, context.workspace.machine);
      if (!this.current(context) || root !== context.root || (path && !context.expanded.has(path))) return;
      context.directories.set(path, {
        entries: entries.slice(0, MAX_FOLDER).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)),
        limited: entries.length > MAX_FOLDER,
      });
    } catch (error) {
      if (this.current(context) && root === context.root && (!path || context.expanded.has(path))) {
        context.directories.set(path, { error: error.message ?? String(error) });
      }
    }
  }

  refresh(context, cx) {
    if (checking() || context.loading || !context.workspace) return;
    const { workspace } = context;
    context.loading = true;
    cx.spawn(async cx => {
      try {
        if (!context.root || context.rootError) {
          try {
            context.repo = await gitRoot(workspace);
            context.rootError = "";
          } catch (error) {
            // A folder is still browsable when Git is missing or cannot read it.
            context.rootError = error.message ?? String(error);
          }
          if (!this.current(context)) return;
          const root = context.repo ?? workspace.folder;
          if (root && root !== context.root) {
            const location = JSON.stringify([workspace.machine, root]);
            if (!this.expansions.has(location)) this.expansions.set(location, new Set());
            context.expanded = this.expansions.get(location);
            context.directories.clear();
            context.marks.clear();
            context.pending = new Set();
            context.root = root;
          }
        }
        if (!context.root || !this.current(context)) return;
        await this.loadDirectory(context, "");
        if (!this.current(context)) return;
        context.error = context.rootError;
        cx.notify();
        // Cap folder scans to the same budget as the rendered tree.
        let count = context.directories.get("")?.entries?.length ?? 0;
        for (const folder of context.expanded) {
          if (!this.current(context) || count >= MAX_ROWS) break;
          if (!context.pending.has(folder)) await this.loadDirectory(context, folder);
          count += context.directories.get(folder)?.entries?.length ?? 0;
        }
        if (context.repo && this.current(context)) {
          const result = await git(context.repo, workspace.machine, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]);
          if (result.code !== 0) throw new Error(result.stderr.trim() || "Cannot read Git status");
          const marks = new Map();
          for (const entry of result.stdout.split("\0").slice(0, MAX_ROWS)) {
            if (!entry) continue;
            const xy = entry.slice(0, 2);
            marks.set(entry.slice(3), xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M");
          }
          context.marks = marks;
        }
      } catch (error) {
        context.error = error.message ?? String(error);
      } finally {
        context.pollAt = Date.now() + 5000;
        context.loading = false;
        if (this.current(context)) cx.notify();
      }
    });
  }

  toggle(context, path, cx) {
    if (context.expanded.has(path)) {
      for (const folder of context.expanded) {
        if (folder === path || folder.startsWith(`${path}/`)) {
          context.expanded.delete(folder);
          context.directories.delete(folder);
        }
      }
    } else {
      context.expanded.add(path);
      const { pending } = context;
      if (!context.directories.has(path) && !pending.has(path)) {
        pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadDirectory(context, path); }
          finally { pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  tree(context, prefix, depth, rows, t) {
    const directory = context.directories.get(prefix);
    if (depth > 40 || rows.length >= MAX_ROWS) return;
    const hint = (text) => div().pl(12 + depth * 16).py(4).text_color(t.dim).text_size(11).child(text);
    if (directory?.error) { rows.push(hint(directory.error)); return; }
    if (!directory) return;
    for (const entry of directory.entries) {
      if (rows.length >= MAX_ROWS) return;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      const expanded = context.expanded.has(path), mark = context.marks.get(path);
      const icon = name => svg(`mods/files/${name}.svg`).size(13).flex_none().text_color(t.muted);
      rows.push(h_flex().id(`workspace-file:${path}`).h(27).flex_none().pl(8 + depth * 16).pr(8).gap(6).items_center()
        .rounded(6).cursor_pointer().hover(s => s.bg(t.hover)).tooltip(path)
        .on_click((_event, cx) => {
          if (!this.current(context)) return;
          if (entry.dir) this.toggle(context, path, cx);
          else openTab({ space: context.workspace.id, machine: context.workspace.machine, view: "editor", path: joinPath(context.root, path) }, cx);
        })
        .child(entry.dir ? icon(expanded ? "chevron-down" : "chevron-right") : div().w(13).flex_none())
        .child(icon(entry.dir ? "folder" : "file"))
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(!!mark, el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && expanded) this.tree(context, path, depth + 1, rows, t);
    }
    if (rows.length < MAX_ROWS && directory.limited) rows.push(hint(`Showing the first ${MAX_FOLDER} entries`));
  }

  render(cx) {
    const workspace = activeWorkspace();
    const key = JSON.stringify(workspace);
    if (key !== this.context?.key) {
      this.context = { key, workspace, directories: new Map(), marks: new Map(), pollAt: 0 };
      this.refresh(this.context, cx);
    } else if (window()?.active !== false && Date.now() >= this.context.pollAt) {
      this.refresh(this.context, cx);
    }
    const context = this.context, t = theme(), rows = [];
    this.tree(context, "", 0, rows, t);
    const folder = context.root ?? workspace?.folder;
    const message = context.error || (!rows.length ? (context.loading ? "Loading files…" : folder ? "No files" : "No workspace folder") : "");
    return v_flex().id("workspace-files").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(folder ? basename(folder) : "")))
      .child(div().flex_1().min_h(0).relative().child(v_flex().id("workspace-file-tree").absolute().inset_0().overflow_y_scrollbar().p(6)
        .children(rows)
        .when(!!message, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(message)))
        .when(rows.length >= MAX_ROWS, el => el.child(div().p(8).text_size(11).text_color(t.dim).child(`Showing the first ${MAX_ROWS} entries`)))));
  }
}
