import type { Editor } from "../editor";
import { icons } from "../ui/icons";
import { nextZoom, zoomAt } from "../view";
import type { Tool } from "./tool";

export function zoomTool(editor: Editor): Tool {
  return {
    id: "zoom",
    label: "Zoom",
    key: "z",
    icon: icons.zoom,
    cursor: "zoom-in",
    cursorAt: (e) => (e.alt ? "zoom-out" : "zoom-in"),
    down(e) {
      editor.setView(zoomAt(editor.view, nextZoom(editor.view.zoom, e.alt ? -1 : 1), e.sx, e.sy));
    },
  };
}

export function panner(editor: Editor) {
  let start: { sx: number; sy: number; panX: number; panY: number } | null = null;
  return {
    get active() {
      return start !== null;
    },
    begin(sx: number, sy: number) {
      start = { sx, sy, panX: editor.view.panX, panY: editor.view.panY };
    },
    drag(sx: number, sy: number) {
      if (!start) return;
      editor.setView({ zoom: editor.view.zoom, panX: start.panX + sx - start.sx, panY: start.panY + sy - start.sy });
    },
    end() {
      start = null;
    },
  };
}

export function handTool(editor: Editor): Tool {
  const pan = panner(editor);
  return {
    id: "hand",
    label: "Hand",
    key: "",
    icon: icons.hand,
    cursor: "grab",
    cursorAt: () => (pan.active ? "grabbing" : "grab"),
    down: (e) => pan.begin(e.sx, e.sy),
    move: (e) => pan.drag(e.sx, e.sy),
    up: () => pan.end(),
  };
}
