import { div } from "gpui-kit";
import { h_flex, v_flex, Scrollbar, v_virtual_list, VirtualListScrollHandle } from "gpui-base";
import { checking, exec, settings, theme, window } from "herdr";
import { displayPath, readStatus, statusEntries } from "./changes.js";
import { git } from "./workspace.js";

const REFRESH_MS = 2000;
const MAX_PATCH_CHARS = 400_000;
const MAX_ROWS = 1500;
const MAX_LINE = 4000;
const PATCH_ARGS = ["-c", "diff.suppressBlankEmpty=false", "diff", "--no-ext-diff", "--no-textconv",
  "--no-color", "--no-renames", "--no-relative", "--ignore-submodules=none", "--submodule=short", "--unified=3"];
const WIDE = /[\p{Ideographic}\p{Emoji_Presentation}\p{Extended_Pictographic}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/gu;

function exactPath(path) {
  // A literal pathspec can still match below the path when a file replaces a directory.
  const escaped = path.replace(/[\\*?[\]]/g, "\\$&");
  return ["--", `:(top,literal)${path}`, `:(top,exclude,glob)${escaped}/**`];
}

async function symlinkPatch(root, machine, path) {
  // Some Git versions treat a symlink to a directory as a directory in --no-index mode.
  try {
    const result = await exec("readlink", ["-n", `./${path}`], { cwd: root, on: machine, timeout: 2000 });
    if (result.code !== 0 || !result.stdout) return null;
    const target = result.stdout, newline = target.endsWith("\n");
    const lines = (newline ? target.slice(0, -1) : target).split("\n");
    return `new file mode 120000\n@@ -0,0 +1,${lines.length} @@\n${lines.map(line => `+${line}`).join("\n")}\n${newline ? "" : "\\ No newline at end of file\n"}`;
  } catch {
    return null;
  }
}

async function readPatch({ root, path, machine, scope }) {
  const status = await readStatus(root, machine, path);
  if (status && !status.endsWith("\0")) throw new Error("Git status output was truncated");
  let conflicted = null, tracked = false, untracked = false;
  for (const { xy, path: entry, conflict } of statusEntries(status)) {
    if (entry !== path || xy === "!!") continue;
    if (conflict) conflicted = xy;
    else if (xy === "??") untracked = true;
    else tracked ||= xy[scope === "staged" ? 0 : 1] !== " ";
  }

  const empty = `No ${scope} changes for this path.`;
  if (scope === "staged" && conflicted) return { note: "Unresolved merge conflict. No version is staged." };
  if (!tracked && !conflicted && (scope === "staged" || !untracked)) return { note: empty };

  let args, note, noIndex = false;
  if (scope === "staged") {
    // No explicit HEAD: --cached compares against an empty tree on an unborn branch.
    args = ["--cached", "--ita-invisible-in-index"];
  } else if (conflicted) {
    // Pick an existing unmerged index stage to get a unified patch, not a combined diff.
    const comparison = conflicted === "DD" ? "base" : ["DU", "UA"].includes(conflicted) ? "theirs" : "ours";
    note = `Unresolved merge conflict · worktree compared with ${comparison === "base" ? "the merge base" : comparison}.`;
    args = [`--${comparison}`];
  } else if (untracked && !tracked) {
    if (path.endsWith("/")) return { note: "Untracked directory · no file patch." };
    noIndex = true;
    note = "Untracked file · compared with an empty file.";
    args = ["--no-index", "--", "/dev/null", `./${path}`];
  } else {
    args = ["--ita-invisible-in-index"];
  }
  const result = await git(root, machine, noIndex ? [...PATCH_ARGS, ...args]
    : ["--no-literal-pathspecs", ...PATCH_ARGS, ...args, ...exactPath(path)]);
  if (result.code !== 0 && !(noIndex && result.code === 1 && result.stdout)) {
    if (noIndex) {
      const patch = await symlinkPatch(root, machine, path);
      if (patch) return { patch, note: "Untracked symbolic link." };
    }
    throw new Error((result.stderr || result.stdout).trim() || `Git diff exited with code ${result.code}`);
  }
  return { patch: result.stdout.slice(0, MAX_PATCH_CHARS + 1), note: result.stdout ? note : (note ?? empty) };
}

function lineText(line) {
  // Text elements don't lay out literal tabs; expand them to the next four-column stop.
  let text = "", start = 0;
  for (let tab; (tab = line.indexOf("\t", start)) !== -1; start = tab + 1) {
    text += displayPath(line.slice(start, tab));
    text += " ".repeat(4 - text.length % 4);
  }
  return text + displayPath(line.slice(start));
}

function parsePatch(patch) {
  const rows = [], hunks = [];
  let at = 0, old = 0, next = 0, oldLeft = 0, newLeft = 0, longest = 0, largest = 0;
  while (at < patch.length && at < MAX_PATCH_CHARS && rows.length < MAX_ROWS) {
    let end = patch.indexOf("\n", at);
    if (end === -1) end = patch.length;
    const line = patch.slice(at, Math.min(end, at + MAX_LINE));
    const isClipped = end - at > MAX_LINE || (end === patch.length && patch.length > MAX_PATCH_CHARS);
    at = end + 1;
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    let kind = "meta", before, after, text = line;
    if (header) {
      kind = "hunk";
      old = Number(header[1]); oldLeft = Number(header[2] ?? 1);
      next = Number(header[3]); newLeft = Number(header[4] ?? 1);
      hunks.push(rows.length);
    } else if ((oldLeft > 0 && (line[0] === "-" || line[0] === " ")) || (newLeft > 0 && line[0] === "+")) {
      kind = line[0];
      text = line.slice(1);
      if (kind !== "+") { before = old++; oldLeft--; }
      if (kind !== "-") { after = next++; newLeft--; }
    }
    text = lineText(text) + (isClipped ? "… (line truncated)" : "");
    const extra = (text.match(WIDE) ?? []).reduce((width, glyph) => width + Number(glyph.length === 1), 0);
    longest = Math.max(longest, text.length + extra);
    largest = Math.max(largest, before ?? 0, after ?? 0);
    rows.push({ kind, before, after, text });
  }
  return { rows, hunks, longest, digits: Math.max(3, String(largest).length), limited: at < patch.length || patch.length > MAX_PATCH_CHARS };
}

export class DiffTab {
  constructor({ root, path, machine, scope, isVisible }, cx) {
    this.target = { root, path, machine, scope };
    this.isVisible = isVisible;
    this.label = scope === "staged" ? "Staged" : "Unstaged";
    this.valid = typeof root === "string" && root.length > 0 && typeof path === "string" && path.length > 0
      && !path.startsWith("/") && !path.includes("\0") && !path.split("/").some(part => part === "." || part === "..")
      && (scope === "staged" || scope === "unstaged");
    this.title = this.valid ? displayPath(path) : "Diff";
    this.scroll = VirtualListScrollHandle.new();
    this.patch = "";
    this.preview = parsePatch("");
    this.note = this.valid ? "Loading patch…" : "No Git path was supplied.";
    if (this.valid && !checking()) this.refresh(cx);
  }

  visible() {
    return window()?.visible !== false && this.isVisible?.() !== false;
  }

  refresh(cx) {
    this.task = cx.spawn(async cx => {
      let result;
      try {
        result = await readPatch(this.target);
      } catch (error) {
        const detail = String(error.message ?? error).trim().slice(0, 400);
        result = { error: `Cannot preview this patch (too large or unreadable)${detail ? `: ${detail}` : "."}` };
      }
      this.task = null;
      if (this.closed) return;
      const { patch = "", note, error } = result;
      const changed = this.patch !== patch || this.note !== note || this.error !== error;
      if (this.patch !== patch) {
        if (!this.patch && patch) this.scroll.scroll_to_item(0);
        this.patch = patch;
        this.preview = parsePatch(patch);
        this.jump = null;
      }
      this.note = note;
      this.error = error;
      this.wake = cx.timer.after(REFRESH_MS, cx => {
        this.wake = null;
        if (!this.closed && this.visible()) this.refresh(cx);
      });
      if (changed) cx.notify();
    });
  }

  close() {
    this.closed = true;
    this.task?.cancel();
    this.wake?.cancel();
    this.scroll.release();
  }

  jumpHunk(direction, height, cx) {
    const { hunks } = this.preview;
    const y = this.scroll.offset().y;
    let index = -1;
    if (this.jump && Math.abs(y - this.jump.offset) <= 1) index = this.jump.index + direction;
    else if (direction > 0) index = hunks.findIndex(row => row * height > y + 1);
    else {
      for (let i = hunks.length - 1; i >= 0; i--) {
        if (hunks[i] * height < y - 1) { index = i; break; }
      }
    }
    if (index < 0 || index >= hunks.length) return;
    const max = Math.max(0, this.scroll.content_size().height - this.scroll.viewport_size().height);
    this.jump = { index, offset: Math.min(hunks[index] * height, max) };
    this.scroll.scroll_to_item(hunks[index], "top");
    cx.notify();
  }

  row({ kind, text, before, after }, t, height, gutter, selected) {
    const base = h_flex().w_full().h(height).items_center().whitespace_nowrap();
    if (kind === "meta" || kind === "hunk") return base.px(8).text_color(t.dim)
      .when(kind === "hunk", row => row.bg(selected ? t.selected : t.raised).text_color(t.accent)).child(text);
    const color = kind === "+" ? t.ansi2 : kind === "-" ? t.ansi1 : null;
    const number = value => div().w(gutter).flex_none().pr(4).text_color(t.dim).text_right().child(value === undefined ? "" : String(value));
    return base.when(color !== null, row => row.bg(`${color.slice(0, 7)}22`))
      .child(number(before)).child(number(after))
      .child(div().w(18).flex_none().text_center().text_color(color ?? t.dim).child(kind))
      .child(div().text_color(color ?? t.foreground).child(text));
  }

  render(cx) {
    if (this.valid && !checking() && !this.task && !this.wake && this.visible()) this.refresh(cx);
    const t = theme(), { font_size: size, font_family: font } = settings(), height = Math.ceil(size * 1.8), charWidth = size * 0.64;
    const { rows, hunks, digits, longest, limited } = this.preview;
    const gutter = Math.ceil(digits * charWidth) + 6;
    const width = Math.max(300, 2 * gutter + 26 + longest * charWidth);
    const nav = (id, text, label, direction) => div().id(id).h(25).px(7).flex().items_center().flex_none()
      .rounded(5).bg(t.raised).text_color(t.foreground).cursor_pointer().tooltip(label)
      .hover(style => style.bg(t.hover)).on_click((_event, cx) => this.jumpHunk(direction, height, cx)).child(text);
    const view = v_flex().id("dotfiles-diff").size_full().min_h(0).min_w(0).bg(t.background).text_color(t.foreground).text_size(12)
      .child(h_flex().h(38).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_none().text_size(11).text_color(t.accent).child(this.label))
        .child(div().id("diff-path").flex_1().min_w(0).truncate().tooltip(this.title).child(this.title))
        .when(Boolean(this.jump), row => row.child(div().flex_none().text_size(11).text_color(t.dim).child(`${this.jump.index + 1} / ${hunks.length}`)))
        .when(hunks.length > 0, row => row.child(nav("diff-prev", "↑ Hunk", "Previous hunk", -1)).child(nav("diff-next", "↓ Hunk", "Next hunk", 1))));
    if (this.error || this.note) view.child(div().p(10).flex_none().text_color(this.error ? t.ansi1 : t.dim).child(this.error ?? this.note));
    if (!rows.length) return view;

    const selected = this.jump ? hunks[this.jump.index] : -1;
    return view.child(div().flex_1().min_w(0).min_h(0).relative().font_family(font ?? "JetBrains Mono").text_size(size)
      .child(div().id("workspace-diff-horizontal").size_full().overflow_x_scrollbar()
        .child(div().w_full().min_w(width).h_full().child(v_virtual_list("workspace-diff-rows", rows.length, height, index => String(index), range => {
          const visible = [];
          for (let index = range.start; index < range.end; index++) visible.push(this.row(rows[index], t, height, gutter, index === selected));
          return visible;
        }).size_full().track_scroll(this.scroll))))
      .child(Scrollbar.vertical("workspace-diff-rows").viewport_from_layout().absolute().inset_0()))
      .when(limited, view => view.child(div().px(10).py(5).flex_none().text_size(11).text_color(t.dim).child("Showing the first part of this patch · preview limit reached.")));
  }
}
