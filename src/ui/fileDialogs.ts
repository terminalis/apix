import { button, el } from "./controls";

type Preset = [name: string, width: number, height: number, note?: string];

export const NEW_PRESETS: [string, Preset[]][] = [
  ["Recommended", [
    ["Social Media Post", 1080, 1080], ["Social Media Story", 1080, 1920], ["Web med", 1600, 900], ["Thumb 720p", 1280, 720],
    ["Wide 1080p", 1920, 1080], ["Art grid", 1000, 1000], ["12 mpx 4:3", 4032, 3024], ["8 mpx 4:3", 3264, 2448],
  ]],
  ["Photo", [
    ["12 mpx 4:3", 4032, 3024], ["8 mpx 4:3", 3264, 2448], ["Landscape", 900, 600, "3x2 in"], ["Landscape", 1800, 1200, "6x4 in"],
    ["Landscape", 2100, 1500, "7x5 in"], ["Landscape", 3000, 2400, "10x8 in"], ["Portrait", 600, 900, "2x3 in"], ["Portrait", 1200, 1800, "4x6 in"],
    ["Portrait", 1500, 2100, "5x7 in"], ["Portrait", 2400, 3000, "8x10 in"],
  ]],
  ["Social", [
    ["Instagram Square", 1080, 1080], ["Instagram Post", 1080, 1350], ["Instagram Story", 1080, 1920], ["Facebook Post", 1200, 630],
    ["Facebook Story", 1080, 1920], ["Facebook Cover", 851, 315], ["Facebook Profile", 850, 850], ["Twitter Post", 1600, 900],
    ["Twitter Cover", 1500, 500], ["Twitter Profile", 400, 400], ["Youtube Profile", 800, 800], ["Youtube Thumbnail", 1280, 720],
    ["Youtube Channel Art", 2048, 1152], ["Pinterest Pin", 1000, 1500], ["Pinterest Square Pin", 1000, 1000], ["Pinterest Long Pin", 1000, 2100],
  ]],
  ["Web", [
    ["Web 1994", 800, 600], ["Web 2004", 1280, 720], ["Web 2012", 1366, 768], ["Web 2016", 1440, 900], ["Web 2020", 1920, 1200],
    ["Icon 16", 16, 16], ["Icon 32", 32, 32], ["Icon 64", 64, 64], ["Icon 512", 512, 512], ["Icon 1024", 1024, 1024],
  ]],
  ["Print", [
    ["Letter", 2400, 3300, "8 x 11 in"], ["Legal", 2400, 4200, "8 x 14 in"], ["Tabloid", 3300, 5100, "11 x 17 in"], ["A3", 3508, 4961, "297 x 420 mm"],
    ["A4", 2480, 3508, "210 x 297 mm"], ["A5", 1748, 2480, "148 x 210 mm"], ["A6", 1240, 1748, "105 x 148 mm"], ["Business Card", 1050, 600],
    ["Flyer", 1275, 1650, "4.25 x 5.5 in"], ["Flyer", 1650, 2550, "5.5 x 8.5 in"], ["Flyer", 2550, 3300, "8.5 x 11 in"], ["Brochure", 2550, 3300, "8.5 x 11 in"],
    ["Brochure", 2550, 4200, "8.5 x 14 in"], ["Brochure", 3300, 5100, "11 x 17 in"], ["Invitation", 384, 576, "4 x 6 in"], ["Invitation", 480, 672, "5 x 7 in"],
  ]],
  ["Video", [
    ["360p", 640, 360], ["480p", 854, 480], ["720p", 1280, 720], ["1080p HD", 1920, 1080], ["1440p 2K", 2560, 1440], ["4K UHD", 3840, 2160],
  ]],
];

export const MAX_SIDE = 8192;
const SHAPE = 40;

export interface NewDocument {
  name: string;
  width: number;
  height: number;
  background: string | null;
}

function modal(title: string, cls: string) {
  const dialog = el("dialog", { class: `form-dialog ${cls}` });
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.append(el("h2", {}, title));
  return { dialog, close };
}

