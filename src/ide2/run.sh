#!/bin/sh
# Run the cross-platform Fun IDE2.
#
# Layout expected by default:
#   <workspace>/fun       kernel, built with FUN_IDE2=1 -> fun/fun/funcmd-ide2
#   <workspace>/fun-ui     bridge JavaScript and lib-ui2 host
#   <workspace>/funide     this repository
#
# Override the interpreter with FUNCMD=/path/to/funcmd-ide2.
set -e

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
FUNCMD="${FUNCMD:-$ROOT/../fun/fun/funcmd-ide2}"

if [ ! -x "$FUNCMD" ]; then
  echo "funcmd-ide2 not found: $FUNCMD" >&2
  echo "Build it first:" >&2
  echo "  cd $ROOT/../fun && ./src/prj/fun/make-linux-x86_64-ide2.sh" >&2
  exit 1
fi

cd "$ROOT"
exec "$FUNCMD" src/ide2/app.fun "$@"
