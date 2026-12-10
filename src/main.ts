import { buildActions, buildMenus, opActions, type Action } from "./actions";
import { hasFreshClip, pasteInternal } from "./edit";
import { Editor } from "./editor";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { confirmDiscard, importBlob, newDocument, openLaunchFile, pickCube, pickImageCanvas } from "./io";
import { adjustments, filterGroups } from "./ops/registry";
import { OpRunner } from "./ops/runner";
import type { Op } from "./ops/types";
import { Renderer } from "./render";
import { cropTool } from "./tools/crop";
import { moveTool } from "./tools/move";
import { handTool, panner, zoomTool } from "./tools/navigate";
import { paintTool } from "./tools/paint";
import { frameTool } from "./tools/frameTool";
import { penTool } from "./tools/penTool";
import { shapeTool } from "./tools/shapeTool";
import { textTool } from "./tools/textTool";
import { disperseTool, focusTool } from "./tools/effectTools";
import { bucketTool, gradientTool, pickerTool } from "./tools/paintTools";
import { cloneTool, colorReplaceTool, detailTool, dodgeBurnTool, healTool, liquifyTool, spongeTool } from "./tools/retouchTools";
import { transformTool } from "./tools/freeTransform";
import { cutoutTool } from "./tools/cutoutTool";
import { lassoTool, marqueeTool, wandTool } from "./tools/select";
import type { ToolEvent } from "./tools/tool";
import { mountMenubar } from "./ui/menubar";
import { noticesDialog } from "./ui/notices";
import { shortcutsDialog } from "./ui/shortcuts";
import { runOp } from "./ui/opDialog";
import { mountDock } from "./ui/dock";
import { newDocumentDialog } from "./ui/fileDialogs";
import { mountHistoryPanel, mountLayersPanel, mountNavigatorPanel, mountStatusbar } from "./ui/panels";
import { mountOptionsbar, mountToolbar, swapColors } from "./ui/toolbar";
import { toDoc, zoomAt } from "./view";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const editor = new Editor();
const runner = new OpRunner();
editor.tools = [
  moveTool(editor),
  marqueeTool(editor),
  lassoTool(editor),
  wandTool(editor),
  cropTool(editor),
  cutoutTool(editor),
  liquifyTool(editor),
  healTool(editor),
  cloneTool(editor),
  detailTool(editor),
  focusTool(editor, runner),
  disperseTool(editor),
  dodgeBurnTool(editor),
  spongeTool(editor),
  penTool(editor),
  paintTool(editor, "brush"),
  paintTool(editor, "eraser"),
  colorReplaceTool(editor),
  bucketTool(editor),
  gradientTool(editor),
  frameTool(editor, pickImageCanvas),
  shapeTool(editor),
  textTool(editor),
  pickerTool(editor),
  zoomTool(editor),
  handTool(editor),
];
editor.tool = editor.tools.find((t) => t.id === "brush")!;

const workspace = $<HTMLElement>("workspace");
const viewport = $<HTMLCanvasElement>("viewport");
const renderer = new Renderer(viewport, editor);

const reportError = (err: unknown) => editor.notify(`Error: ${err instanceof Error ? err.message : String(err)}`);

const showNewDialog = async () => {
  try {
    if (!(await confirmDiscard(editor))) return;
    const choice = await newDocumentDialog();
    if (choice) newDocument(editor, choice.name, choice.width, choice.height, choice.background);
  } catch (err) {
    reportError(err);
  }
};

let resumeTool = editor.tool;
const transforms = {
  free: transformTool(editor, "free", () => editor.setTool(resumeTool)),
  distort: transformTool(editor, "distort", () => editor.setTool(resumeTool)),
};
let refit = false;
const dock = mountDock((fit) => {
  refit ||= fit;
  editor.requestRender();
});
const actions = buildActions(editor, dock, showNewDialog, (mode) => {
  if (editor.tool !== transforms.free && editor.tool !== transforms.distort) resumeTool = editor.tool;
  editor.setTool(transforms[mode]);
});
const openOp = (op: Op) => runOp(editor, runner, op, pickCube);
const adjustActions = opActions(editor, adjustments, openOp);
const filterActions = filterGroups.map((g) => opActions(editor, g, openOp));
const menus = buildMenus(actions, adjustActions, filterActions, [
  { label: "Keyboard shortcuts…", run: () => shortcutsDialog(menus, editor.tools), enabled: () => true },
  { label: "Report a problem…", run: () => void invoke("report_problem").catch(reportError), enabled: () => true },
  { label: "Third-party notices…", run: noticesDialog, enabled: () => true },
]);
mountMenubar($("menubar"), menus);
mountToolbar($("toolbar"), editor);
mountOptionsbar($("optionsbar"), editor);
mountNavigatorPanel($("navigator-panel"), editor);
mountLayersPanel($("layers-panel"), editor, actions);
mountHistoryPanel($("history-panel"), editor);
mountStatusbar($("statusbar"), editor);

const empty = $<HTMLElement>("empty");
$("empty-open").addEventListener("click", actions.open.run);
$("empty-new").addEventListener("click", showNewDialog);
editor.onChange(() => {
  empty.hidden = editor.doc !== null;
  document.body.classList.toggle("has-doc", editor.doc !== null);
});

let firstSize = true;
new ResizeObserver(() => {
  editor.viewport = { w: workspace.clientWidth, h: workspace.clientHeight };
  renderer.resize(editor.viewport.w, editor.viewport.h);
  if (firstSize || refit) {
    firstSize = refit = false;
    editor.fitView();
  }
}).observe(workspace);

