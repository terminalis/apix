# Flatpak

`io.github.terminalis.Apix.yml` builds Apix as a Flatpak on the GNOME runtime. The app gets a Wayland window (X11 as
a fallback), the GPU, the network, and the system's secret store for the AI provider key. It has no filesystem access:
files come and go through the desktop portals.

The build has no network. ONNX Runtime comes from the same archive `ort` downloads, pinned by hash, and every crate
and npm package comes from generated source lists, which aren't committed:

```sh
bash tools/flatpak-cargo-sources.sh
bash tools/flatpak-node-sources.sh
```

Run them again whenever `Cargo.lock` or `package-lock.json` changes. They need `python3` with `pip`. When `ort` is
updated, take the new archive's URL and hash from its `dist.tsv`.

## Build and run

```sh
flatpak remote-add --if-not-exists --user flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user -y flathub org.flatpak.Builder
flatpak run org.flatpak.Builder --force-clean --user --install --install-deps-from=flathub --repo=repo builddir flatpak/io.github.terminalis.Apix.yml
flatpak run io.github.terminalis.Apix
```

In WSL, add `--disable-rofiles-fuse` to the build command.

## Lint

```sh
flatpak run --command=flatpak-builder-lint org.flatpak.Builder manifest flatpak/io.github.terminalis.Apix.yml
flatpak run --command=flatpak-builder-lint org.flatpak.Builder --exceptions --user-exceptions flatpak/lint-exceptions.json repo repo
```

Both need the GitHub repository and the website's screenshots to be reachable.

## Distribution

Each release attaches the bundle to its GitHub Release, then starts `publish.yml` in
[terminalis/terminalis.github.io](https://github.com/terminalis/terminalis.github.io), which adds it to the signed
repository that installs update from.
