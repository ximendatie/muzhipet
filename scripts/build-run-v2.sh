#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/assets/run-v2"
SOURCE="$OUT/source"
RAW="$OUT/raw"
KEYED="$OUT/keyed"
FRAMES="$OUT/frames"
CHROMA_TOOL="${CHROMA_TOOL:-$HOME/.codex/skills/.system/imagegen/scripts/remove_chroma_key.py}"

mkdir -p "$SOURCE" "$RAW" "$KEYED" "$FRAMES"

split_sheet() {
  local sheet="$1"
  local group="$2"
  local width height cell_width cell_height
  read -r width height < <(magick identify -format '%w %h\n' "$sheet")
  cell_width=$((width / 2))
  cell_height=$((height / 2))

  magick "$sheet" -crop "${cell_width}x${cell_height}+0+0" +repage "$RAW/${group}-0.png"
  magick "$sheet" -crop "${cell_width}x${cell_height}+${cell_width}+0" +repage "$RAW/${group}-1.png"
  magick "$sheet" -crop "${cell_width}x${cell_height}+0+${cell_height}" +repage "$RAW/${group}-2.png"
  magick "$sheet" -crop "${cell_width}x${cell_height}+${cell_width}+${cell_height}" +repage "$RAW/${group}-3.png"
}

split_sheet "$SOURCE/group-a-chroma.png" a
split_sheet "$SOURCE/group-b-chroma.png" b
split_sheet "$SOURCE/group-c-chroma.png" c

for group in a b c; do
  for index in 0 1 2 3; do
    python3 "$CHROMA_TOOL" \
      --input "$RAW/${group}-${index}.png" \
      --out "$KEYED/${group}-${index}.png" \
      --auto-key border \
      --soft-matte \
      --transparent-threshold 36 \
      --opaque-threshold 140 \
      --despill \
      --edge-contract 2 \
      --force

    # Keep the connected character silhouette only; this removes detached keying specks.
    magick "$KEYED/${group}-${index}.png" \
      -alpha extract -threshold 2% \
      -define connected-components:keep=1 \
      -define connected-components:mean-color=true \
      -connected-components 8 "$KEYED/${group}-${index}-mask.png"
    magick "$KEYED/${group}-${index}.png" \
      \( "$KEYED/${group}-${index}-mask.png" -alpha copy \) \
      -compose DstIn -composite \
      -channel G -fx 'a < 0.99 ? min(g,max(r,b)) : g' +channel \
      "$KEYED/${group}-${index}-clean.png"
  done
done

# The generated groups used different canvas margins. These fixed transforms normalize
# body scale while preserving within-group registration and the foot/suspension heights.
compose_frame() {
  local input="$1"
  local output="$2"
  local resize_width="$3"
  local y_offset="$4"
  magick "$input" \
    -resize "${resize_width}x" \
    -gravity center -background none -extent "500x330+0${y_offset}" \
    "$output"
}

frame=0
for spec in \
  'a-0 550 +2' 'a-1 550 +2' 'a-2 550 +2' 'a-3 550 +2' \
  'b-0 470 +1' 'b-1 470 +1' 'b-2 470 +1' 'b-3 470 +1' \
  'c-0 500 +1' 'c-1 500 +1' 'c-2 500 +1' 'c-3 500 +1'; do
  read -r name width y_offset <<< "$spec"
  printf -v filename 'run-%02d.png' "$frame"
  compose_frame "$KEYED/${name}-clean.png" "$FRAMES/$filename" "$width" "$y_offset"
  frame=$((frame + 1))
done

magick "$FRAMES"/run-*.png +append "$OUT/run-12-strip.webp"
magick "$FRAMES"/run-*.png -thumbnail 220x145 -background '#eef1f5' -alpha background +append "$OUT/run-12-preview.png"

echo "Built $OUT/run-12-strip.webp"
