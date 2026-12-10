import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { inflateRawSync } from "node:zlib";

const clean = (text) => text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/^\n+/, "").trimEnd();
const read = (path) => clean(readFileSync(path, "utf8"));
const github = (path) => `https://raw.githubusercontent.com/${path}`;

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}

const download = async (url) => clean(await (await request(url)).text());

function found(text, pattern, what) {
  const match = pattern.exec(text);
  if (!match) throw new Error(`Could not find ${what}.`);
  return match[1];
}

async function nugetTexts(id, version, names) {
  const name = id.toLowerCase();
  const url = `https://api.nuget.org/v3-flatcontainer/${name}/${version}/${name}.${version}.nupkg`;
  const size = Number((await request(url, { method: "HEAD" })).headers.get("content-length"));
  const bytes = async (start, length) => {
    const response = await request(url, { headers: { Range: `bytes=${start}-${start + length - 1}` } });
    if (response.status !== 206) throw new Error(`${url} does not serve ranges.`);
    return Buffer.from(await response.arrayBuffer());
  };
  const tail = await bytes(size - 22, 22);
  if (tail.readUInt32LE(0) !== 0x06054b50) throw new Error(`${url} has no zip directory at its end.`);
  const directory = await bytes(tail.readUInt32LE(16), tail.readUInt32LE(12));
  const texts = new Map();
  for (let at = 0; at < directory.length; ) {
    const nameEnd = at + 46 + directory.readUInt16LE(at + 28);
    const entry = directory.toString("utf8", at + 46, nameEnd);
    if (names.includes(entry)) {
      const offset = directory.readUInt32LE(at + 42);
      const header = await bytes(offset, 30);
      const start = offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      const data = await bytes(start, directory.readUInt32LE(at + 20));
      texts.set(entry, clean((directory.readUInt16LE(at + 10) === 8 ? inflateRawSync(data) : data).toString("utf8")));
    }
    at = nameEnd + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32);
  }
  return names.map((entry) => {
    if (!texts.has(entry)) throw new Error(`${url} has no ${entry}.`);
    return texts.get(entry);
  });
}

function licenseFile(dir, id) {
  const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying)/i.test(f) && !f.endsWith(".spdx"));
  const kind = id.split("-")[0].toLowerCase();
  const file = files.length === 1 ? files[0] : files.find((f) => f.toLowerCase().includes(kind));
  if (files.length && !file) throw new Error(`No ${id} text among ${files.join(", ")} in ${dir}.`);
  return file && read(join(dir, file));
}

const commitOf = (dir) => JSON.parse(readFileSync(join(dir, ".cargo_vcs_info.json"), "utf8")).git.sha1;

async function repositoryLicense(crate) {
  const repository = found(crate.repository, /^https:\/\/github\.com\/([^/]+\/[^/]+?)(?:\.git)?\/?$/, `${crate.name}'s repository`);
  const commit = commitOf(dirname(crate.manifest_path));
  for (const file of ["LICENSE-MIT", "LICENSE_MIT", "LICENSE"]) {
    const response = await fetch(github(`${repository}/${commit}/${file}`));
    if (response.ok) return clean(await response.text());
    if (response.status !== 404) throw new Error(`${response.status} ${response.url}`);
  }
  throw new Error(`${crate.name} ${crate.version} has no licence text.`);
}

const about = JSON.parse(
  execFileSync(
    "cargo",
    ["about", "generate", "--locked", "--fail", "--manifest-path", "src-tauri/Cargo.toml", "-c", "src-tauri/about.toml", "--format", "json"],
    { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] },
  ),
);
const crates = new Map(about.crates.map(({ package: crate }) => [crate.name, crate]));
const crateDir = (name) => {
  if (!crates.has(name)) throw new Error(`${name} is not among the app's crates.`);
  return dirname(crates.get(name).manifest_path);
};

const rust = new Map();
for (const { id, name, text, source_path, used_by } of about.licenses) {
  for (const { crate } of used_by) {
    const own = source_path ? clean(text) : (licenseFile(dirname(crate.manifest_path), id) ?? (await repositoryLicense(crate)));
    if (!rust.has(own)) rust.set(own, new Map());
    const credits = rust.get(own);
    const key = `${crate.name} ${crate.version}`;
    credits.set(key, [...(credits.get(key) ?? []), name]);
  }
}
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const rustEntries = [...rust]
  .map(([text, credits]) => [[...credits].map(([key, names]) => `${key} — ${[...new Set(names)].sort(byName).join(", ")}`).sort(byName).join("\n"), text])
  .sort(([a], [b]) => byName(a, b));

