import { getCurrentWindow } from "@tauri-apps/api/window";
import { addLayer, deleteLayer, reorderLayer } from "./commands";
import { context, createCanvas, newLayer } from "./doc";
import type { Editor } from "./editor";
import { clear, copy, cut, fill, flipLayer, hasFreshClip, pasteInternal, rotateLayer, stroke } from "./edit";
import { canvasSize, changeBackground, cropToSelection, flipImage, resizeImage, rotateImage, trim } from "./image";
import { canMergeDown, duplicate, flattenImage, mergeDown, mergeVisible } from "./layers";
import { addMask, applyMask, extractMask, invertLayerMask, maskToSelection, removeMask, selectionToMask } from "./masks";
import { closeDocument, importBlob, openImage, openUrl, printImage, quickExportImage, quickExportLayer, saveDocument } from "./io";
import { color, range, select, type Op } from "./ops/types";
import { cropMask, decode, encode, invertMask } from "./selection";
import { changeVector, stateOf } from "./vector";
import { formDialog } from "./ui/formDialog";
import { canvasSizeDialog, imageSizeDialog } from "./ui/sizeDialogs";
import { cover, nextZoom, zoomAt } from "./view";
import { autoMask, extractLayers, generativeExpand, providerOrSetup, selectSubject, smartResize, superScale } from "./aiFeatures";
import { expandDialog, generativeFillDialog, smartResizeDialog, superScaleDialog } from "./ui/aiDialogs";
import { preferencesDialog } from "./ui/preferences";
import type { Dock } from "./ui/dock";

export interface Action {
  label: string;
  keys?: string;
  native?: boolean;
  run: () => void;
  enabled: () => boolean;
}

export type Menu = { label: string; items: (Action | "-")[] };

