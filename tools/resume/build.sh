#!/usr/bin/env bash
# Rebuild public/resume-atlas.pdf from resume-atlas.html.
#
# Uses Chrome's own print-to-PDF so the repo needs no extra dependency and the
# build hosts never install one. Needs network: the page pulls Lato from Google
# Fonts, and without it the type falls back and the layout no longer fits a page.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
src="$here/resume-atlas.html"
out="$(cd "$here/../.." && pwd)/public/resume-atlas.pdf"

chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
if [ ! -x "$chrome" ]; then
  echo "Chrome not found at: $chrome" >&2
  echo "Set CHROME=/path/to/chrome and run again." >&2
  exit 1
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# --virtual-time-budget lets the webfont arrive before the page is painted.
# No page size or margin is passed, so the @page rule in the HTML owns the
# sheet. Passing them here makes Chrome round the box in points and spill a
# blank second sheet from a layout that measures as fitting.
"$chrome" \
  --headless --disable-gpu --no-first-run --no-default-browser-check \
  --user-data-dir="$tmp/profile" \
  --no-pdf-header-footer \
  --virtual-time-budget=5000 \
  --print-to-pdf="$tmp/resume.pdf" \
  "file://$src" 2>/dev/null

pages="$(strings "$tmp/resume.pdf" | grep -c '/Type /Page$' || true)"
if [ "$pages" != "1" ]; then
  echo "Refusing to publish: expected 1 page, produced $pages." >&2
  echo "The layout has outgrown the sheet — shorten it, don't ship page 2." >&2
  exit 1
fi
if ! strings "$tmp/resume.pdf" | grep -q 'Lato-Regular'; then
  echo "Refusing to publish: Lato is not embedded, so the fonts fell back." >&2
  echo "Check the network connection and run again." >&2
  exit 1
fi

mv "$tmp/resume.pdf" "$out"
echo "wrote $out ($(wc -c < "$out" | tr -d ' ') bytes, 1 page, Lato embedded)"
