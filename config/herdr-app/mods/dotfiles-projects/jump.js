import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { checking, closeOverlay, machines, run, theme } from "herdr";
import { basename, checkoutKeys, containingCheckout, locationKey, locations, openCheckout, probeCheckouts, projectName, spaceLocations } from "./checkouts.js";

function worktreesByMachine(cache) {
  const projects = new Map(), byMachine = new Map();
  for (const { info } of cache.values()) if (info) projects.set(info.project, info.worktrees);
  for (const [key, trees] of projects) {
    const [machine, primary] = JSON.parse(key);
    if (!byMachine.has(machine)) byMachine.set(machine, []);
    const all = byMachine.get(machine);
    for (const tree of trees) {
      if (!tree.hidden) all.push({ ...tree, project: projectName(primary) });
    }
  }
  return byMachine;
}

function candidates(trees, searching) {
  const { entries, tabFolders } = spaceLocations();
  const tabs = [], open = [];
  for (const [spaceIndex, { space, key }] of entries.entries()) {
    const machine = space.machine ?? null;
    const folder = key ? JSON.parse(key)[1] : "";
    const roots = trees.get(machine) ?? [];
    const context = (path, branch) => {
      const tree = path ? containingCheckout(path, roots) : null;
      return [tree?.project, tree?.branch ?? branch];
    };
    open.push({ id: `space:${space.id}`, target: space.id, kind: "Space", title: space.name,
      ordinal: `Space ${spaceIndex + 1}`, machine, folder, context: context(folder, space.branch) });
    if (!searching && !space.active) continue;
    for (const tab of space.tabs) {
      const cwd = tabFolders.get(tab.id) || folder;
      tabs.push({ id: `tab:${tab.id}`, target: tab.id, kind: "Tab", title: tab.name,
        ordinal: `Space ${spaceIndex + 1}, tab ${tab.index}`, machine, folder, context: [space.name, ...context(cwd, cwd === folder ? space.branch : null)] });
    }
  }
  const rows = [...tabs, ...open];
  if (searching) {
    for (const [machine, roots] of trees) {
      for (const tree of roots) rows.push({ id: `worktree:${locationKey(machine, tree.path)}`, kind: "Worktree",
        title: tree.branch, machine, folder: tree.path, context: [tree.project] });
    }
  }
  return rows;
}

function match(row, query, terms) {
  const fields = [row.title, ...row.context, row.machine, row.folder, row.folder && basename(row.folder)]
    .filter(Boolean).map(field => field.toLowerCase());
  if (fields[0] === query) return Infinity;
  let weakest = 3, total = 0;
  for (const term of terms) {
    let best = 0;
    for (const text of fields) {
      if (text === term) { best = 3; break; }
      if (text.startsWith(term)) best = Math.max(best, 2);
      else if (text.includes(term)) best = Math.max(best, 1);
    }
    if (!best) return 0;
    weakest = Math.min(weakest, best);
    total += best;
  }
  return weakest * (3 * terms.length) + total;
}

function results(trees, input) {
  const query = input.trim().toLowerCase();
  let rows = candidates(trees, !!query);
  if (query) {
    const terms = query.split(/\s+/);
    rows = rows.map(row => ({ row, score: match(row, query, terms) })).filter(({ score }) => score)
      .sort((a, b) => b.score - a.score).map(({ row }) => row);
  }
  const counts = new Map(), places = new Map();
  for (const row of rows) {
    row.detail = [...new Set(row.context.filter(value => value && value !== row.title))];
    if (row.machine) row.detail.push(row.machine);
    row.label = JSON.stringify([row.kind, row.title, row.detail]);
    counts.set(row.label, (counts.get(row.label) ?? 0) + 1);
    const place = locationKey(row.label, row.folder);
    places.set(place, (places.get(place) ?? 0) + 1);
  }
  for (const row of rows) {
    if (counts.get(row.label) === 1) continue;
    if (!row.machine) row.detail.push("This computer");
    if (row.folder) row.detail.push(row.folder);
    if (row.ordinal && places.get(locationKey(row.label, row.folder)) > 1) row.detail.push(row.ordinal);
  }
  return rows;
}

const ICONS = { Tab: "terminal", Space: "folder", Worktree: "branch" };

