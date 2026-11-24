import { View, div } from "gpui-kit";
import { checking, nextCommand, props } from "herdr";
import { FilesPanel } from "./files.js";
import { EditorTab, DraftRecovery } from "./editor.js";
import { ChangesPanel } from "./changes.js";
import { DiffTab } from "./diff.js";
import { tabHasFocus, tabVisible } from "./tabs.js";

export default class Workspace extends View {
  init(_props, cx) {
    const config = props();
    if (config?.overlay) this.view = new DraftRecovery(config, cx);
    else if (config?.view === "files") this.view = new FilesPanel(config, cx);
    else if (config?.view === "changes") this.view = new ChangesPanel(config, cx);
    else if (config?.view === "editor" || config?.view === "diff") {
      const Document = config.view === "editor" ? EditorTab : DiffTab;
      this.view = new Document({ ...config, isVisible: () => tabVisible(config), ownsFocus: () => tabHasFocus(config) }, cx);
    }
    if (!checking() && this.view?.focus) cx.spawn(async cx => {
      for (;;) if (await nextCommand() === "focus") this.view.focus(cx);
    });
  }

  render(cx) { return this.view?.render(cx) ?? div(); }
  close(cx) { return this.view?.close?.(cx); }
}
