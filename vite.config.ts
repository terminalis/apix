import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

function noticesCheck(): Plugin {
  return {
    name: "apix-notices",
    apply: "build",
    generateBundle() {
      const notices = readFileSync("THIRD_PARTY_NOTICES.txt", "utf8");
      const unbuilt = /\nIn Cargo\.lock but not built into the app[^:]*: (.*)\.\s*$/.exec(notices)?.[1].split(", ") ?? [];
      const crates = readFileSync("src-tauri/Cargo.lock", "utf8")
        .split("[[package]]")
        .slice(1)
        .filter((block) => block.includes("\nsource = "))
        .map((block) => `${/name = "(.+)"/.exec(block)![1]} ${/version = "(.+)"/.exec(block)![1]}`)
        .filter((crate) => !unbuilt.includes(crate));
      const packages = new Set<string>();
      for (const id of this.getModuleIds()) {
        const dir = /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+/.exec(id.replace(/\\/g, "/"))?.[0];
        if (!dir) continue;
        const { name, version } = JSON.parse(readFileSync(`${dir}/package.json`, "utf8"));
        packages.add(`${name} ${version}`);
      }
      const missing = [...packages, ...crates].filter((name) => !notices.includes(`\n${name} — `));
      if (missing.length)
        throw new Error(`THIRD_PARTY_NOTICES.txt has no entry for:\n${missing.join("\n")}\nRegenerate it with: node scripts/notices.mjs`);
    },
  };
}

export default defineConfig(() => ({
  plugins: [noticesCheck()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
}));