export function newDocumentDialog(): Promise<NewDocument | null> {
  return new Promise((resolve) => {
    const { dialog, close } = modal("New image", "new-dialog");
    const finish = (result: NewDocument | null) => {
      close();
      resolve(result);
    };
    const name = el("input", { type: "text", value: "Untitled" });
    const width = el("input", { type: "number", min: "1", max: String(MAX_SIDE), value: "1920", class: "num" });
    const height = el("input", { type: "number", min: "1", max: String(MAX_SIDE), value: "1080", class: "num" });
    const hasBackground = el("input", { type: "checkbox" });
    const color = el("input", { type: "color", value: "#ffffff", disabled: true });
    hasBackground.addEventListener("change", () => (color.disabled = !hasBackground.checked));

    const grid = el("div", { class: "preset-cards" });
    const tabs = el("div", { class: "preset-tabs" });
    const showTab = (index: number) => {
      tabs.querySelectorAll("button").forEach((b, i) => b.classList.toggle("active", i === index));
      grid.replaceChildren(
        ...NEW_PRESETS[index][1].map(([label, w, h, note]) => {
          const s = SHAPE / Math.max(w, h);
          const shape = el("span", { class: "preset-shape" });
          shape.style.width = `${Math.max(4, Math.round(w * s))}px`;
          shape.style.height = `${Math.max(4, Math.round(h * s))}px`;
          const card = el("button", { type: "button", class: "preset-card" }, el("span", { class: "preset-frame" }, shape), el("strong", {}, label), el("span", {}, note ? `${note} · ${w}×${h} px` : `${w}×${h} px`));
          card.addEventListener("click", () => {
            width.value = String(w);
            height.value = String(h);
            grid.querySelectorAll(".preset-card").forEach((c) => c.classList.toggle("active", c === card));
          });
          return card;
        }),
      );
    };
    NEW_PRESETS.forEach(([label], i) => tabs.append(button(label, () => showTab(i), "preset-tab")));
    showTab(0);

    const field = (label: string, control: HTMLElement, unit = "") => el("label", { class: "field" }, el("span", { class: "field-label" }, label), control, unit);
    const size = (input: HTMLInputElement) => Math.min(MAX_SIDE, Math.max(1, Math.round(+input.value) || 1));
    dialog.append(
      tabs,
      el(
        "div",
        { class: "new-body" },
        grid,
        el(
          "div",
          { class: "new-fields" },
          field("Name", name),
          field("Width", width, "px"),
          field("Height", height, "px"),
          el("p", { class: "dialog-text" }, `Max ${MAX_SIDE} × ${MAX_SIDE} px`),
          el("label", { class: "field inline" }, hasBackground, "Background", color),
        ),
      ),
      el(
        "div",
        { class: "row end" },
        button("Cancel", () => finish(null)),
        button(
          "Create",
          () => finish({ name: name.value.trim() || "Untitled", width: size(width), height: size(height), background: hasBackground.checked ? color.value : null }),
          "primary",
        ),
      ),
    );
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish(null);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export function urlDialog(): Promise<string | null> {
  return new Promise((resolve) => {
    const { dialog, close } = modal("Open image URL", "url-dialog");
    const input = el("input", { type: "url", placeholder: "https://example.com/this-image.jpg" });
    const finish = (result: string | null) => {
      close();
      resolve(result);
    };
    const load = button("Load", () => finish(input.value.trim()), "primary");
    load.disabled = true;
    input.addEventListener("input", () => (load.disabled = !/^https?:\/\/\S+$/i.test(input.value.trim())));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !load.disabled) finish(input.value.trim());
    });
    dialog.append(el("label", { class: "field url-field" }, el("span", { class: "field-label" }, "Image URL"), input), el("div", { class: "row end" }, button("Cancel", () => finish(null)), load));
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish(null);
    });
    document.body.append(dialog);
    dialog.showModal();
    input.focus();
  });
}
