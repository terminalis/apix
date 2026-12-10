import { addLayer, compound, deleteLayer, setLayerProp } from "../commands";
import { newLayer, type Layer } from "../doc";
import type { Editor } from "../editor";
import { button, el, twoTone } from "../ui/controls";
import { icons } from "../ui/icons";
import { defaultsTarget, layerTarget, textControls } from "../ui/vectorControls";
import { applyState, changeVector, defaultStyles, rendered, renderVector, stateOf, type TextContent, type Vector, type VectorState } from "../vector";
import { toScreen } from "../view";
import type { Tool, ToolEvent } from "./tool";

type TextVector = TextContent & Vector;

const PLACEHOLDER = "Your text";

export const newText = (): TextVector => ({
  kind: "text",
  text: PLACEHOLDER,
  font: "Arial",
  size: 64,
  color: "#ffffff",
  bold: false,
  italic: false,
  underline: false,
  caps: false,
  align: "left",
  lineHeight: 1.2,
  letterSpacing: 0,
  curve: 0,
  background: { on: false, color: "#000000", padding: 16 },
  w: 600,
  h: 0,
  rotation: 0,
  flipX: false,
  flipY: false,
  styles: defaultStyles(),
});

const nameFor = (text: string) => text.trim().split("\n")[0].slice(0, 40) || "Text";

export function outlineLayer(ctx: CanvasRenderingContext2D, editor: Editor, l: Layer) {
  const a = toScreen(editor.view, l.x, l.y);
  const b = toScreen(editor.view, l.x + l.canvas.width, l.y + l.canvas.height);
  ctx.lineWidth = 1;
  twoTone(ctx, () => ctx.strokeRect(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5, Math.round(b.x - a.x), Math.round(b.y - a.y)));
}

export function hitVector(editor: Editor, e: ToolEvent, kind: Vector["kind"]): Layer | null {
  const doc = editor.doc;
  if (!doc) return null;
  for (const l of [...doc.layers].reverse()) {
    if (!l.visible || l.vector?.kind !== kind) continue;
    if (e.x >= l.x && e.y >= l.y && e.x < l.x + l.canvas.width && e.y < l.y + l.canvas.height) return l;
  }
  return null;
}

export function textTool(editor: Editor): Tool {
  const defaults = { value: newText() };
  let editing: { layer: Layer; before: VectorState; name: string; created: boolean; panel: HTMLElement; input: HTMLTextAreaElement } | null = null;

  const activeText = () => (editor.layer?.vector?.kind === "text" ? editor.layer : null);

  function finish() {
    const s = editing;
    if (!s) return;
    editing = null;
    s.panel.remove();
    const doc = editor.doc;
    if (!doc || !doc.layers.includes(s.layer)) return;
    const text = s.input.value;
    if (!text.trim()) {
      applyState(s.layer, s.before);
      s.layer.name = s.name;
      editor.exec(deleteLayer(doc, s.layer));
      return;
    }
    const v = s.layer.vector as TextVector;
    if (v.text === (s.before.vector as TextVector).text) {
      editor.changed();
      return;
    }
    const after = stateOf(s.layer);
    const name = nameFor(text);
    editor.record(compound("Edit text", [changeVector("Edit text", s.layer, s.before, after), setLayerProp("Edit text", s.layer, "name", s.name, name)]));
  }

  function startEdit(layer: Layer, created: boolean) {
    const v = layer.vector as TextVector;
    const input = el("textarea", { value: v.text, spellcheck: false });
    const panel = el("div", { class: "text-editor" }, input, el("div", { class: "row end" }, el("span", { class: "hint" }, "Ctrl+Enter or Esc to finish"), button("Done", finish, "primary")));
    const s = { layer, before: stateOf(layer), name: layer.name, created, panel, input };
    editing = s;
    input.addEventListener("input", () => {
      applyState(layer, rendered(layer, { ...(layer.vector as TextVector), text: input.value }));
      layer.name = nameFor(input.value);
      editor.requestRender();
    });
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        finish();
      }
    });
    const ws = document.getElementById("workspace")!.getBoundingClientRect();
    const p = toScreen(editor.view, layer.x, layer.y + layer.canvas.height);
    panel.style.left = `${Math.min(ws.right - 360, Math.max(ws.left + 8, ws.left + p.x))}px`;
    panel.style.top = `${Math.min(ws.bottom - 150, Math.max(ws.top + 8, ws.top + p.y + 8))}px`;
    document.body.append(panel);
    input.focus();
    if (created) input.select();
    editor.changed();
  }

  return {
    id: "text",
    label: "Text",
    key: "t",
    icon: icons.text,
    cursor: "text",
    deactivate: finish,
    optionsKey: () => `${activeText()?.id ?? "none"}`,

    down(e) {
      if (editing) finish();
      const doc = editor.doc;
      if (!doc) return;
      const hit = hitVector(editor, e, "text");
      if (hit) {
        doc.activeId = hit.id;
        startEdit(hit, false);
        return;
      }
      const v = { ...defaults.value, text: PLACEHOLDER };
      const canvas = renderVector(v);
      const layer = newLayer(PLACEHOLDER, canvas, Math.round(e.x), Math.round(e.y - v.size * 0.8));
      layer.vector = v;
      const above = doc.layers.findIndex((l) => l.id === doc.activeId) + 1;
      editor.exec(addLayer("Add text", doc, layer, above));
      startEdit(layer, true);
    },

    overlay(ctx) {
      const l = activeText();
      if (l) outlineLayer(ctx, editor, l);
    },

    options() {
      const layer = activeText();
      const controls = layer ? textControls(layerTarget(editor, layer)) : textControls(defaultsTarget(defaults));
      const lead = layer
        ? button("Edit text", () => startEdit(layer, false))
        : el("span", { class: "hint" }, "Click the image to add text");
      return el("div", { class: "options" }, lead, ...controls);
    },
  };
}
