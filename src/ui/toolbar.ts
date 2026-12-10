import type { Editor } from "../editor";
import { el, icon } from "./controls";
import { icons } from "./icons";

export function swapColors(editor: Editor) {
  [editor.primary, editor.secondary] = [editor.secondary, editor.primary];
  editor.changed();
}

export function mountToolbar(root: HTMLElement, editor: Editor) {
  const buttons = editor.tools.map((tool) => {
    const b = el("button", { type: "button", class: "tool", title: tool.key ? `${tool.label} (${tool.key.toUpperCase()})` : `${tool.label} (hold Space)` }, icon(tool.icon));
    b.addEventListener("click", () => editor.setTool(tool));
    return b;
  });

  const swatch = (which: "primary" | "secondary") => {
    const input = el("input", { type: "color", class: `swatch ${which}`, title: which === "primary" ? "Primary color" : "Secondary color" });
    input.addEventListener("input", () => {
      editor[which] = input.value;
      editor.changed();
    });
    return input;
  };
  const primary = swatch("primary");
  const secondary = swatch("secondary");
  const swap = el("button", { type: "button", class: "swap", title: "Swap colors (X)" }, icon(icons.swap));
  swap.addEventListener("click", () => swapColors(editor));

  root.append(...buttons, el("div", { class: "colors" }, secondary, primary, swap));

  editor.onChange(() => {
    buttons.forEach((b, i) => b.classList.toggle("active", editor.tools[i] === editor.tool));
    primary.value = editor.primary;
    secondary.value = editor.secondary;
  });
}

export function mountOptionsbar(root: HTMLElement, editor: Editor) {
  let shown: unknown = null;
  let shownKey = "";
  editor.onChange(() => {
    const key = editor.tool.optionsKey?.() ?? "";
    if (shown === editor.tool && shownKey === key) return;
    shown = editor.tool;
    shownKey = key;
    root.replaceChildren(el("span", { class: "tool-name" }, editor.tool.label), ...(editor.tool.options ? [editor.tool.options()] : []));
  });
}
