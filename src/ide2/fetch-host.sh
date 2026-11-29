#!/bin/sh
# Download the prebuilt fun-ui native window host for IDE2.
#
# IDE2 itself is a Fun page plus a dispatcher; the native window comes from
# fun-ui. Building that host needs GTK/WebKitGTK or Xcode, so fun-ui publishes
# it on its release page. This helper puts the right file where
# src/ide2/app-desktop.fun expects it:
#
#   Linux   libui2webkitgtk-linux-x86_64.so
#           -> ../fun-ui/src/prj/lib.webkitgtk/libui2webkitgtk.so
#   macOS   libui2wkwebview-macos-universal.dylib
#           -> ../fun-ui/src/prj/lib.wkwebview/libui2wkwebview.dylib
#
# It does not download the fun-ui checkout itself: IDE2 also loads fun-ui's
# JavaScript and .fun bridge from that checkout. Clone fun-ui beside this
# repository first (https://github.com/funlang/fun-ui).
#
# Usage:
#   src/ide2/fetch-host.sh                 # latest fun-ui release
#   src/ide2/fetch-host.sh --tag v1.0.6    # a specific release
#   src/ide2/fetch-host.sh --force         # replace an existing library
#
# Environment:
#   FUNUI_DIR   fun-ui checkout (default: ../fun-ui beside this repository)

set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
FUNUI="${FUNUI_DIR:-$(cd "$ROOT/.." && pwd)/fun-ui}"

usage() {
    sed -n '2,27p' "$0" | sed 's/^# \{0,1\}//'
}

TAG=""
FORCE=0
while [ $# -gt 0 ]; do
    case "$1" in
        --tag)   [ $# -ge 2 ] || { usage >&2; exit 2; }; TAG="$2"; shift 2 ;;
        --force) FORCE=1; shift ;;
        -h|--help) usage; exit 0 ;;
        *) echo "fetch-host: unknown argument: $1" >&2; usage >&2; exit 2 ;;
    esac
done

if [ ! -d "$FUNUI" ]; then
    echo "fetch-host: fun-ui checkout not found: $FUNUI" >&2
    echo "Clone https://github.com/funlang/fun-ui beside this repository, or set FUNUI_DIR." >&2
    exit 1
fi

os="$(uname -s)"
arch="$(uname -m)"
case "$os-$arch" in
    Linux-x86_64)
        asset="libui2webkitgtk-linux-x86_64.so"
        dest="$FUNUI/src/prj/lib.webkitgtk/libui2webkitgtk.so"
        ;;
    Linux-aarch64)
        # fun-ui publishes no Linux arm64 native host yet, so the desktop
        # window cannot be assembled here. The browser host needs no library.
        echo "fetch-host: fun-ui has no Linux arm64 native window host yet." >&2
        echo "Use the browser host on this platform: src/ide2/run.sh" >&2
        echo "Track native hosts at https://github.com/funlang/fun-ui/releases" >&2
        exit 1
        ;;
    Darwin-arm64|Darwin-x86_64)
        asset="libui2wkwebview-macos-universal.dylib"
        dest="$FUNUI/src/prj/lib.wkwebview/libui2wkwebview.dylib"
        ;;
    *)
        echo "fetch-host: unsupported platform: $os $arch" >&2
        echo "Supported: Linux x86_64, macOS arm64, macOS x86_64." >&2
        exit 1
        ;;
esac

if [ -f "$dest" ] && [ "$FORCE" -ne 1 ]; then
    echo "fetch-host: already present: $dest"
    echo "Use --force to replace it."
    exit 0
fi

if [ -z "$TAG" ]; then
    # releases/latest redirects to /releases/tag/<version>.
    TAG="$(curl -fsSL --max-time 20 -o /dev/null -w '%{url_effective}' \
        https://github.com/funlang/fun-ui/releases/latest | sed -n 's#.*/tag/##p')"
    if [ -z "$TAG" ]; then
        echo "fetch-host: cannot resolve the latest fun-ui release; pass --tag" >&2
        exit 1
    fi
fi

base="https://github.com/funlang/fun-ui/releases/download/$TAG"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/funide-host.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT INT TERM

echo "fetch-host: downloading $base/$asset"
curl -fsSL --retry 5 --retry-connrefused -o "$tmp/$asset" "$base/$asset"
curl -fsSL --retry 5 --retry-connrefused -o "$tmp/$asset.sha256" "$base/$asset.sha256"

(
    cd "$tmp"
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum -c "$asset.sha256"
    else
        shasum -a 256 -c "$asset.sha256"
    fi
)

mkdir -p "$(dirname "$dest")"
cp "$tmp/$asset" "$dest"
echo "fetch-host: installed $asset -> $dest"
echo
echo "Next: cd $ROOT && src/ide2/run.sh"
echo "For the native window: ../fun/fun/funcmd-ide2 src/ide2/app-desktop.fun"
echo "The IDE2 interpreter itself is a funide release asset (funcmd-ide2-*)."
