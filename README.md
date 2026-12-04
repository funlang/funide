# Funide

The **funide** IDE and editor tooling for the
[Fun](https://funlang.org) programming language.

**English** (this file) · [简体中文](README.zh.md)

- Version: **9.1.4**
- Website: <https://funlang.org>
- License: MIT (see [LICENSE](LICENSE))

This repository holds only the IDE layer: the Delphi/VCL desktop editor, the
cross-platform IDE2 prototype under `src/ide2`, and the Fun TextMate grammar.
The Fun language itself (interpreter, parser, runtime
library, regex) is **not** duplicated here; it is compiled from the neighbouring
[`fun`](https://github.com/Funlang/fun) project, which is released separately.

## Screenshots

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/images/funide-windows.png" alt="Legacy funide on Windows: the Delphi/VCL IDE with a syntax-highlighted editor, breakpoint gutter, file tree, watch pane and output pane" width="100%">
      <br>
      <sub><b>Windows</b> · legacy funide (Delphi/VCL), shipped in <a href="https://www.funlang.org/down/fun.zip">fun.zip</a></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/images/funide2.png" alt="Fun IDE2 on Linux: the Monaco editor paused on a breakpoint, with files, call stack and evaluate panes, and the status bar showing bridge: connected" width="100%">
      <br>
      <sub><b>Linux · macOS · Windows</b> · IDE2 (Monaco + Fun debugger bridge), built from <a href="src/ide2">src/ide2</a></sub>
    </td>
  </tr>
</table>

---

## Contents

- [`src/ide/`](src/ide) — the IDE units: the main window and debugger glue
  (`ide.pas`/`ide.dfm`), the Fun/Regex/FD syntax highlighters (`funsyntax.pas`,
  `regexsyntax.pas`, `fdsyntax.pas`), and resources.
- [`src/prj/ide/`](src/prj/ide) — the Delphi project (`funide.dpr`,
  `funide.res`) and the Windows build scripts.
- [`src/ide2/`](src/ide2) — IDE2, the cross-platform Monaco editor with the
  Fun debugger bridge. See [`src/ide2/README.md`](src/ide2/README.md).
- [`syntaxes/fun.tmLanguage.yaml`](syntaxes/fun.tmLanguage.yaml) — the Fun
  [TextMate](https://macromates.com/manual/en/language_grammars) grammar
  (`scopeName: source.fun`) used for syntax highlighting. It is derived from
  the Fun implementation's lexer (`src/parse/bnf/lex.l`), grammar
  (`src/parse/bnf/yacc.y`) and keyword table (`src/parse/id.inc`).

---

## Repository layout

```text
funide/
├── docs/
│   └── images/               # README screenshots
├── src/
│   ├── ide/                  # IDE units (funide.exe)
│   ├── ide2/                 # cross-platform Monaco IDE + debugger bridge
│   └── prj/ide/              # funide.dpr + Windows build scripts
└── syntaxes/
    └── fun.tmLanguage.yaml   # Fun TextMate grammar
```

---

## Relationship to the `fun` project

funide does not contain a copy of the Fun language. `funide.dpr` and `ide.pas`
link directly against the `fun` sources:

- `funide.dpr` references the Fun regex engine with relative unit paths:

  ```pascal
  ide  in '..\..\ide\ide.pas'          // this repository
  pcrd in '..\..\regex\pcre\pcrd.pas'  // the `fun` project
  pcre in '..\..\regex\pcre\pcre.pas'  // the `fun` project
  ```

- `ide.pas` uses the Fun units by name:

  ```pascal
  uses fun, base, core, host, parse, pcre, ui, io;
  ```

Those relative paths and unit names resolve only when the IDE layer sits
**inside the `fun` source tree**. The build scripts therefore merge this
repository's `src/ide` and `src/prj/ide` into the `fun` checkout before
compiling:

```text
funide/src/ide      ->  <FUN_ROOT>\src\ide
funide/src/prj/ide  ->  <FUN_ROOT>\src\prj\ide
```

The Fun units (`src/core`, `src/lib`, `src/parse`, `src/regex`, `src/3rd`,
`src/utils`) come from `<FUN_ROOT>` unchanged; the compiler unit search path
(`-U`) is filled from it. This keeps the Fun implementation in exactly one
place while the IDE stays in this repository.

Thus, at build time, the tree looks like:

```text
<FUN_ROOT>/                          # a checked-out `fun` project
├── src/
│   ├── core/  lib/  lib/ui/  parse/  regex/  regex/pcre/  utils/  3rd/   # from `fun`
│   ├── ide/                          # copied from funide/src/ide
│   └── prj/
│       ├── fun/                      # from `fun`
│       └── ide/                      # copied from funide/src/prj/ide
└── fun/                              # distribution folder; funide.exe is written here
```

The copied files appear as untracked files in the `fun` checkout. That is
expected; the IDE sources are maintained here, not there.

---

## Building

`funide.exe` is a 32-bit Windows VCL application built with Delphi.

### Prerequisites

| Item | Notes |
| ---- | ----- |
| A `fun` checkout | The language sources funide compiles against. Set `FUN_ROOT` to it. |
| Delphi 2006 or 2009 | `DELPHI2006` / `DELPHI2009` are used by `make-2006.bat` / `make-2009.bat`. The 2006 build is ANSI; the 2009 build is Unicode. |
| [SynEdit](https://github.com/SynEdit/SynEdit) | The editor component. Point `SYNCEDIT` at the folder containing `SynEdit.inc` and the `SynEdit*.pas` sources. |
| [VirtualTrees](https://github.com/Virtual-TreeView/Virtual-TreeView) | The tree view component. Point `VST` at the folder containing `VirtualTrees.pas`. |
| PCRE 8 (8-bit) | Required for the Fun regex engine. Build it as described in the `fun` project's `README` (`src/regex/pcre/make.bat`). |

SynEdit and VirtualTrees are third-party components and are not vendored here.

### Toolchain configuration

All machine-specific paths live in one file,
[`src/prj/ide/setenv.bat`](src/prj/ide/setenv.bat), which mirrors
`fun/src/prj/fun/setenv.bat`. Edit it once, or pre-set the variables in your
shell:

| Variable | Meaning | Default |
| -------- | ------- | ------- |
| `FUN_ROOT` | Root of the `fun` checkout | `..\..\..\..\fun` (a sibling of this repository) |
| `DELPHI2006` | Delphi 2006 install root | `D:\Borland\Delphi2006` |
| `DELPHI2009` | Delphi 2009 install root | `D:\Borland\Delphi2009` |
| `SYNCEDIT` | SynEdit source folder | `D:\Delphi\SynEdit\Source` |
| `VST` | VirtualTrees source folder | `D:\Delphi\VirtualTreeviewV5.5.3\Source` |

Every `if not defined` guard lets a value you set beforehand win.

### Build steps

```text
cd src\prj\ide
make-2009.bat            # or: make-2006.bat
```

`make-2009.bat`:

1. loads the toolchain from `setenv.bat`;
2. runs `sync-ide.bat` to copy `src/ide` and `src/prj/ide` into `FUN_ROOT`;
3. runs `dcc32 funide.dpr` with the Fun unit search path and the IDE defines.

The resulting `funide.exe` is written to `<FUN_ROOT>\fun`, next to `fun.exe`.
Extra `dcc32` switches are passed through, e.g. `make-2009.bat -B`.

| Target          | Script                                  | Toolchain   |
| --------------- | --------------------------------------- | ----------- |
| Windows 32-bit  | `src/prj/ide/make-2006.bat`             | Delphi 2006 |
| Windows 32-bit  | `src/prj/ide/make-2009.bat`             | Delphi 2009 |

The IDE is Windows/VCL only, so there is no Linux or Free Pascal target.

---

## Cross-platform IDE2

`src/ide2` is the new IDE: a Monaco page served through fun-ui's `Ui2Proxy`,
with breakpoints, stepping, expression evaluation and selectable VS Code or
legacy funide debug keys, all handled by a Fun worker thread. It needs an
interpreter built with `-dIDE2`, which the regular Fun release does not ship.
The Fun revision is pinned in [`src/ide2/fun-ref.txt`](src/ide2/fun-ref.txt):

```text
<workspace>/fun       # checked out at that revision
<workspace>/fun-ui
<workspace>/funide    # this repository
```

A runnable IDE2 workspace has four pieces:

| Piece | Where |
| ----- | ----- |
| Fun runtime (`fun/funcmd`, `fun/lib`) | [fun releases](https://github.com/funlang/fun/releases), or build from source |
| fun-ui bridge (`fun/lib/lib-ui2-proxy.fun`, `js/`) | a [fun-ui](https://github.com/funlang/fun-ui) checkout |
| native window host | [fun-ui releases](https://github.com/funlang/fun-ui/releases); `src/ide2/fetch-host.sh` downloads it |
| `funcmd-ide2` | this repository's releases, or build it below |

The browser host (`app.fun`) needs only the fun-ui checkout. The native window
(`app-desktop.fun`) also needs the platform host library. `fetch-host.sh`
puts the Linux `.so` or the macOS `.dylib` into the sibling fun-ui checkout at
the path `app-desktop.fun` expects, and verifies the release checksum:

```sh
src/ide2/fetch-host.sh                 # latest fun-ui release
src/ide2/fetch-host.sh --tag v1.0.7    # a specific release
```

Both Linux architectures are covered: `fetch-host.sh` picks
`libui2webkitgtk-linux-x86_64.so` or `libui2webkitgtk-linux-arm64.so`.

Build the debugger-enabled interpreter and run the browser host:

```sh
cd ../fun
# Linux (x86_64 or arm64; the script only passes -Tlinux):
./src/prj/fun/make-linux-x86_64-ide2.sh
# Windows (64-bit, from a Windows shell):
#   src\prj\fun\make-win64-ide2.bat
#   -> funcmd-ide2.exe
# macOS (Fun has no FUN_IDE2 entry point there yet; the worker build plus
# -dIDE2 is the same define set):
FUN_THREADS=1 ./src/prj/fun/make-macos.sh -dIDE2
cd ../funide
src/ide2/run.sh
```

The build writes `fun/funcmd-ide2`. The same binary is attached to every
release as `funcmd-ide2-linux-x86_64`, `funcmd-ide2-linux-arm64`,
`funcmd-ide2-macos-arm64`, or `funcmd-ide2-macos-x86_64`, so an IDE2 checkout
does not need an FPC toolchain. On Windows the page runs through fun-ui's
`Ui2Proxy` window; the legacy Delphi IDE is still available separately.

### Continuous integration and releases

- `.github/workflows/ci.yml` builds `funcmd-ide2` on Linux (x86_64 and arm64)
  and macOS (arm64 and Intel) from the pinned Fun revision and runs the
  debugger smoke tests (`test-headless.fun`, `test-step.fun`, the recursion
  Step Over case and a `use` module breakpoint). A separate job checks the page
  JavaScript and the vendored Monaco/z-data assets without needing Fun.
- Pushing an annotated `v*` tag runs `.github/workflows/release.yml`, which
  creates the release from the tag annotation and attaches
  `funcmd-ide2-linux-x86_64`, `funcmd-ide2-linux-arm64`,
  `funcmd-ide2-macos-arm64` and `funcmd-ide2-macos-x86_64` plus their
  `.sha256` files. The assets can be backfilled with the `assets` workflow.
- `funide.exe` cannot be built on GitHub-hosted runners (Delphi, SynEdit and
  VirtualTrees are not available), and a bare exe is not a working install.
  The Windows IDE ships in the official package,
  [fun.zip](https://www.funlang.org/down/fun.zip), together with `fun.exe`,
  `lib/` and the installer. Every release page links to it instead of
  attaching a partial copy.

See [RELEASING.md](RELEASING.md) for the full checklist.

---

## Syntax highlighting grammar

`syntaxes/fun.tmLanguage.yaml` is the upstream source that GitHub Linguist
vendors (as a git submodule) to provide syntax highlighting for `.fun` files:

- `vendor/grammars/fun` submodule points at this repository
- `grammars.yml`: `vendor/grammars/fun: [source.fun]`
- `languages.yml`: the `Fun` entry's `tm_scope` is `source.fun`

---

## License

MIT. See [LICENSE](LICENSE).