export function buildActions(editor: Editor, dock: Dock, showNewDialog: () => void, startTransform: (mode: "free" | "distort") => void) {
  const always = () => true;
  const hasDoc = () => editor.doc !== null;
  const hasSelection = () => !!editor.doc?.selection;
  const hasLayer = () => editor.layer !== null;
  const hasMask = () => !!editor.layer?.mask;
  const guard = (task: Promise<unknown>) =>
    task.catch((err) => editor.notify(`Error: ${err instanceof Error ? err.message : String(err)}`));

  const zoomCentered = (zoom: number) =>
    editor.setView(zoomAt(editor.view, zoom, editor.viewport.w / 2, editor.viewport.h / 2));

  const target = (delta: 1 | -1) => {
    const doc = editor.doc;
    const layer = editor.layer;
    if (!doc || !layer) return null;
    const to = doc.layers.indexOf(layer) + delta;
    return to >= 0 && to < doc.layers.length ? { doc, layer, to } : null;
  };

  const reorder = (delta: 1 | -1) => () => {
    const t = target(delta);
    if (t) editor.exec(reorderLayer(t.doc, t.layer, t.to));
  };

  return {
    newDoc: { label: "New…", keys: "Ctrl+N", run: showNewDialog, enabled: always },
    open: { label: "Open…", keys: "Ctrl+O", run: () => guard(openImage(editor, false)), enabled: always },
    openLayer: { label: "Open as layer…", keys: "Ctrl+Shift+O", run: () => guard(openImage(editor, true)), enabled: hasDoc },
    openUrl: { label: "Open image URL…", run: () => guard(openUrl(editor, false)), enabled: always },
    layerFromUrl: { label: "Add URL as layer…", run: () => guard(openUrl(editor, true)), enabled: hasDoc },
    save: { label: "Save…", keys: "Ctrl+S", run: () => guard(saveDocument(editor)), enabled: hasDoc },
    print: { label: "Print…", keys: "Ctrl+P", run: () => guard(printImage(editor)), enabled: hasDoc },
    exportImage: { label: "Quick export image as PNG…", run: () => guard(quickExportImage(editor)), enabled: hasDoc },
    exportLayer: { label: "Quick export layer as PNG…", run: () => guard(quickExportLayer(editor)), enabled: hasLayer },
    close: { label: "Close", keys: "Ctrl+Q", run: () => guard(closeDocument(editor)), enabled: hasDoc },
    undo: { label: "Undo", keys: "Ctrl+Z", run: () => editor.history.undo(), enabled: () => hasDoc() && editor.history.canUndo },
    redo: { label: "Redo", keys: "Ctrl+Shift+Z", run: () => editor.history.redo(), enabled: () => hasDoc() && editor.history.canRedo },
    newLayer: {
      label: "New layer",
      keys: "Ctrl+Shift+N",
      enabled: hasDoc,
      run: () => {
        const doc = editor.doc;
        if (!doc) return;
        const layer = newLayer(`Layer ${doc.layers.length + 1}`, createCanvas(doc.width, doc.height));
        const above = doc.layers.findIndex((l) => l.id === doc.activeId) + 1;
        editor.exec(addLayer("New layer", doc, layer, above));
      },
    },
    deleteLayer: {
      label: "Delete layer",
      enabled: () => (editor.doc?.layers.length ?? 0) > 1,
      run: () => {
        const doc = editor.doc;
        const layer = editor.layer;
        if (doc && layer && doc.layers.length > 1) editor.exec(deleteLayer(doc, layer));
      },
    },
    duplicate: { label: "Duplicate layer", keys: "Ctrl+J", enabled: hasLayer, run: () => duplicate(editor) },
    mergeDown: { label: "Merge down", keys: "Ctrl+E", enabled: () => canMergeDown(editor), run: () => mergeDown(editor) },
    mergeVisible: { label: "Merge visible", keys: "Ctrl+Shift+E", enabled: () => (editor.doc?.layers.filter((l) => l.visible).length ?? 0) > 1, run: () => mergeVisible(editor) },
    flatten: { label: "Flatten image", enabled: hasDoc, run: () => flattenImage(editor) },
    rasterize: {
      label: "Rasterize layer",
      enabled: () => !!editor.layer?.vector,
      run: () => {
        const layer = editor.layer;
        if (layer?.vector) editor.exec(changeVector("Rasterize layer", layer, stateOf(layer), { ...stateOf(layer), vector: null }));
      },
    },
    addMask: { label: "Add mask", enabled: () => !!editor.layer && !editor.layer.mask, run: () => addMask(editor) },
    applyMask: { label: "Apply mask", enabled: hasMask, run: () => applyMask(editor) },
    removeMask: { label: "Remove mask", enabled: hasMask, run: () => removeMask(editor) },
    invertMask: { label: "Invert mask", enabled: hasMask, run: () => invertLayerMask(editor) },
    extractMask: { label: "Extract mask as layer", enabled: hasMask, run: () => extractMask(editor) },
    maskToSelection: { label: "Convert mask to selection", enabled: hasMask, run: () => maskToSelection(editor) },
    selectionToMask: { label: "Convert to mask", enabled: () => hasSelection() && hasLayer(), run: () => selectionToMask(editor) },
    layerUp: { label: "Move layer up", keys: "Ctrl+]", run: reorder(1), enabled: () => target(1) !== null },
    layerDown: { label: "Move layer down", keys: "Ctrl+[", run: reorder(-1), enabled: () => target(-1) !== null },
    cut: { label: "Cut", keys: "Ctrl+X", enabled: hasSelection, run: () => cut(editor) },
    copy: { label: "Copy", keys: "Ctrl+C", enabled: hasLayer, run: () => copy(editor) },
    paste: {
      label: "Paste",
      keys: "Ctrl+V",
      native: true,
      enabled: hasDoc,
      run: () => {
        if (hasFreshClip()) return pasteInternal(editor);
        navigator.clipboard
          .read()
          .then(async (items) => {
            for (const item of items) {
              const type = item.types.find((t) => t.startsWith("image/"));
              if (type) return importBlob(editor, await item.getType(type), "Pasted image", true);
            }
            editor.notify("The clipboard has no image.");
          })
          .catch(() => editor.notify("Press Ctrl+V to paste an image from another app."));
      },
    },
    clear: { label: "Clear", keys: "Delete", enabled: hasSelection, run: () => clear(editor) },
    fill: {
      label: "Fill…",
      keys: "Shift+F5",
      enabled: hasLayer,
      run: async () => {
        const v = await formDialog("Fill", [color("color", "Color", "#000000"), range("opacity", "Opacity", 1, 100, 100, "%")], { color: editor.primary });
        if (v) fill(editor, v.color, v.opacity);
      },
    },
    stroke: {
      label: "Stroke…",
      enabled: () => hasSelection() && hasLayer(),
      run: async () => {
        const v = await formDialog(
          "Stroke",
          [
            color("color", "Color", "#000000"),
            range("width", "Width", 1, 250, 4, "px"),
            select("position", "Position", [["inside", "Inside"], ["center", "Center"], ["outside", "Outside"]], "center"),
          ],
          { color: editor.primary },
        );
        if (v) stroke(editor, v.color, v.width, v.position);
      },
    },
    freeTransform: { label: "Free transform", keys: "Ctrl+T", enabled: hasLayer, run: () => startTransform("free") },
    freeDistort: { label: "Free distort", keys: "Ctrl+K", enabled: hasLayer, run: () => startTransform("distort") },
    rotateLayerLeft: { label: "Rotate layer left", enabled: hasLayer, run: () => rotateLayer(editor, "ccw") },
    rotateLayerRight: { label: "Rotate layer right", enabled: hasLayer, run: () => rotateLayer(editor, "cw") },
    flipLayerH: { label: "Flip layer horizontal", enabled: hasLayer, run: () => flipLayer(editor, "h") },
    flipLayerV: { label: "Flip layer vertical", enabled: hasLayer, run: () => flipLayer(editor, "v") },
    imageSize: {
      label: "Image size…",
      keys: "Ctrl+Alt+I",
      enabled: hasDoc,
      run: async () => {
        const doc = editor.doc;
        if (!doc) return;
        const v = await imageSizeDialog(doc.width, doc.height);
        if (v) resizeImage(editor, v.width, v.height);
      },
    },
    canvasSize: {
      label: "Canvas size…",
      keys: "Ctrl+Alt+C",
      enabled: hasDoc,
      run: async () => {
        const doc = editor.doc;
        if (!doc) return;
        const v = await canvasSizeDialog(doc.width, doc.height);
        if (v) canvasSize(editor, v.width, v.height, v.anchor);
      },
    },
    background: {
      label: "Canvas background…",
      enabled: hasDoc,
      run: async () => {
        const doc = editor.doc;
        if (!doc) return;
        const v = await formDialog(
          "Canvas background",
          [select("kind", "Background", [["color", "Color"], ["none", "None (transparent)"]]), color("color", "Color", "#ffffff")],
          { kind: doc.background ? "color" : "none", color: doc.background ?? "#ffffff" },
        );
        if (v) changeBackground(editor, v.kind === "color" ? v.color : null);
      },
    },
    rotateLeft: { label: "Rotate left", enabled: hasDoc, run: () => rotateImage(editor, "ccw") },
    rotateRight: { label: "Rotate right", enabled: hasDoc, run: () => rotateImage(editor, "cw") },
    flipH: { label: "Flip horizontal", enabled: hasDoc, run: () => flipImage(editor, "h") },
    flipV: { label: "Flip vertical", enabled: hasDoc, run: () => flipImage(editor, "v") },
    crop: { label: "Crop to selection", enabled: hasSelection, run: () => cropToSelection(editor) },
    trim: { label: "Trim", enabled: hasDoc, run: () => trim(editor) },
    selectAll: {
      label: "All",
      keys: "Ctrl+A",
      enabled: hasDoc,
      run: () => editor.doc && editor.setSelection("Select all", new Uint8Array(editor.doc.width * editor.doc.height).fill(255)),
    },
    deselect: { label: "Deselect", keys: "Ctrl+D", enabled: hasSelection, run: () => editor.setSelection("Deselect", null) },
    invertSelection: {
      label: "Invert",
      keys: "Ctrl+Shift+I",
      enabled: hasDoc,
      run: () => {
        const doc = editor.doc;
        if (doc) editor.setSelection("Invert selection", invertMask(doc.selection?.mask ?? new Uint8Array(doc.width * doc.height)));
      },
    },
    selectPixels: {
      label: "Layer pixels",
      enabled: () => editor.layer !== null,
      run: () => {
        const doc = editor.doc;
        const layer = editor.layer;
        if (!doc || !layer) return;
        const { width: lw, height: lh } = layer.canvas;
        const d = context(layer.canvas).getImageData(0, 0, lw, lh).data;
        const alpha = new Uint8Array(lw * lh);
        for (let i = 0; i < alpha.length; i++) alpha[i] = d[i * 4 + 3];
        editor.setSelection("Select layer pixels", cropMask(alpha, lw, lh, -layer.x, -layer.y, doc.width, doc.height));
      },
    },
    saveSelection: {
      label: "Save selection",
      enabled: hasSelection,
      run: () => {
        const doc = editor.doc;
        if (!doc?.selection) return;
        doc.savedSelection = { runs: encode(doc.selection.mask), width: doc.width, height: doc.height };
        editor.notify("Selection saved");
      },
    },
    restoreSelection: {
      label: "Restore selection",
      enabled: () => {
        const doc = editor.doc;
        return !!doc?.savedSelection && doc.savedSelection.width === doc.width && doc.savedSelection.height === doc.height;
      },
      run: () => {
        const doc = editor.doc;
        if (doc?.savedSelection) editor.setSelection("Restore selection", decode(doc.savedSelection.runs, doc.width * doc.height));
      },
    },
    preferences: { label: "Preferences…", enabled: always, run: () => guard(preferencesDialog()) },
    generativeFill: {
      label: "AI Generative fill…",
      enabled: () => hasSelection() && hasLayer(),
      run: () => guard(providerOrSetup("AI Generative fill").then((ok) => ok && generativeFillDialog(editor))),
    },
    smartResize: {
      label: "Smart resize…",
      enabled: hasDoc,
      run: async () => {
        const doc = editor.doc;
        if (!doc) return;
        const v = await smartResizeDialog(doc.width, doc.height);
        if (v) smartResize(editor, v.width, v.height, v.method, v.rotate);
      },
    },
    superScale: {
      label: "AI super scale…",
      enabled: hasDoc,
      run: async () => {
        const doc = editor.doc;
        if (!doc) return;
        const factor = await superScaleDialog(doc.width, doc.height);
        if (factor) await guard(superScale(editor, factor));
      },
    },
    generativeExpand: {
      label: "AI generative expand…",
      enabled: hasDoc,
      run: () =>
        guard(
          providerOrSetup("AI generative expand").then(async (ok) => {
            const doc = editor.doc;
            if (!ok || !doc) return;
            const v = await expandDialog(doc.width, doc.height);
            if (v) await generativeExpand(editor, v.width, v.height, v.prompt);
          }),
        ),
    },
    aiMask: { label: "AI Auto Mask", enabled: hasLayer, run: () => autoMask(editor) },
    extractLayers: { label: "AI extract layers", enabled: hasLayer, run: () => extractLayers(editor) },
    selectSubject: { label: "Select subject", enabled: hasLayer, run: () => selectSubject(editor) },
    zoomIn: { label: "Zoom in", keys: "Ctrl+=", run: () => zoomCentered(nextZoom(editor.view.zoom, 1)), enabled: hasDoc },
    zoomOut: { label: "Zoom out", keys: "Ctrl+-", run: () => zoomCentered(nextZoom(editor.view.zoom, -1)), enabled: hasDoc },
    fit: { label: "Fit to screen", keys: "Ctrl+0", run: () => editor.fitView(true), enabled: hasDoc },
    fillScreen: {
      label: "Fill screen",
      keys: "Ctrl+2",
      run: () => editor.doc && editor.setView(cover(editor.doc.width, editor.doc.height, editor.viewport.w, editor.viewport.h)),
      enabled: hasDoc,
    },
    actual: { label: "Actual pixels", keys: "Ctrl+1", run: () => zoomCentered(1), enabled: hasDoc },
    zoom200: { label: "200%", run: () => zoomCentered(2), enabled: hasDoc },
    zoom300: { label: "300%", keys: "Ctrl+3", run: () => zoomCentered(3), enabled: hasDoc },
    floatingPanels: { label: "Toggle floating panels", run: () => dock.toggleFloating(), enabled: always },
    restorePanels: { label: "Restore all panels", run: () => dock.restore(), enabled: always },
    quicklinks: { label: "Quicklink bar", run: () => dock.toggleQuicklinks(), enabled: always },
    navigatorPanel: { label: "Navigator panel", run: () => dock.togglePanel("navigator-panel"), enabled: always },
    layersPanel: { label: "Layers panel", run: () => dock.togglePanel("layers-panel"), enabled: always },
    historyPanel: { label: "History panel", run: () => dock.togglePanel("history-panel"), enabled: always },
    preview: { label: "Toggle preview mode", keys: "Tab", run: () => dock.togglePreview(), enabled: always },
    fullScreen: {
      label: "Toggle full screen",
      keys: "F11",
      enabled: always,
      run: () => {
        const win = getCurrentWindow();
        guard(win.isFullscreen().then((on) => win.setFullscreen(!on)));
      },
    },
    theme: {
      get label() {
        return dock.light ? "Dark theme" : "Light theme";
      },
      run: () => dock.toggleTheme(),
      enabled: always,
    },
  } satisfies Record<string, Action>;
}

