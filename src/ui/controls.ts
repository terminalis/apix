export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { class: cls, ...rest } = props;
  if (cls) node.className = cls;
  Object.assign(node, rest);
  node.append(...children);
  return node;
}

export function icon(svgPaths: string) {
  const span = el("span", { class: "icon" });
  span.innerHTML = `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${svgPaths}</svg>`;
  return span;
}

export function slider(label: string, min: number, max: number, get: () => number, set: (v: number) => void, unit = "", step = 1, commit?: () => void) {
  const attrs = { min: String(min), max: String(max), step: String(step), value: String(get()) };
  const range = el("input", { type: "range", ...attrs });
  const num = el("input", { type: "number", ...attrs, class: "num" });
  const decimals = (String(step).split(".")[1] ?? "").length;
  const snap = (v: number) => +(Math.round(v / step) * step).toFixed(decimals);
  const clamp = (v: number) => Math.min(max, Math.max(min, snap(v)));
  range.addEventListener("input", () => {
    set(clamp(+range.value));
    num.value = range.value;
  });
  num.addEventListener("input", () => {
    const v = +num.value;
    if (num.value !== "" && v >= min && v <= max) {
      set(snap(v));
      range.value = String(snap(v));
    }
  });
  num.addEventListener("change", () => {
    const v = clamp(num.value === "" ? min : +num.value);
    set(v);
    num.value = range.value = String(v);
    commit?.();
  });
  range.addEventListener("change", () => commit?.());
  const wrap = el("label", { class: "field" }, el("span", { class: "field-label" }, label), range, num, el("span", { class: "unit" }, unit));
  return { el: wrap, sync: () => (range.value = num.value = String(get())) };
}

export function button(label: string, onClick: () => void, cls = "") {
  const b = el("button", { type: "button", class: cls }, label);
  b.addEventListener("click", onClick);
  return b;
}

export function segmented<T extends string>(options: [T, string][], get: () => T, set: (v: T) => void) {
  const buttons = options.map(([value, label]) => {
    const b = el("button", { type: "button", class: value === get() ? "seg active" : "seg" }, label);
    b.addEventListener("click", () => {
      set(value);
      buttons.forEach((x, i) => x.classList.toggle("active", options[i][0] === value));
    });
    return b;
  });
  return el("div", { class: "segmented" }, ...buttons);
}

export function checkbox(label: string, get: () => boolean, set: (v: boolean) => void) {
  const input = el("input", { type: "checkbox", checked: get() });
  input.addEventListener("change", () => set(input.checked));
  return el("label", { class: "field" }, input, label);
}

export function popover(label: string, content: () => HTMLElement[]) {
  const b = el("button", { type: "button", class: "popover-btn" }, label, " ▾");
  let panel: HTMLElement | null = null;
  const close = () => {
    panel?.remove();
    panel = null;
    document.removeEventListener("pointerdown", outside, true);
  };
  const outside = (e: PointerEvent) => {
    if (panel && !panel.contains(e.target as Node) && e.target !== b) close();
  };
  b.addEventListener("click", () => {
    if (panel) return close();
    panel = el("div", { class: "popover" }, ...content());
    const r = b.getBoundingClientRect();
    panel.style.left = `${r.left}px`;
    panel.style.top = `${r.bottom + 4}px`;
    document.body.append(panel);
    document.addEventListener("pointerdown", outside, true);
  });
  return b;
}

export function toggle(label: string, title: string, get: () => boolean, set: (v: boolean) => void) {
  const b = el("button", { type: "button", class: get() ? "seg active" : "seg", title }, label);
  b.addEventListener("click", () => {
    set(!get());
    b.classList.toggle("active", get());
  });
  return b;
}

export function colorField(label: string, get: () => string, live: (v: string) => void, commit: () => void) {
  const input = el("input", { type: "color", value: get() });
  input.addEventListener("input", () => live(input.value));
  input.addEventListener("change", commit);
  return el("label", { class: "field" }, label, input);
}

export function twoTone(ctx: CanvasRenderingContext2D, stroke: () => void) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = "#000";
  stroke();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "#fff";
  stroke();
  ctx.restore();
}
