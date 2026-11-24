import { div } from "gpui-kit";
import { Button, Editor, EditorState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, notify, readTextFile, settings, theme, window, writeTextFile } from "herdr";
import { basename } from "./workspace.js";
import { claimDraft, draftRecord, listDrafts, readDraft, writeDraft } from "./drafts.js";

const errorText = error => error?.message ?? String(error);
const available = text => ({ text, error: null });
const unavailable = error => ({ text: null, error });
const languages = { ts: "js", tsx: "js", jsx: "js", mjs: "js", cjs: "js", toml: "yaml", jsonc: "json", zsh: "sh", bash: "sh" };

async function readDisk(path, machine) {
  try {
    const text = await readTextFile(path, { on: machine });
    if (text === null) return unavailable(machine ? "File missing or unreadable on the remote machine" : "File no longer exists");
    // Local reads require valid UTF-8. Remote reads decode lossily; refuse a
    // replacement character there rather than presenting possibly damaged text.
    if (text.includes("\0") || (machine && text.includes("\ufffd"))) {
      return unavailable("Binary or invalid UTF-8 file · no text preview");
    }
    return available(text);
  } catch (error) {
    return unavailable(`Cannot read file: ${errorText(error)}`);
  }
}

function editorState(path, value, readonly) {
  const t = theme(), font = settings();
  const ext = basename(path).split(".").pop().toLowerCase();
  return EditorState.new({ language: Object.hasOwn(languages, ext) ? languages[ext] : ext, value, readonly,
    font_family: font.font_family, font_size: font.font_size,
    syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
}

function action(id, label, handler, disabled = false) {
  const t = theme();
  return Button.new(id).h(28).px(10).rounded(6).border_1().border_color(t.border).bg(t.surface)
    .text_color(disabled ? t.dim : t.foreground).disabled(disabled).tab_stop(!disabled)
    .when(!disabled, el => el.hover(s => s.bg(t.hover)).cursor_pointer())
    .on_click(handler).child(label);
}

const notice = (text, color) => div().text_size(12).text_color(color).child(text);
const row = () => h_flex().gap(6).flex_wrap().items_center().flex_none();
const editorElement = state => Editor.new(state).flex_1().min_h(0).min_w(0);

function fileText(text, baseline) {
  // The native editor retains existing CRLF and mixed separators, but inserts
  // LF on Enter. Keep new lines CRLF in a uniformly CRLF source file.
  if (baseline.includes("\r\n") && !/(?<!\r)\n|\r(?!\n)/.test(baseline)) {
    return text.replace(/(?<!\r)\n/g, "\r\n");
  }
  return text;
}

export class EditorTab {
  constructor({ path, machine = null, isVisible = () => true, ownsFocus = isVisible }, cx) {
    this.path = path;
    this.machine = machine;
    this.isVisible = isVisible;
    this.ownsFocus = ownsFocus;
    this.wantFocus = true;
    this.keyFocus = cx.focus_handle();
    this.baseline = null;
    this.text = null;
    this.active = null;
    this.previous = [];
    this.wanted = this.persisted = null;
    this.message = "Loading file…";
    if (checking()) return;
    this.load(cx);
    cx.timer.every(machine ? 8000 : 1800, cx => {
      const win = window();
      if (win?.visible && (!this.machine || win.active) && this.isVisible()) this.refresh(cx);
    });
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    this.storageError = null;
    cx.spawn(async cx => {
      try {
        if (!this.machine) {
          this.releaseDraft ??= claimDraft(this.path);
          if (!this.releaseDraft) throw new Error("This file already has an open editor");
          const { draft, warning } = await readDraft(this.path);
          this.wanted = this.persisted = draft;
          this.draftWarning = warning;
          this.active = this.persisted?.active ?? null;
          this.previous = this.persisted?.previous ?? [];
        }
      } catch (error) {
        this.storageError = `Draft storage is unavailable: ${errorText(error)}`;
      }
      const disk = await readDisk(this.path, this.machine);
      if (this.closed) return;
      this.loading = false;
      this.disk = disk;
      if (this.active && !this.storageError) {
        this.baseline = this.active.base;
        this.setEditor(this.active.text, false);
        // A quit during a successful save can leave the previously persisted
        // draft. If disk already has exactly those bytes, it is safe to clear.
        if (disk.text === this.active.text) {
          this.baseline = disk.text;
          this.active = null;
          this.queueDraft(cx);
          this.message = "Saved on disk";
        } else this.message = "Recovered unsaved draft";
      } else this.useDisk(disk, "");
      this.restoreFocus(cx);
      cx.notify();
    });
  }

  setEditor(text, readonly) {
    if (text === null) {
      this.editor?.release();
      this.editor = null;
      this.editorFocused = false;
    } else if (this.editor && this.readonly === readonly) {
      if (text !== this.text) this.editor.set_value(text);
    } else {
      this.editor?.release();
      this.editorFocused = false;
      const state = this.editor = editorState(this.path, text, readonly);
      state.on("focus", () => { this.editorFocused = true; });
      state.on("blur", () => { this.editorFocused = false; });
      if (!readonly) state.on("change", (_event, cx) => this.changed(state.value(), cx));
    }
    this.text = text;
    this.readonly = readonly;
  }

  useDisk(disk, message) {
    this.disk = disk;
    this.baseline = disk.text;
    this.setEditor(disk.text, Boolean(this.machine || this.storageError));
    this.message = message;
    this.saveError = null;
  }

  changed(text, cx) {
    if (this.closed || text === this.text) return;
    this.text = text;
    const prior = this.active;
    this.active = this.activeForText(this.saving);
    if (!this.active && prior && !this.saving) this.previous = [...this.previous, prior.text];
    this.message = "";
    this.saveError = null;
    this.confirm = false;
    this.queueDraft(cx);
    cx.notify();
  }

  activeForText(pendingSave = false) {
    const text = fileText(this.text, this.baseline);
    return text === this.baseline && !pendingSave ? null : { base: this.baseline, text };
  }

  queueDraft(cx) {
    const draft = draftRecord(this.path, this.active, this.previous);
    this.wanted = draft;
    cx.spawn(cx => this.flushDraft(cx));
  }

  async flushDraft(cx) {
    if (this.writing) return this.writing;
    this.writing = (async () => {
      try {
        while (this.persisted !== this.wanted) {
          const record = this.wanted;
          await writeDraft(this.path, record);
          this.persisted = record;
        }
        this.draftError = null;
        return true;
      } catch (error) {
        this.draftError = `Cannot store draft: ${errorText(error)}. Copy the text before closing.`;
        return false;
      }
    })();
    try { return await this.writing; }
    finally {
      this.writing = null;
      if (!this.closed) cx.notify();
    }
  }

  refresh(cx) {
    if (this.closed || this.loading || this.reading || this.saving || this.transition) return;
    this.reading = true;
    const previous = this.disk;
    cx.spawn(async cx => {
      const disk = await readDisk(this.path, this.machine);
      this.reading = false;
      if (this.closed || this.saving || this.transition || this.disk !== previous || (disk.text === previous.text && disk.error === previous.error)) return;
      this.applyDisk(disk);
      this.restoreFocus(cx);
      cx.notify();
    });
  }

  applyDisk(disk) {
    if (!this.active) this.useDisk(disk, disk.text === null ? "" : "Reloaded from disk");
    else this.disk = disk;
    if (this.previewKind === "disk") this.setPreview("disk");
  }

  get conflict() { return this.active && this.disk.text !== this.baseline; }

  get canSave() {
    return !this.machine && this.active && !this.conflict && !this.saving && !this.transition && !this.storageError;
  }

  save(cx) {
    if (!this.canSave) return;
    this.saving = true;
    this.saveError = null;
    const { text, base } = this.active;
    cx.notify();
    cx.spawn(async cx => {
      try {
        // Never pass null: this mod doesn't create or force-write files.
        await writeTextFile(this.path, text, base);
        if (this.closed) return;
        this.disk = available(text);
        this.baseline = text;
        this.active = this.activeForText();
        this.previous = [];
        if (this.previewKind?.startsWith("previous-")) this.setPreview(null);
        this.message = this.active ? "Saved earlier edits · newer changes are unsaved" : "Saved";
        this.queueDraft(cx);
      } catch (error) {
        this.saveError = `Save failed: ${errorText(error)}`;
        const disk = await readDisk(this.path, null);
        if (!this.closed) this.applyDisk(disk);
      } finally {
        this.saving = false;
        if (!this.closed) cx.notify();
      }
    });
  }

  startFromDisk(cx, discard) {
    if (this.closed || this.saving || this.transition || this.loading || this.storageError) return;
    this.confirm = false;
    this.transition = true;
    this.saveError = null;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const disk = await readDisk(this.path, null);
        if (this.closed) return;
        if (!discard && disk.text === null) { this.applyDisk(disk); return; }
        const active = this.active, previous = this.previous;
        const keep = discard ? [] : [...previous, ...(active ? [active.text] : [])];
        this.wanted = draftRecord(this.path, null, keep);
        const written = await this.flushDraft(cx);
        if (this.closed) return;
        if (!written || this.active !== active || this.previous !== previous) {
          if (this.active !== active || this.previous !== previous) {
            this.queueDraft(cx);
            this.saveError = "Text changed during reload; the editor was left untouched.";
          } else this.wanted = draftRecord(this.path, this.active, this.previous);
          return;
        }
        this.active = null;
        this.previous = keep;
        this.setPreview(null);
        this.useDisk(disk, discard ? "Draft discarded" : "Started from disk · previous draft kept");
      } finally { this.transition = false; if (!this.closed) cx.notify(); }
    });
  }

  focus(cx) {
    this.wantFocus = true;
    this.restoreFocus(cx);
  }

  restoreFocus() {
    if (!this.wantFocus || !this.editor || !this.ownsFocus()) return;
    this.wantFocus = false;
    this.editor.focus();
  }

  setPreview(kind) {
    if (kind === null) {
      this.preview?.release();
      this.preview = this.previewKind = null;
      return;
    }
    const text = kind === "disk" ? this.disk.text : this.previous[Number(kind.slice(9))];
    if (text == null) { this.setPreview(null); return; }
    this.previewKind = kind;
    if (this.preview) this.preview.set_value(text);
    else this.preview = editorState(this.path, text, true);
  }

  copy(text, cx) {
    try { cx.write_to_clipboard(text); this.message = "Copied to clipboard"; }
    catch (error) { this.saveError = `Cannot copy: ${errorText(error)}`; }
    cx.notify();
  }

  async close(cx) {
    this.closed = true;
    try {
      if (this.releaseDraft && this.persisted !== this.wanted && !await this.flushDraft(cx)) {
        console.error(`${this.path}: ${this.draftError}`);
        notify({ title: "Could not keep editor draft", body: `${this.path}: ${this.draftError}`, level: "error" });
      }
    } finally { this.releaseDraft?.(); }
  }

  render() {
    const t = theme(), busy = Boolean(this.saving || this.transition);
    const status = this.machine ? `Remote · read-only (${this.machine})`
      : this.saving ? "Saving…" : this.active ? "● Unsaved changes" : this.loading ? "Loading…" : "No unsaved changes";
    const root = v_flex().id("workspace-editor").size_full().min_h(0).gap(6).p(8).bg(t.background).text_color(t.foreground).text_size(12)
      .child(row().child(div().min_w(0).flex_1().truncate().font_semibold().child(this.path))
        .child(notice(status, this.active ? t.accent : t.muted))
        .when(!this.machine, el => el.child(action("save", "Save (⌘S)", (_e, cx) => this.save(cx), !this.canSave))));
    if (this.storageError) root.child(row().child(notice(this.storageError, t.blocked))
      .child(action("retry-draft-load", "Retry recovery", (_e, cx) => this.load(cx), this.loading)));
    if (this.draftWarning) root.child(notice(this.draftWarning, t.blocked));
    if (this.draftError) root.child(row().child(notice(this.draftError, t.blocked))
      .child(action("retry-draft-write", "Retry draft storage", (_e, cx) => cx.spawn(cx => this.flushDraft(cx)), busy)));
    if (this.saveError) root.child(notice(this.saveError, t.blocked));
    if (this.conflict) {
      root.child(notice(this.disk.error ? `${this.disk.error}. Your unsaved draft is still here.`
        : "File changed on disk. Save is blocked until you start from disk.", t.blocked));
      root.child(row()
        .child(action("view-disk", "View Disk", (_e, cx) => { this.setPreview("disk"); cx.notify(); }, this.disk.text === null))
        .child(action("start-disk", "Start from Disk", (_e, cx) => this.startFromDisk(cx, false), busy || this.disk.text === null)));
    } else if (this.disk?.error) root.child(notice(this.disk.error, t.blocked));
    if (this.previous.length) root.child(row().child(notice("Previous drafts kept locally:", t.muted))
      .children(this.previous.map((_text, index) => action(`previous-${index}`, `View ${index + 1}`, (_e, cx) => { this.setPreview(`previous-${index}`); cx.notify(); }))));
    if (this.active || this.previous.length) {
      root.child(row()
        .when(Boolean(this.active), el => el.child(action("copy-draft", "Copy Draft", (_e, cx) => this.copy(this.active.text, cx))))
        .when(!this.confirm, el => el.child(action("ask-discard", "Discard Drafts…", (_e, cx) => { this.confirm = true; cx.notify(); }, busy)))
        .when(this.confirm, el => el.child(notice("Discard all drafts for this file? This cannot be undone.", t.blocked))
          .child(action("cancel-discard", "Cancel", (_e, cx) => { this.confirm = false; cx.notify(); }))
          .child(action("confirm-discard", "Discard drafts", (_e, cx) => this.startFromDisk(cx, true), busy))));
    }
    if (this.message) root.child(notice(this.message, t.dim));
    if (this.editor) root.child(v_flex().id("editor-key-scope").flex_1().min_h(0).track_focus(this.keyFocus)
      .on_key_down((event, cx) => {
        if (!this.readonly && this.editorFocused && event.keystroke === "cmd-s") {
          cx.stop_propagation();
          if (!event.is_held) this.save(cx);
        }
      }).child(editorElement(this.editor)));
    if (this.preview) root.child(v_flex().id("editor-comparison").flex_1().min_h(0).border_t(1).border_color(t.border)
      .child(row().child(notice(this.previewKind === "disk" ? "Disk (read-only)" : "Previous draft (read-only)", t.foreground))
        .child(action("copy-comparison", "Copy", (_e, cx) => this.copy(this.previewKind === "disk" ? this.disk.text : this.previous[Number(this.previewKind.slice(9))], cx)))
        .child(action("close-comparison", "Hide", (_e, cx) => { this.setPreview(null); cx.notify(); })))
      .child(editorElement(this.preview)));
    return root;
  }
}

