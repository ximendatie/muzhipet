#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/assets/idle-v2"
SOURCE="$OUT/source"
RAW="$OUT/raw"
KEYED="$OUT/keyed"
FRAMES="$OUT/frames"
CHROMA_TOOL="${CHROMA_TOOL:-$HOME/.codex/skills/.system/imagegen/scripts/remove_chroma_key.py}"

mkdir -p "$SOURCE" "$RAW" "$KEYED" "$FRAMES"

magick "$SOURCE/idle-8-sheet-chroma.png" \
  -crop 4x2@ +repage "$RAW/idle-%02d.png"

for index in 00 01 02 03 04 05 06 07; do
  python3 "$CHROMA_TOOL" \
    --input "$RAW/idle-$index.png" \
    --out "$KEYED/idle-$index.png" \
    --auto-key border \
    --soft-matte \
    --transparent-threshold 34 \
    --opaque-threshold 145 \
    --despill \
    --edge-contract 2 \
    --force

  magick "$KEYED/idle-$index.png" \
    -alpha extract -threshold 2% \
    -define connected-components:keep=1 \
    -define connected-components:mean-color=true \
    -connected-components 8 "$KEYED/idle-$index-mask.png"

  magick "$KEYED/idle-$index.png" \
    \( "$KEYED/idle-$index-mask.png" -alpha copy \) \
    -compose DstIn -composite \
    -channel G -fx 'a < 0.99 ? min(g,max(r,b)) : g' +channel \
    "$KEYED/idle-$index-clean.png"

  magick "$KEYED/idle-$index-clean.png" \
    -gravity center -crop 270x443+0+0 +repage \
    -resize x760 \
    -gravity south -background none -extent 441x819 \
    "$FRAMES/idle-$index.png"
done

# Longer holds around the neutral pose, short holds through the blink.
magick \
  -delay 58 "$FRAMES/idle-00.png" \
  -delay 30 "$FRAMES/idle-01.png" \
  -delay 14 "$FRAMES/idle-02.png" \
  -delay 10 "$FRAMES/idle-03.png" \
  -delay 16 "$FRAMES/idle-04.png" \
  -delay 34 "$FRAMES/idle-05.png" \
  -delay 28 "$FRAMES/idle-06.png" \
  -delay 52 "$FRAMES/idle-07.png" \
  -loop 0 -dispose background "$OUT/idle-8.webp"

magick "$FRAMES"/idle-*.png \
  -thumbnail 110x205 \
  -background '#eef1f5' -alpha background \
  +append "$OUT/idle-8-preview.png"

echo "Built $OUT/idle-8.webp"