const credited = new Set([...rust.values()].flatMap((credits) => [...credits.keys()]));
const unbuilt = readFileSync("src-tauri/Cargo.lock", "utf8")
  .split("[[package]]")
  .slice(1)
  .filter((block) => /^source = /m.test(block))
  .map((block) => `${/^name = "(.+)"/m.exec(block)[1]} ${/^version = "(.+)"/m.exec(block)[1]}`)
  .filter((key) => !credited.has(key));

const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const npmEntries = Object.entries(lock.packages)
  .filter(([dir, entry]) => dir && !entry.dev)
  .map(([dir, entry]) => {
    const name = dir.split("node_modules/").pop();
    const text = licenseFile(dir, "MIT") ?? licenseFile(crateDir(name.replace("@tauri-apps/", "tauri-")), "MIT");
    if (!text) throw new Error(`${name} has no licence text.`);
    return [`${name} ${entry.version} — MIT License`, text];
  });

const ort = found(readFileSync(join(crateDir("ort-sys"), "build/download/dist.tsv"), "utf8"), /\/ms@([\d.]+)\//, "the ONNX Runtime version");
const ortSource = github(`microsoft/onnxruntime/v${ort}`);
const ortDependencies = await download(`${ortSource}/cmake/deps.txt`);
const protobuf = found(ortDependencies, /^protobuf;.*\/download\/(v[\d.]+)\//m, "the protobuf version");
const directxHeaders = found(ortDependencies, /^directx_headers;.*\/tags\/(v[\d.]+)\.zip/m, "the DirectX-Headers version");
const directml = found(await download(`${ortSource}/packages.config`), /id="Microsoft\.AI\.DirectML" version="([\d.]+)"/, "the DirectML version");
const webview2 = found(
  await download(github(`wravery/webview2-rs/${commitOf(crateDir("webview2-com-sys"))}/crates/update-bindings/src/main.rs`)),
  /WEBVIEW2_VERSION: &str = "([\d.]+)"/,
  "the WebView2 version",
);
const [directmlLicense, directmlNotices] = await nugetTexts("Microsoft.AI.DirectML", directml, ["LICENSE.txt", "ThirdPartyNotices.txt"]);
const [webview2License, webview2Notices] = await nugetTexts("Microsoft.Web.WebView2", webview2, ["LICENSE.txt", "NOTICE.txt"]);

const nativeEntries = [
  [`ONNX Runtime ${ort} — MIT License`, await download(`${ortSource}/LICENSE`)],
  [
    `ONNX Runtime ${ort} — third-party notices\nThe source of each library it names is listed in https://github.com/microsoft/onnxruntime/blob/v${ort}/cmake/deps.txt`,
    await download(`${ortSource}/ThirdPartyNotices.txt`),
  ],
  [`utf8_range, in protobuf ${protobuf} — MIT License`, await download(github(`protocolbuffers/protobuf/${protobuf}/third_party/utf8_range/LICENSE`))],
  [`DirectX-Headers ${directxHeaders} — MIT License\nWindows only`, await download(github(`microsoft/DirectX-Headers/${directxHeaders}/LICENSE`))],
  [`DirectML ${directml} (DirectML.dll) — Microsoft Software License Terms\nWindows only`, directmlLicense],
  [`DirectML ${directml} (DirectML.dll) — third-party notices\nWindows only`, directmlNotices],
  [`WebView2 loader ${webview2} — BSD 3-Clause License\nWindows only`, webview2License],
  [`WebView2 loader ${webview2} — third-party notices\nWindows only`, webview2Notices],
  ["Rust standard library — MIT License", await download(github("rust-lang/rust/stable/LICENSE-MIT"))],
];

const rule = "=".repeat(80);
const section = (title, note, entries) =>
  [rule, title, rule, ...(note ? ["", note] : []), ...entries.flatMap(([heading, text]) => ["", "-".repeat(80), "", heading, "", text])].join("\n");

writeFileSync(
  "THIRD_PARTY_NOTICES.txt",
  [
    "Apix third-party notices",
    "Apix is licensed under the GNU General Public License, version 3 or later. It includes the software below, under the licences given with each.",
    section("Native libraries", "", nativeEntries),
    section("JavaScript packages", "", npmEntries),
    section("Rust libraries", "The source of each library is at https://crates.io/crates/<name>/<version>.", rustEntries),
    rule,
    `In Cargo.lock but not built into the app for Windows or Linux: ${unbuilt.join(", ")}.`,
  ].join("\n\n") + "\n",
);