const pan = panner(editor);
let spaceHeld = false;
let toolDown = false;

function toolEvent(e: PointerEvent | MouseEvent): ToolEvent {
  const r = viewport.getBoundingClientRect();
  const sx = e.clientX - r.left;
  const sy = e.clientY - r.top;
  const d = toDoc(editor.view, sx, sy);
  return { x: d.x, y: d.y, sx, sy, alt: e.altKey, shift: e.shiftKey };
}

function updateCursor(e: ToolEvent) {
  if (pan.active) viewport.style.cursor = "grabbing";
  else if (spaceHeld) viewport.style.cursor = "grab";
  else viewport.style.cursor = editor.tool.cursorAt?.(e) ?? editor.tool.cursor;
}

viewport.addEventListener("pointerdown", (e) => {
  if (!editor.doc) return;
  viewport.setPointerCapture(e.pointerId);
  const te = toolEvent(e);
  if (e.button === 1 || (e.button === 0 && spaceHeld)) {
    pan.begin(te.sx, te.sy);
  } else if (e.button === 0) {
    toolDown = true;
    editor.tool.down?.(te);
  }
  updateCursor(te);
});

viewport.addEventListener("pointermove", (e) => {
  if (!editor.doc) return;
  const te = toolEvent(e);
  editor.pointer = { x: te.x, y: te.y };
  if (pan.active) pan.drag(te.sx, te.sy);
  else if (toolDown) editor.tool.move?.(te);
  updateCursor(te);
  editor.requestRender();
});

const release = (e: PointerEvent) => {
  const te = toolEvent(e);
  if (pan.active) pan.end();
  else if (toolDown) {
    toolDown = false;
    editor.tool.up?.(te);
  }
  updateCursor(te);
};
viewport.addEventListener("pointerup", release);
viewport.addEventListener("pointercancel", release);
viewport.addEventListener("pointerleave", () => {
  editor.pointer = null;
  editor.requestRender();
});

viewport.addEventListener(
  "wheel",
  (e) => {
    if (!editor.doc) return;
    e.preventDefault();
    const te = toolEvent(e);
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    editor.setView(zoomAt(editor.view, editor.view.zoom * factor, te.sx, te.sy));
  },
  { passive: false },
);

const allActions: Action[] = [...Object.values(actions), ...adjustActions, ...filterActions.flat()];

function combo(e: KeyboardEvent) {
  const key = e.code.startsWith("Key") ? e.code.slice(3) : e.code.startsWith("Digit") ? e.code.slice(5) : ({ Equal: "=", Minus: "-", BracketLeft: "[", BracketRight: "]" } as Record<string, string>)[e.code] ?? e.key;
  const altGr = e.getModifierState("AltGraph");
  return `${e.ctrlKey || e.metaKey || altGr ? "Ctrl+" : ""}${e.shiftKey ? "Shift+" : ""}${e.altKey || altGr ? "Alt+" : ""}${key}`;
}

document.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  if (target.closest("input, select, textarea, dialog")) return;
  if (e.code === "Space") {
    e.preventDefault();
    if (!spaceHeld) {
      spaceHeld = true;
      viewport.style.cursor = "grab";
    }
    return;
  }
  if (toolDown) return;
  const keys = combo(e);
  const action = allActions.find((a) => !a.native && (a.keys === keys || (keys === "Ctrl+Y" && a === actions.redo)));
  if (action) {
    e.preventDefault();
    if (action.enabled()) action.run();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.getModifierState("AltGraph")) return;
  if (editor.doc && editor.tool.keydown?.(e)) {
    e.preventDefault();
    return;
  }
  const tool = editor.tools.find((t) => t.key === e.key.toLowerCase());
  if (tool) editor.setTool(tool);
  else if (e.key.toLowerCase() === "x") swapColors(editor);
});

document.addEventListener("keyup", (e) => {
  if (e.code === "Space") {
    spaceHeld = false;
    viewport.style.cursor = editor.tool.cursor;
  }
});

function firstImage(files: Iterable<File | null>) {
  for (const f of files) if (f && f.type.startsWith("image/")) return f;
  return null;
}

async function importFile(file: File, name = file.name.replace(/\.[^.]+$/, "")) {
  try {
    await importBlob(editor, file, name, editor.doc !== null);
  } catch (err) {
    editor.notify(`Error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

document.addEventListener("paste", (e) => {
  if ((e.target as HTMLElement).closest?.("input, textarea")) return;
  if (editor.doc && hasFreshClip()) {
    e.preventDefault();
    pasteInternal(editor);
    return;
  }
  const file = firstImage([...(e.clipboardData?.items ?? [])].map((i) => i.getAsFile()));
  if (file) {
    e.preventDefault();
    importFile(file, "Pasted image");
  }
});

workspace.addEventListener("dragover", (e) => {
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
});
workspace.addEventListener("drop", (e) => {
  e.preventDefault();
  const file = firstImage(e.dataTransfer?.files ?? []);
  if (file) importFile(file);
});

window.setInterval(() => {
  if (editor.doc?.selection) editor.requestRender();
}, 120);

if (isTauri())
  getCurrentWindow().onCloseRequested(async (e) => {
    try {
      if (!(await confirmDiscard(editor))) e.preventDefault();
    } catch (err) {
      e.preventDefault();
      reportError(err);
    }
  });

editor.changed();
if (isTauri()) openLaunchFile(editor).catch(reportError);
