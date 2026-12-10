import { BLEND_MODES, type Blend } from "./doc";

export const ORA_VERSION = "0.0.6";
const NS = "urn:com.apixeditor";

export interface OraLayer {
  name: string;
  src: string;
  x: number;
  y: number;
  opacity: number;
  visible: boolean;
  blend: Blend;
  mask: string | null;
  vector: string | null;
}

export interface OraImage {
  width: number;
  height: number;
  background: string | null;
  layers: OraLayer[];
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function unescape(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()];
  });
}

export const compositeOp = (blend: Blend) => `svg:${blend === "source-over" ? "src-over" : blend}`;

export function blendOf(op: string | undefined): Blend {
  const name = op?.replace(/^svg:/, "");
  if (!name || name === "src-over") return "source-over";
  return BLEND_MODES.some(([b]) => b === name) ? (name as Blend) : "source-over";
}

function attrs(values: Record<string, string | number | null>) {
  return Object.entries(values)
    .filter(([, v]) => v !== null)
    .map(([k, v]) => ` ${k}="${escape(String(v))}"`)
    .join("");
}

const common = (l: OraLayer) => ({
  name: l.name,
  opacity: +l.opacity.toFixed(4),
  visibility: l.visible ? "visible" : "hidden",
  "composite-op": compositeOp(l.blend),
});

export function stackXml(image: OraImage) {
  const lines = [...image.layers].reverse().map((l) => {
    if (!l.mask) return `    <layer${attrs({ ...common(l), src: l.src, x: l.x, y: l.y, "apix:vector": l.vector })}/>`;
    return [
      `    <stack${attrs({ ...common(l), isolation: "isolate" })}>`,
      `      <layer${attrs({ name: "Mask", src: l.mask, x: l.x, y: l.y, "composite-op": "svg:dst-in" })}/>`,
      `      <layer${attrs({ name: l.name, src: l.src, x: l.x, y: l.y, "apix:vector": l.vector })}/>`,
      "    </stack>",
    ].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<image${attrs({ version: ORA_VERSION, w: image.width, h: image.height, "xmlns:apix": NS, "apix:background": image.background })}>`,
    "  <stack>",
    ...lines,
    "  </stack>",
    "</image>",
    "",
  ].join("\n");
}

interface Node {
  tag: string;
  attrs: Record<string, string>;
  children: Node[];
}

function parseXml(xml: string): Node {
  const root: Node = { tag: "#root", attrs: {}, children: [] };
  const open = [root];
  const tag = /<(\/?)([\w:-]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const attr = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const m of xml.replace(/<!--[\s\S]*?-->/g, "").matchAll(tag)) {
    const [, closing, name, rest, selfClosing] = m;
    if (closing) {
      if (open.length > 1 && open[open.length - 1].tag === name) open.pop();
      continue;
    }
    const node: Node = { tag: name, attrs: {}, children: [] };
    for (const a of rest.matchAll(attr)) node.attrs[a[1]] = unescape(a[2] ?? a[3]);
    open[open.length - 1].children.push(node);
    if (!selfClosing) open.push(node);
  }
  return root;
}

const num = (v: string | undefined, fallback: number) => (v === undefined || Number.isNaN(+v) ? fallback : +v);

export function parseStack(xml: string): OraImage {
  const image = parseXml(xml).children.find((n) => n.tag === "image");
  const root = image?.children.find((n) => n.tag === "stack");
  if (!image || !root) throw new Error("The OpenRaster stack is missing.");
  const width = Math.round(num(image.attrs.w, 0));
  const height = Math.round(num(image.attrs.h, 0));
  if (width < 1 || height < 1) throw new Error("The OpenRaster image size is missing.");

  const topFirst: OraLayer[] = [];
  const layerOf = (n: Node, opacity: number, visible: boolean, mask: string | null, outer?: Node): OraLayer => {
    const style = outer ?? n;
    return {
      name: style.attrs.name ?? n.attrs.name ?? "Layer",
      src: n.attrs.src,
      x: Math.round(num(n.attrs.x, 0)),
      y: Math.round(num(n.attrs.y, 0)),
      opacity: Math.min(1, Math.max(0, num(style.attrs.opacity, 1) * opacity)),
      visible: style.attrs.visibility !== "hidden" && visible,
      blend: blendOf(style.attrs["composite-op"]),
      mask,
      vector: n.attrs["apix:vector"] ?? null,
    };
  };
  const walk = (stack: Node, opacity: number, visible: boolean) => {
    for (const n of stack.children) {
      if (n.tag === "layer" && n.attrs.src) topFirst.push(layerOf(n, opacity, visible, null));
      if (n.tag !== "stack") continue;
      const [top, below] = n.children;
      const masked = n.children.length === 2 && top.tag === "layer" && top.attrs["composite-op"] === "svg:dst-in" && below.tag === "layer" && !!top.attrs.src && !!below.attrs.src;
      if (masked) topFirst.push(layerOf(below, opacity, visible, top.attrs.src, n));
      else walk(n, opacity * num(n.attrs.opacity, 1), visible && n.attrs.visibility !== "hidden");
    }
  };
  walk(root, 1, true);
  return { width, height, background: image.attrs["apix:background"] ?? null, layers: topFirst.reverse() };
}
