export function imagePdf(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const encoder = new TextEncoder();
  const content = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`;
  const objects: (string | [string, Uint8Array])[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${rgb.length} >>`, rgb],
    [`<< /Length ${content.length} >>`, encoder.encode(content)],
  ];
  const parts: Uint8Array[] = [encoder.encode("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")];
  let size = parts[0].length;
  const offsets: number[] = [];
  const push = (part: Uint8Array) => {
    parts.push(part);
    size += part.length;
  };
  objects.forEach((o, i) => {
    offsets.push(size);
    if (typeof o === "string") push(encoder.encode(`${i + 1} 0 obj\n${o}\nendobj\n`));
    else {
      push(encoder.encode(`${i + 1} 0 obj\n${o[0]}\nstream\n`));
      push(o[1]);
      push(encoder.encode("\nendstream\nendobj\n"));
    }
  });
  const xref = size;
  const table = offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  push(encoder.encode(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  const out = new Uint8Array(size);
  let p = 0;
  for (const part of parts) {
    out.set(part, p);
    p += part.length;
  }
  return out;
}

export async function zlib(data: Uint8Array) {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
