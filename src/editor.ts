import { changeSelection } from "./commands";
import type { Preview } from "./compose";
import { activeLayer, type Doc } from "./doc";
import { combine, makeSelection, type SelectMode } from "./selection";
import { History, type Command } from "./history";
import type { Tool } from "./tools/tool";
import { fit, type View } from "./view";

const FIT_MARGIN = 32;

export class Editor {
  doc: Doc | null = null;
  history = new History("New");
  view: View = { zoom: 1, panX: 0, panY: 0 };
  viewport = { w: 0, h: 0 };
  tools: Tool[] = [];
  tool!: Tool;
  primary = "#000000";
  secondary = "#ffffff";
  preview: Preview | null = null;
  pointer: { x: number; y: number } | null = null;
  maskTarget = false;
  selectionOffset = { dx: 0, dy: 0 };
  message = "";
  private changeListeners = new Set<() => void>();
  private renderListeners = new Set<() => void>();
  private messageTimer = 0;
  private saved: Command | null = null;

  onChange(fn: () => void) {
    this.changeListeners.add(fn);
  }

  onRender(fn: () => void) {
    this.renderListeners.add(fn);
  }

  changed() {
    for (const fn of this.changeListeners) fn();
    this.requestRender();
  }

  requestRender() {
    for (const fn of this.renderListeners) fn();
  }

  get layer() {
    return this.doc ? activeLayer(this.doc) : null;
  }

  pixelLayer(what: string) {
    const layer = this.layer;
    if (layer?.vector) {
      this.notify(`${what} works on image layers. Rasterize the ${layer.vector.kind} layer first (Layer → Rasterize layer).`);
      return null;
    }
    return layer;
  }

  get editingMask() {
    return this.maskTarget && !!this.layer?.mask;
  }

  get dirty() {
    return this.doc !== null && this.history.current !== this.saved;
  }

  markSaved() {
    this.saved = this.history.current;
    this.changed();
  }

  close() {
    this.doc = null;
    this.history = new History("New");
    this.saved = null;
    this.preview = null;
    this.tool.activate?.();
    this.changed();
  }

  load(doc: Doc, baseLabel: string) {
    this.doc = doc;
    this.history = new History(baseLabel);
    this.saved = null;
    let size = { w: doc.width, h: doc.height };
    this.history.onChange = () => {
      if (doc.width !== size.w || doc.height !== size.h) {
        size = { w: doc.width, h: doc.height };
        this.fitView();
      }
      this.changed();
    };
    this.preview = null;
    this.fitView();
    this.tool.activate?.();
    this.changed();
  }

  exec(cmd: Command) {
    this.history.exec(cmd);
  }

  record(cmd: Command) {
    this.history.record(cmd);
  }

  setSelection(label: string, mask: Uint8Array | null) {
    const doc = this.doc;
    if (!doc) return;
    const after = mask ? makeSelection(mask, doc.width, doc.height) : null;
    if (!after && !doc.selection) return;
    this.exec(changeSelection(label, doc, doc.selection, after));
  }

  select(label: string, shape: Uint8Array, mode: SelectMode) {
    this.setSelection(label, combine(this.doc?.selection?.mask ?? null, shape, mode));
  }

  setTool(tool: Tool) {
    if (tool === this.tool) return;
    this.tool?.deactivate?.();
    this.tool = tool;
    tool.activate?.();
    this.changed();
  }

  setView(view: View) {
    this.view = view;
    this.requestRender();
  }

  fitView(upscale = false) {
    if (!this.doc) return;
    this.setView(fit(this.doc.width, this.doc.height, this.viewport.w, this.viewport.h, FIT_MARGIN, upscale));
  }

  notify(message: string) {
    this.message = message;
    window.clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => {
      this.message = "";
      this.requestRender();
    }, 4000);
    this.requestRender();
  }
}