export class DraftRecovery {
  constructor({ overlay }, cx) {
    this.overlay = overlay;
    this.drafts = [];
    this.errors = [];
    if (!checking()) this.refresh(cx);
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async cx => {
      try {
        const { drafts, errors } = await listDrafts();
        this.drafts = drafts;
        this.errors = errors;
        if (this.selected) this.select(drafts.find(draft => draft.path === this.selected.path), this.index);
      } catch (error) { this.errors = [`Cannot list drafts: ${errorText(error)}`]; }
      finally { this.loading = false; cx.notify(); }
    });
  }

  select(draft, index = 0) {
    this.confirm = false;
    this.selected = draft;
    this.versions = draft ? [...(draft.active ? [{ name: "Unsaved draft", text: draft.active.text }] : []),
      ...draft.previous.map((text, index) => ({ name: `Previous draft ${index + 1}`, text }))] : [];
    this.index = Math.min(Math.max(index, 0), this.versions.length - 1);
    const version = this.versions[this.index];
    if (!version) { this.preview?.release(); this.preview = null; }
    else if (this.preview) this.preview.set_value(version.text);
    else this.preview = editorState(draft.path, version.text, true);
  }

  discard(cx) {
    const selected = this.selected;
    const release = claimDraft(selected.path);
    this.confirm = false;
    if (!release) {
      this.message = "This draft is open in an editor. Discard it there or close that tab first.";
      cx.notify();
      return;
    }
    this.deleting = true;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const { draft } = await readDraft(selected.path);
        if (draft?.revision !== selected.revision) {
          this.message = "Draft changed; review the current version before discarding.";
        } else {
          await writeDraft(selected.path, null);
          this.message = "Draft discarded";
          this.select(null);
        }
      } catch (error) { this.message = `Cannot discard draft: ${errorText(error)}`; }
      finally {
        release();
        this.deleting = false;
        this.refresh(cx);
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const root = v_flex().id("workspace-drafts").size_full().min_h(0).gap(8).p(12).bg(t.popover).text_color(t.foreground).text_size(12)
      .child(row().child(div().flex_1().text_size(15).font_semibold().child("Recover Draft"))
        .child(action("reload-drafts", "Refresh", (_e, cx) => this.refresh(cx), this.loading || this.deleting))
        .child(action("close-drafts", "Close", () => closeOverlay(this.overlay), this.deleting)))
      .child(notice("Local copies of unsaved text. Copy a draft even when its original file is gone.", t.muted));
    if (this.message) root.child(notice(this.message, t.accent));
    if (this.errors.length) root.child(div().h(Math.min(this.errors.length * 32, 80)).flex_none()
      .child(v_flex().id("draft-list-errors").h_full().overflow_y_scrollbar()
        .children(this.errors.map(error => notice(error, t.blocked)))));
    if (this.drafts.length === 0) return root.child(notice(this.loading ? "Loading drafts…" : "No drafts found", t.dim));
    root.child(div().h(Math.min(this.drafts.length * 32, 140)).flex_none()
      .child(v_flex().id("draft-list").h_full().gap(4).overflow_y_scrollbar()
        .children(this.drafts.map(draft => action(`draft-${draft.revision}`, draft.path, (_e, cx) => {
          this.select(draft); this.message = null; cx.notify();
        }, this.deleting).w_full().justify_start().truncate().selected(draft === this.selected)))));
    if (this.preview) {
      root.child(row().children(this.versions.map((version, index) => action(`draft-version-${index}`, version.name, (_e, cx) => {
        this.select(this.selected, index); cx.notify();
      }, this.deleting).selected(index === this.index))));
      root.child(row()
        .child(action("copy-recovered-draft", "Copy Draft", (_e, cx) => {
          try { cx.write_to_clipboard(this.versions[this.index].text); this.message = "Draft copied"; }
          catch (error) { this.message = `Cannot copy: ${errorText(error)}`; }
          cx.notify();
        }, this.deleting))
        .when(!this.confirm, el => el.child(action("discard-recovered", "Discard Drafts…", (_e, cx) => { this.confirm = true; cx.notify(); }, this.deleting || this.loading)))
        .when(this.confirm, el => el.child(notice("Discard all drafts for this file?", t.blocked))
          .child(action("cancel-draft-delete", "Cancel", (_e, cx) => { this.confirm = false; cx.notify(); }))
          .child(action("confirm-draft-delete", "Discard drafts", (_e, cx) => this.discard(cx), this.deleting || this.loading))));
      root.child(editorElement(this.preview));
    }
    return root;
  }
}
