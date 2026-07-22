#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/assets/idle-v3"
SOURCE="$OUT/source"
RAW="$OUT/raw"
KEYED="$OUT/keyed"
FRAMES="$OUT/frames"
TWEENS="$OUT/tweens"
FLOW_INPUT="$TWEENS/input"
FLOW_OUTPUT="$TWEENS/output"
CHROMA_TOOL="${CHROMA_TOOL:-$HOME/.codex/skills/.system/imagegen/scripts/remove_chroma_key.py}"

mkdir -p "$SOURCE" "$RAW" "$KEYED" "$FRAMES" "$FLOW_INPUT" "$FLOW_OUTPUT"
rm -f "$RAW"/*.png "$KEYED"/*.png "$FRAMES"/*.png "$FLOW_INPUT"/*.png "$FLOW_OUTPUT"/*.png

magick "$SOURCE/idle-8-sheet-chroma.png" \
  -crop 4x2@ +repage "$RAW/idle-%02d.png"

for index in 00 01 02 03 04 05 06 07; do
  python3 "$CHROMA_TOOL" \
    --input "$RAW/idle-$index.png" \
    --out "$KEYED/idle-$index.png" \
    --auto-key border \
    --soft-matte \
    --transparent-threshold 30 \
    --opaque-threshold 150 \
    --despill \
    --edge-contract 1 \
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
    -trim +repage \
    -resize x680 \
    -gravity south -background none -extent 600x819 \
    "$FRAMES/idle-$index.png"
done

# Frames 03 and 07 have narrower body crops, so the loop uses the six stable poses.
# Optical-flow interpolation follows the fur and facial movement without double images.
sequence=(0 1 2 5 6 4)
for position in 0 1 2 3 4 5; do
  index="${sequence[$position]}"
  cp "$FRAMES/idle-$(printf '%02d' "$index").png" \
    "$FLOW_INPUT/frame-$(printf '%02d' "$position").png"
done

cp "$FLOW_INPUT/frame-00.png" "$FLOW_INPUT/frame-06.png"
cp "$FLOW_INPUT/frame-01.png" "$FLOW_INPUT/frame-07.png"

ffmpeg -hide_banner -loglevel error \
  -framerate 2.5 -i "$FLOW_INPUT/frame-%02d.png" \
  -vf "minterpolate=fps=60:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1" \
  -frames:v 144 "$FLOW_OUTPUT/frame-%03d.png"

webp_args=(-loop 0 -min_size)
frame_index=0
for frame_path in "$FLOW_OUTPUT"/frame-*.png; do
  duration=17
  if ((frame_index % 3 == 2)); then duration=16; fi
  webp_args+=(-d "$duration" -lossless -m 6 "$frame_path")
  frame_index=$((frame_index + 1))
done
img2webp "${webp_args[@]}" -o "$OUT/idle-144.webp"

magick "$FRAMES"/idle-*.png \
  -thumbnail 110x150 \
  -background '#eef1f5' -alpha background \
  +append "$OUT/idle-8-preview.png"

echo "Built $OUT/idle-144.webp"
