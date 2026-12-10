import type { Doc } from "../doc";
import { outputCanvas, saveBytes, scaledCopy, type SaveChoice, type SaveFormat } from "../project";
import { button, checkbox, el, slider } from "./controls";

const FORMATS: [SaveFormat, string, string][] = [
  ["jpg", "JPG", "Small files for photos and sharing"],
  ["png", "PNG", "Lossless, with transparency; for graphics and icons"],
  ["webp", "WebP", "Small files, with transparency"],
  ["pdf", "PDF", "One page, for printing and documents"],
  ["ora", "OpenRaster", "Layered project; reopens in Apix, Krita and GIMP"],
];

const QUALITY_PRESETS: [string, number][] = [
  ["Low", 50],
  ["Med", 70],
  ["High", 90],
];

const PREVIEW = 300;

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function saveDialog(doc: Doc, format: SaveFormat = "png"): Promise<SaveChoice | null> {
  return new Promise((resolve) => {
    const c: SaveChoice = { name: doc.name, format, quality: 90, transparent: true, width: doc.width, height: doc.height };

    const preview = el("canvas", { class: "save-preview" });
    const info = el("p", { class: "save-info" });
    const ext = el("span", { class: "save-ext" });
    const nameInput = el("input", { type: "text", value: c.name });
    nameInput.addEventListener("input", () => (c.name = nameInput.value.trim()));
    const cards = el("div", { class: "save-formats" });

    let pending = 0;
    let generation = 0;
    const refresh = () => {
      ext.textContent = `.${c.format}`;
      const shown = scaledCopy(outputCanvas(doc, c), PREVIEW);
      preview.width = shown.width;
      preview.height = shown.height;
      preview.getContext("2d")!.drawImage(shown, 0, 0);
      const dims = c.format === "pdf" || c.format === "ora" ? `${doc.width} × ${doc.height} px` : `${c.width} × ${c.height} px`;
      info.textContent = dims;
      window.clearTimeout(pending);
      if (c.format === "ora") return;
      const run = ++generation;
      info.textContent = `${dims} · calculating size…`;
      pending = window.setTimeout(async () => {
        const size = await saveBytes(doc, c).then((bytes) => formatSize(bytes.length), () => "size unavailable");
        if (run === generation) info.textContent = `${dims} · ${size}`;
      }, 250);
    };

    const sizeFields = () => {
      const w = el("input", { type: "number", min: "1", max: "16000", value: String(c.width), class: "num" });
      const h = el("input", { type: "number", min: "1", max: "16000", value: String(c.height), class: "num" });
      const link = (from: HTMLInputElement, to: HTMLInputElement, ratio: number, set: (a: number, b: number) => void) =>
        from.addEventListener("input", () => {
          const v = Math.round(+from.value);
          if (!(v >= 1 && v <= 16000)) return;
          const other = Math.max(1, Math.round(v * ratio));
          to.value = String(other);
          set(v, other);
          refresh();
        });
      link(w, h, doc.height / doc.width, (a, b) => ((c.width = a), (c.height = b)));
      link(h, w, doc.width / doc.height, (a, b) => ((c.height = a), (c.width = b)));
      const field = (label: string, input: HTMLInputElement) => el("label", { class: "field inline" }, label, input, "px");
      return [el("div", { class: "row" }, field("Width", w), field("Height", h))];
    };

    const qualityFields = () => {
      const presets = QUALITY_PRESETS.map(([label, value]) => {
        const b = button(label, () => {
          c.quality = value;
          q.sync();
          mark();
          refresh();
        }, "seg");
        return b;
      });
      const mark = () => presets.forEach((b, i) => b.classList.toggle("active", QUALITY_PRESETS[i][1] === c.quality));
      const q = slider("Quality", 1, 100, () => c.quality, (v) => {
        c.quality = v;
        mark();
      }, "%", 1, refresh);
      mark();
      return [q.el, el("div", { class: "segmented" }, ...presets)];
    };

    const options = (): HTMLElement[] => {
      const transparent = checkbox("Transparent", () => c.transparent, (v) => ((c.transparent = v), refresh()));
      transparent.classList.add("inline");
      if (c.format === "jpg") return [...qualityFields(), ...sizeFields()];
      if (c.format === "webp") return [...qualityFields(), transparent, ...sizeFields()];
      if (c.format === "png") return [transparent, ...sizeFields()];
      return [];
    };

    const renderCards = () => {
      cards.replaceChildren(
        ...FORMATS.map(([format, label, text]) => {
          const card = el("button", { type: "button", class: format === c.format ? "save-format active" : "save-format" }, el("strong", {}, label), el("span", {}, text));
          card.addEventListener("click", () => {
            c.format = format;
            renderCards();
            refresh();
          });
          const settings = format === c.format ? options() : [];
          return settings.length ? el("div", { class: "save-card" }, card, el("div", { class: "op-controls save-options" }, ...settings)) : card;
        }),
      );
    };

    const dialog = el("dialog", { class: "form-dialog save-dialog" });
    const finish = (result: SaveChoice | null) => {
      window.clearTimeout(pending);
      generation++;
      dialog.close();
      dialog.remove();
      resolve(result);
    };
    dialog.append(
      el("h2", {}, "Save"),
      el(
        "div",
        { class: "save-body" },
        el("div", { class: "save-side" }, preview, info),
        el("div", { class: "save-main" }, el("label", { class: "field save-name" }, el("span", { class: "field-label" }, "Name"), nameInput, ext), cards),
      ),
      el("div", { class: "row end" }, button("Cancel", () => finish(null)), button("Save", () => finish({ ...c, name: c.name || "Untitled" }), "primary")),
    );
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish(null);
    });
    renderCards();
    refresh();
    document.body.append(dialog);
    dialog.showModal();
  });
}

export function unsavedDialog(name: string): Promise<"save" | "discard" | "cancel"> {
  return new Promise((resolve) => {
    const dialog = el("dialog", { class: "form-dialog" });
    const finish = (answer: "save" | "discard" | "cancel") => {
      dialog.close();
      dialog.remove();
      resolve(answer);
    };
    dialog.append(
      el("h2", {}, "Unsaved changes"),
      el("p", { class: "dialog-text" }, `${name} has changes that are not saved as a project.`),
      el("div", { class: "row end" }, button("Cancel", () => finish("cancel")), button("Don't save", () => finish("discard")), button("Save…", () => finish("save"), "primary")),
    );
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish("cancel");
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}