export type Actions = ReturnType<typeof buildActions>;

export function opActions(editor: Editor, ops: Op[], open: (op: Op) => void): Action[] {
  return ops.map((op) => ({ label: op.label, keys: op.keys, run: () => open(op), enabled: () => editor.layer !== null }));
}

export function buildMenus(a: Actions, adjust: Action[], filterGroups: Action[][], help: Action[]): Menu[] {
  return [
    { label: "File", items: [a.newDoc, a.open, a.openUrl, a.openLayer, "-", a.save, a.exportImage, a.exportLayer, "-", a.print, "-", a.close] },
    {
      label: "Edit",
      items: [
        a.undo, a.redo, "-",
        a.cut, a.copy, a.paste, a.clear, "-",
        a.fill, a.stroke, "-",
        a.freeTransform, a.freeDistort, "-",
        a.rotateLayerLeft, a.rotateLayerRight, a.flipLayerH, a.flipLayerV, "-",
        a.generativeFill, "-",
        a.preferences,
      ],
    },
    {
      label: "Image",
      items: [a.imageSize, a.canvasSize, a.smartResize, a.superScale, a.generativeExpand, a.background, "-", a.rotateLeft, a.rotateRight, a.flipH, a.flipV, "-", a.crop, a.trim],
    },
    {
      label: "Layer",
      items: [
        a.newLayer, a.duplicate, a.layerFromUrl, a.deleteLayer, a.rasterize, "-",
        a.aiMask, a.extractLayers, "-",
        a.addMask, a.applyMask, a.removeMask, a.invertMask, a.extractMask, a.maskToSelection, "-",
        a.mergeDown, a.mergeVisible, a.flatten, "-",
        a.layerUp, a.layerDown,
      ],
    },
    { label: "Select", items: [a.selectAll, a.deselect, a.invertSelection, "-", a.selectPixels, a.selectSubject, a.selectionToMask, "-", a.saveSelection, a.restoreSelection] },
    { label: "Adjustment", items: adjust },
    { label: "Filter", items: filterGroups.flatMap((g, i) => (i === 0 ? g : ["-" as const, ...g])) },
    {
      label: "View",
      items: [
        a.floatingPanels, a.restorePanels, a.quicklinks, "-",
        a.navigatorPanel, a.layersPanel, a.historyPanel, "-",
        a.zoomIn, a.zoomOut, a.fit, a.fillScreen, a.actual, a.zoom200, a.zoom300, "-",
        a.preview, a.fullScreen, a.theme,
      ],
    },
    { label: "Help", items: help },
  ];
}
