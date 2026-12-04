# Fun IDE2

Cross-platform IDE prototype for Fun. The editor is Monaco, the browser bridge
is fun-ui's `Ui2Proxy`, and the debugged script runs on a shared-nothing worker
thread provided by the kernel's IDE2 build.

This directory is the official home of the new IDE. It intentionally does not
replace the legacy Delphi IDE in `../ide`.

## Layout

```text
src/ide2/
  app.fun              host: Ui2Proxy in an external browser
  app-desktop.fun      host: native GTK/WebKit window (Ui2Form)
  ide-dispatcher.fun   shared jCAL dispatcher + Worker.debug forwarding
  run.sh               launcher, builds the expected sibling layout
  test-headless.fun    kernel-only smoke test: breakpoint + eval + continue
  test-step.fun        kernel-only smoke test: over / into / out
  test-step-recursion.fun  kernel-only: Step Over stays in the caller frame
  test-multifile.fun   kernel-only: breakpoint in a `use` module
  test-include.fun     fixture used by test-multifile.fun
  www/
    index.html         IDE chrome
    css/ide.css        layout and decorations
    js/ide.js          Monaco setup, breakpoints, event polling
    js/languages.js    Fun / FD / z-data Monarch grammars (vendored)
    icon.png           Fun logo used as the native window icon
    favicon.ico        browser tab icon (plus PNG and Apple touch sizes)
    vendor/            Monaco 0.31.1 and z-data (vendored, MIT)
```

## Build

The normal `funcmd` is untouched. IDE2 is a separate opt-in binary:

```sh
cd ../fun
# Linux:
./src/prj/fun/make-linux-x86_64-ide2.sh
# Windows (64-bit, from a Windows shell):
#   src\prj\fun\make-win64-ide2.bat
#   -> funcmd-ide2.exe
# macOS (Fun has no FUN_IDE2 entry point there yet; the worker build plus
# -dIDE2 is the same define set):
FUN_THREADS=1 ./src/prj/fun/make-macos.sh -dIDE2
```

That adds `-dIDE2 -dFunThreads -dUseCThreads` and writes
`fun/fun/funcmd-ide2`. The default build, its defines and its performance stay
the same. The Fun revision is pinned in [`fun-ref.txt`](fun-ref.txt); CI and
the release asset build use the same revision. Every funide release also
carries prebuilt `funcmd-ide2-linux-x86_64`, `funcmd-ide2-macos-arm64` and
`funcmd-ide2-macos-x86_64` assets, so this step is only needed when building
from source.

## Run

Expected workspace layout:

```text
<workspace>/fun
<workspace>/fun-ui
<workspace>/funide
```

The page, the `funcmd-ide2` binary and fun-ui are separate pieces. The
browser host (`app.fun`) needs the fun-ui checkout for its JavaScript and
`.fun` bridge. The native window also needs a prebuilt host library from
<https://github.com/funlang/fun-ui/releases>; the helper below downloads the
right one and verifies its checksum:

```sh
src/ide2/fetch-host.sh
```

Then, from this repository:

```sh
src/ide2/run.sh
```

The launcher `cd`s to the repository root (the page and static asset paths are
relative to it), prints the URL, and tries to open the default browser.
Set `FUNCMD` to use a different interpreter path.

To show the same page in the native window instead of a browser, use the
desktop host:

```sh
../fun/fun/funcmd-ide2 src/ide2/app-desktop.fun
```

It binds a fixed port (7802) and sets `requireWebview = true`, so a missing
host library is an error instead of a silent browser fallback. On Linux it
loads `libui2webkitgtk.so`, on macOS `libui2wkwebview.dylib`. The window closes
when the host exits. It defaults to a compact 800x480 window and uses the Fun
logo for the window/taskbar icon; the same icon is served as the browser
favicon by `app.fun`.

## What works

- Run / Stop, Continue, Step In, Step Over, Step Out.
- Breakpoints by clicking Monaco's glyph margin.
- Multi-file projects: tabs, a directory browser, and host-backed open/save.
  Paths are canonical, so breakpoints match the parser's module names.
- Selectable debug keys in the toolbar: VS Code (`F11` into, `F10` over,
  `Shift+F11` out, `F9` breakpoint) or the legacy Win32 funide layout
  (`F7` into, `F8` over, `F10` out, `F4` breakpoint). `F5` runs/continues and
  `Shift+F5` stops in both. The choice persists in `localStorage`.
- Current line highlight, call stack (click a frame to open its file), output
  pane, expression evaluation while paused.
- Resizable panes: drag the side-pane edge, the Files and Call stack dividers,
  or the Output top edge. Sizes persist in `localStorage`; double-click a
  divider (or focus it and press Enter) to restore the default.
- Breakpoints can be toggled while the script is paused or running.
- Dirty buffers are written before Run, because `use` reads sibling files from
  disk. Editor content, tabs and theme persist in `localStorage`.

## Prototype limits

- Files are addressed by path through the host; the browser's file picker can
  still import a buffer, but it only knows the basename until it is saved.
- A new file must be written once before it can be `use`d by another module.
- Child workers created by the debugged script are not debugged.
- A script blocked in a long native call cannot be interrupted until that call
  returns. Cooperative cancellation stops at trace and loop/function safe
  points.
- The host is single-session. Stop the current run before starting another.

## Kernel protocol

`Worker.debug(source, sourceName, entry, payload, breakpoints)` starts a worker
with a `TDebugSession`. The session exposes short text commands through
`dbgCmd` and newline-delimited JSON events through `dbgPoll`:

```text
continue | into | over | out | stop
bp <path> <line> <0|1>
eval <id> <expression>
```

Events: `started`, `paused`, `resumed`, `output`, `eval`, `done`, `stopped`,
`error`. Runtime access (snapshots, evaluation) happens only on the worker
thread; the UI thread only sees strings.

The page also calls the host dispatcher directly for project files:

```text
read <path>       -> { ok, path, text }     canonical absolute path
write <path> <s>  -> { ok, path }           UTF-8 without BOM
mkdir <path>      -> { ok, path }
list <path>       -> { ok, path, dirs, files }
```

Breakpoint paths are expanded with `ExpandFileName` on both sides; Windows
also lowercases them. Step Over records the pause call depth and ignores the
same AST node when it re-executes in a deeper recursive frame.

Run the kernel-only smoke tests from this repository's root:

```sh
../fun/fun/funcmd-ide2 src/ide2/test-headless.fun
../fun/fun/funcmd-ide2 src/ide2/test-step.fun
../fun/fun/funcmd-ide2 src/ide2/test-step-recursion.fun
../fun/fun/funcmd-ide2 src/ide2/test-multifile.fun
```
