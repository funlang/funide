# Releasing funide

Maintainer checklist for cutting a release.

**English** (this file) - [简体中文](RELEASING.zh.md)

## 1. Prepare

- Make sure `.github/workflows/ci.yml` is green on `main` (`linux-ide2` and
  `static`).
- Check the Fun revision in [`src/ide2/fun-ref.txt`](src/ide2/fun-ref.txt).
  It pins the interpreter that IDE2 is built and tested against. Bump it when
  a Fun release contains the IDE2 build mode
  (`src/prj/fun/make-linux-x86_64-ide2.sh`); prefer the new `v*` tag over a
  raw commit SHA.
- If the release changes the Win32 IDE, build `funide.exe` by hand (see
  section 4) so it can be attached after the tag is published.
- Optionally update the version in `README.md` and `README.zh.md`.
- Commit these files as `release: funide X.Y.Z`.

## 2. Tag with a summary, never a bare tag

GitHub renders the annotated tag message as the release page body when the
release has no description. A title-only (or lightweight) tag therefore leaves
the published release page blank.

Every release tag is an **annotated** tag with this shape:

```text
funide X.Y.Z

<one-line theme for the release>

Highlights since v<previous>:

- <2-6 prose bullets, one per user-visible change group>

Full list: git log v<previous>..vX.Y.Z.
```

Write the message to a file and tag from it, so the body keeps its blank lines
and wrapping:

```bash
git tag -a -F /tmp/vX.Y.Z.txt vX.Y.Z
git push origin main
git push origin vX.Y.Z
```

- Tag the release commit, not a later one.
- Push the tag explicitly. `git push --tags` also pushes unrelated or stale
  tags.
- Check the result before publishing: `git tag -n99 -l vX.Y.Z`.
- For a point release, keep the note short but still name the bug and the
  observable fix.

## 3. Publish

- Pushing the tag triggers the `release` workflow, which creates the GitHub
  release from the tag annotation (title `<tag> released`) and appends a
  fixed footer linking the Windows `fun.zip` package. The annotation is the
  body; the footer is the only addition.
- Watch the run. If the repository does not let `GITHUB_TOKEN` create releases
  (Settings > Actions > General > Workflow permissions), grant read and write
  permissions, or create the release by hand with the same summary.
- To backfill a tag whose release was never created, run the `release`
  workflow manually with that tag name.
- The `assets` workflow rewrites the release body at the end of every run from
  the tag annotation plus `.github/release-footer.md`. A backfill that adds a
  platform therefore updates the asset list in the notes without moving the
  tag. The body can also be checked locally with
  `sh .github/scripts/release-notes.sh <tag>`.

The same run builds `funcmd-ide2` and attaches it to the release
(`assets.yml`):

| Asset | Platform |
| ----- | -------- |
| `funcmd-ide2-linux-x86_64` | Linux x86_64 (glibc 2.17 baseline) |
| `funcmd-ide2-linux-x86_64.sha256` | checksum |
| `funcmd-ide2-linux-arm64` | Linux arm64/aarch64 (glibc 2.28 baseline) |
| `funcmd-ide2-linux-arm64.sha256` | checksum |
| `funcmd-ide2-macos-arm64` | Apple Silicon (macOS 11+) |
| `funcmd-ide2-macos-x86_64` | Intel Macs (macOS 11+) |
| `funcmd-ide2-macos-*.sha256` | checksum |

Fun's own releases do not contain this binary. The build uses the Fun
revision from `src/ide2/fun-ref.txt` at the tag, so IDE2 and the debugger
shipped with it stay in step. Put the asset in a Fun distribution as
`fun/funcmd-ide2` next to `fun/lib` (run `chmod +x` first: release downloads
do not keep the executable bit), then:

```sh
FUNCMD=/path/to/fun/fun/funcmd-ide2 src/ide2/run.sh
```

Fun has a dedicated `FUN_IDE2` entry point only on Linux
(`make-linux-x86_64-ide2.sh`; the name is historical, the script only passes
`-Tlinux` and builds the host architecture). The x86_64 asset is built in
manylinux2014 (CentOS 7, glibc 2.17) and the arm64 asset in
manylinux_2_28_aarch64 (glibc 2.28), so they run on older distributions such
as Kylin V10 and UOS 20 as well as current ones.
The macOS assets are built by the setup action on the native arm64 and Intel
runners (`FUN_THREADS=1 make-macos.sh -dIDE2`).

The browser host (`app.fun`) runs with that asset alone. The native window
(`app-desktop.fun`) also needs `libui2webkitgtk.so` from the matching
fun-ui release (`libui2webkitgtk-linux-x86_64.so` or
`libui2webkitgtk-linux-arm64.so` on Linux,
`libui2wkwebview-macos-universal.dylib` on macOS). Do not attach those here:
fun-ui owns them. `src/ide2/fetch-host.sh` downloads the right one and verifies
its checksum. fun-ui publishes the Linux host for x86_64 and arm64 as well as
the universal macOS dylib, so the native window works on all three targets.
Release page: <https://github.com/funlang/fun-ui/releases>.

A release created with `GITHUB_TOKEN` does not trigger workflows on its own,
which is why the build is a job of the release run rather than a separate
workflow. If the asset is missing, run the `assets` workflow manually with
the tag, or push a change to `.github/workflows/assets.yml` on `main`, which
republishes the asset of the latest release without moving its tag.

Open the release page and confirm the notes render.

## 4. Win32: link the official `fun.zip`, do not attach a bare exe

The legacy VCL IDE cannot be built on GitHub-hosted runners: it needs Delphi
2006/2009 and the SynEdit and VirtualTrees sources, none of which the runners
have. There is no free toolchain that compiles this VCL project, so the Win32
binary stays a maintainer build.

It is also not a good release asset on its own. A working Windows install is
not just `funide.exe`: it needs `fun.exe`, `funu.exe`, `lib/`, the demos and
`fun-install.bat` to register the file association. The official website
already ships that complete package:

<https://www.funlang.org/down/fun.zip>

The release workflow therefore appends this link to every release notes page
instead of uploading a second, partial copy. Do not commit `funide.exe`; the
repository stores source only.

When the Win32 IDE changes, build it by hand on the machine with the Delphi
toolchain (`src\prj\ide\make-2009.bat`) and update `fun.zip` on the website.
The GitHub release still only links to it. If the Windows package ever needs
to be mirrored on the release page, attach the whole zip, not the bare exe.

## Repairing a published tag

If a tag was published without a summary:

```bash
git update-ref refs/tags-backup/vX.Y.Z vX.Y.Z
git tag -f -a -F /tmp/vX.Y.Z.txt vX.Y.Z vX.Y.Z^{commit}
git push origin vX.Y.Z --force
```

- Keep the commit unchanged: force-update only the annotation.
- The local `refs/tags-backup/*` ref preserves the old tag object.
- Anyone who already fetched the old tag may see a "tag changed" notice on the
  next fetch. Code is not moved.

If the release exists but the IDE2 asset is wrong or missing:

```bash
gh workflow run assets.yml -f tag=vX.Y.Z
# or, for a release tagged before src/ide2/fun-ref.txt existed:
gh workflow run assets.yml -f tag=vX.Y.Z -f fun_ref=v9.6.0
```

Re-running uploads with `--clobber`; the tag itself does not move.
