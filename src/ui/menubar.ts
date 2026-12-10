import type { Menu } from "../actions";
import { el } from "./controls";

export function mountMenubar(root: HTMLElement, menus: Menu[]) {
  let openIndex = -1;
  const tops: HTMLButtonElement[] = [];
  const panel = el("div", { class: "menu-panel", hidden: true });

  function close() {
    openIndex = -1;
    panel.hidden = true;
    tops.forEach((t) => t.classList.remove("open"));
  }

  function show(i: number) {
    openIndex = i;
    tops.forEach((t, j) => t.classList.toggle("open", j === i));
    panel.replaceChildren(
      ...menus[i].items.map((item) => {
        if (item === "-") return el("div", { class: "menu-sep" });
        const enabled = item.enabled();
        const row = el("button", { type: "button", class: "menu-item", disabled: !enabled }, el("span", {}, item.label), el("span", { class: "keys" }, item.keys ?? ""));
        row.addEventListener("click", () => {
          close();
          item.run();
        });
        return row;
      }),
    );
    const r = tops[i].getBoundingClientRect();
    panel.style.left = `${r.left}px`;
    panel.style.top = `${r.bottom}px`;
    panel.hidden = false;
  }

  menus.forEach((menu, i) => {
    const top = el("button", { type: "button", class: "menu-top" }, menu.label);
    top.addEventListener("mousedown", (e) => {
      e.preventDefault();
      if (openIndex === i) close();
      else show(i);
    });
    top.addEventListener("mouseenter", () => {
      if (openIndex !== -1 && openIndex !== i) show(i);
    });
    tops.push(top);
  });

  root.append(...tops);
  document.body.append(panel);
  document.addEventListener("mousedown", (e) => {
    if (openIndex !== -1 && !root.contains(e.target as Node) && !panel.contains(e.target as Node)) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && openIndex !== -1) close();
  });
}
