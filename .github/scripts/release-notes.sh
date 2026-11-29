#!/bin/sh
# Write the body of a release: the annotated tag's message, then the shared
# footer from .github/release-footer.md.
#
# The release workflow uses this when it creates a release, and the assets
# workflow uses it to refresh an existing body after the asset set changes.
# Keeping the footer in one file is what makes the second path safe.
#
# Usage: sh .github/scripts/release-notes.sh v9.1.2 > notes.md

set -eu

tag="${1:?usage: release-notes.sh TAG}"
root="$(cd "$(dirname "$0")/../.." && pwd)"

# Checkout may have rewritten the local tag as lightweight; refetch the tag
# object from origin so the annotation is available.
git fetch --force --no-recurse-submodules origin "refs/tags/$tag:refs/tags/$tag" >/dev/null 2>&1 || true
if [ "$(git cat-file -t "refs/tags/$tag" 2>/dev/null || true)" != tag ]; then
    echo "release-notes: $tag is missing or is not an annotated tag" >&2
    exit 1
fi

# A tag object is headers, a blank line, then the annotation.
git cat-file -p "refs/tags/$tag" | sed -e '1,/^$/d'
printf '\n'
cat "$root/.github/release-footer.md"
