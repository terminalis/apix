# Apix

Apix is a free image editor for Windows and Linux, with layers, filters and AI that runs on your own computer.

<picture>
  <source srcset="website/screenshots/apix-dark.png" media="(prefers-color-scheme: dark)">
  <img src="website/screenshots/apix-light.png" width="1440" alt="Apix with a six-layer landscape open: tools on the left, the canvas in the middle, and the Navigator, Layers and History panels on the right.">
</picture>

- On Linux, install it with Flatpak:

      flatpak install --user https://terminalis.github.io/packages/flatpak/apix.flatpakref

- On Windows, the [Microsoft Store](https://apps.microsoft.com/detail/9NRCSG04R2SC) version is in review.

## What it does

- **Layers that stay editable.** Each layer has its own mask, opacity and blend mode, with 15 modes beyond Normal. Text,
  shapes and frames can still be edited after you save and reopen.
- **26 tools.** Select, crop, cut out, heal, clone, liquify, dodge and burn, paint, fill, draw with the pen, add text and
  more.
- **21 adjustments and 37 filters.** Curves, levels, color balance and lookup tables; blurs, sharpening, dehaze, bloom,
  halftone and the rest.
- **On-device AI.** Select a subject, mask it, cut it out, split a photo into subject and background layers, or enlarge
  an image up to 8×.
- **Generative fill and expand.** These work with an image-editing provider you choose, using your own key.
- **Open formats.** Projects save as [OpenRaster](https://www.openraster.org) (`.ora`). Finished images save as JPG,
  PNG, WebP or PDF.

### AI models

The on-device tools need a model, which Apix downloads when you ask for it and checks against a fixed hash. You can
remove any of them in Edit → Preferences.

| Model | Used for | Size |
|---|---|---|
| [BiRefNet lite](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) | Selecting and masking a subject | 115 MB |
| [BiRefNet](https://huggingface.co/onnx-community/BiRefNet-ONNX) | The same, at higher quality | 490 MB |
| [RealPLKSR 2× and 4×](https://huggingface.co/darktable-org/upscale-realplksr-onnx) | Enlarging images | 30 MB each |

Generative fill and expand need a provider with an OpenAI-compatible `/images/edits` endpoint. Set its address, model
and key in Edit → Preferences.

## Development

You need Node.js 22.12 or later, stable Rust, and:

- **Windows:** the Visual Studio Build Tools with the "Desktop development with C++" workload.
- **Linux:** `sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev librsvg2-dev xdg-utils`

```
npm ci
npm run tauri dev
```

The first build downloads ONNX Runtime, which runs the AI models.

### Checks

```
npm test
npm run build
cargo fmt --check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

### Packages

- **Windows:** `npm run tauri build` builds the exe, and `tools/package-msix.ps1` packs it into the MSIX for the
  Microsoft Store.
- **Linux:** [flatpak/README.md](flatpak/README.md) covers building, running and linting the Flatpak.

A version tag runs `.github/workflows/release.yml`, which builds both and publishes the Flatpak on GitHub Releases. The
version lives in `package.json`, and each release needs a matching `<release>` entry in the Flatpak metainfo.

### Layout

| Folder | Contents |
|---|---|
| `src/` | The editor, in TypeScript: the document and layers at the top level, `tools/`, `ops/` for adjustments and filters, and `ui/` |
| `src-tauri/` | The [Tauri](https://tauri.app) app, in Rust: on-device AI, model downloads, the provider connection and opening images from a URL |
| `website/` | The site at [apixeditor.com](https://apixeditor.com/) |

## License

Apix is free software, licensed under the GNU General Public License, version 3 or (at your option) any later version.
See [LICENSE](LICENSE). An [additional permission](LICENSE-EXCEPTION.txt) covers the two Microsoft components in the Windows
version.
