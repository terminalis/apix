import type { Menu } from "../actions";
import type { Tool } from "../tools/tool";
import { button, el } from "./controls";

const OTHER: [string, string][] = [
  ["Pan", "Space"],
  ["Brush size down / up", "[  ]"],
  ["Swap colors", "X"],
  ["Redo", "Ctrl+Y"],
];

export function shortcutsDialog(menus: Menu[], tools: Tool[]) {
  const section = (title: string, rows: [string, string][]) =>
    rows.length === 0
      ? []
      : [el("h3", {}, title), el("dl", { class: "shortcut-list" }, ...rows.flatMap(([label, keys]) => [el("dt", {}, label), el("dd", {}, keys)]))];
  const toolRows = tools.filter((t) => t.key).map((t): [string, string] => [t.label, t.key.toUpperCase()]);
  const menuSections = menus.flatMap((m) =>
    section(m.label, m.items.flatMap((i): [string, string][] => (i !== "-" && i.keys ? [[i.label.replace(/…$/, ""), i.keys]] : []))),
  );
  const dialog = el("dialog", { class: "shortcuts-dialog" });
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.append(
    el("h2", {}, "Keyboard shortcuts"),
    el("div", { class: "shortcut-sections" }, ...section("Tools", toolRows), ...menuSections, ...section("Other", OTHER)),
    el("div", { class: "row end" }, button("Close", close, "primary")),
  );
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  document.body.append(dialog);
  dialog.showModal();
}