export class JumpPalette {
  constructor(overlay, cx) {
    this.overlay = overlay;
    this.cache = new Map();
    this.trees = new Map();
    this.loading = 0;
    this.query = "";
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Search worktrees, spaces and tabs…" });
    this.input.on("change", (_event, cx) => {
      this.query = this.input.value();
      this.selected = null;
      cx.notify();
    });
    this.input.on("submit", () => {
      const rows = results(this.trees, this.query);
      this.go(this.selected == null ? rows[0] : rows.find(row => row.id === this.selected));
    });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    if (!checking()) {
      this.discover(cx);
      cx.timer.every(1000, cx => this.discover(cx));
    }
  }

  discover(cx) {
    if (this.loading) return;
    const keys = checkoutKeys(locations());
    let removed = false;
    for (const key of this.cache.keys()) if (!keys.has(key)) removed = this.cache.delete(key) || removed;
    if (removed) this.trees = worktreesByMachine(this.cache);
    const pending = [...keys].filter(key => !this.cache.has(key));
    this.loading = pending.length;
    if (removed || this.loading) cx.notify();
    if (!pending.length) return;
    cx.spawn(async cx => {
      await probeCheckouts(pending, (key, info, failed) => {
        this.cache.set(key, { info, failed });
        if (info) this.trees = worktreesByMachine(this.cache);
        this.loading--;
        cx.notify();
      });
    });
  }

  go(row) {
    if (!row) return;
    closeOverlay(this.overlay);
    if (row.kind === "Tab") run("tab.select", { id: row.target });
    else if (row.kind === "Space") run("space.select", { id: row.target });
    else openCheckout(row.machine, row.folder, this.trees.get(row.machine) ?? [], this.cache);
  }

  row(row, selected, t) {
    const detail = row.detail.join(" · ");
    return h_flex().id(row.id).h(42).flex_none().px(10).gap(10).items_center().rounded(6)
      .cursor_pointer().when(selected, el => el.bg(t.selected)).hover(style => style.bg(t.hover))
      .tooltip([row.title, detail, row.folder].filter(Boolean).join("\n"))
      .on_click(() => this.go(row))
      .child(svg(`mods/workspace-chrome/${ICONS[row.kind]}.svg`).size(14).flex_none().text_color(t.muted))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_color(t.foreground).child(row.title))
        .when(!!detail, el => el.child(div().truncate().text_size(11).text_color(t.muted).child(detail))))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(row.kind));
  }

  render() {
    const t = theme(), rows = results(this.trees, this.query);
    const index = Math.max(0, rows.findIndex(row => row.id === this.selected));
    const selected = rows[index]?.id;
    if (selected !== this.selected || index !== this.index) {
      this.selected = selected;
      this.index = index;
      if (selected) this.scroll.scroll_to_item(index);
    }
    const cores = machines();
    const loading = this.loading || cores.some(machine => machine.layout === "loading");
    const failures = new Set(cores.filter(machine => machine.layout === "unavailable").map(machine => machine.name));
    for (const [key, entry] of this.cache) if (entry.failed) failures.add(JSON.parse(key)[0]);
    const unavailable = [...failures].map(machine => machine ?? "this computer").join(", ");
    return v_flex().id("dotfiles-jump").track_focus(this.handle).w_full().min_h(0).p(12).gap(8).bg(t.popover).text_size(13)
      .on_key_down((event, cx) => {
        if (event.key !== "down" && event.key !== "up") return;
        const next = Math.max(0, Math.min(rows.length - 1, index + (event.key === "down" ? 1 : -1)));
        this.selected = rows[next]?.id;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(8).border_1().border_color(t.accent).bg(t.background)
        .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.muted))
        .child(Input.new(this.input).flex_1().h_full().text_color(t.foreground))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .when(!!rows.length, el => el.child(div().h(Math.min(rows.length * 42, 336)).min_h(0)
        .child(v_flex().id("jump-results").h_full().overflow_y_scrollbar().track_scroll(this.scroll)
          .children(rows.map(row => this.row(row, row.id === selected, t))))))
      .when(!rows.length && !loading && !unavailable, el => el.child(div().px(10).py(8).text_color(t.muted)
        .child(this.query.trim() ? "No matching worktrees, spaces or tabs." : "No open spaces or tabs.")))
      .when(!!loading, el => el.child(div().px(10).text_size(11).text_color(t.muted).child("Loading worktrees…")))
      .when(!!unavailable, el => el.child(div().px(10).text_size(11).text_color(t.muted).child(`Some worktrees could not be loaded on ${unavailable}.`)));
  }
}
