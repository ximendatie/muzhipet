#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/assets/walk"
SOURCE="$OUT/walk-12-sheet-chroma.png"
FRAMES="$OUT/walk12-frames"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/muzhipet-walk.XXXXXX")"
CHROMA_TOOL="${CHROMA_TOOL:-$HOME/.codex/skills/.system/imagegen/scripts/remove_chroma_key.py}"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/raw" "$WORK/keyed" "$WORK/clean" "$WORK/input" "$WORK/tweens" "$FRAMES"

magick "$SOURCE" -crop 4x3@ +repage "$WORK/raw/walk-%02d.png"

for index in 00 01 02 03 04 05 06 07 08 09 10 11; do
  python3 "$CHROMA_TOOL" \
    --input "$WORK/raw/walk-$index.png" \
    --out "$WORK/keyed/walk-$index.png" \
    --auto-key border \
    --soft-matte \
    --transparent-threshold 34 \
    --opaque-threshold 150 \
    --despill \
    --edge-contract 2 \
    --force

  magick "$WORK/keyed/walk-$index.png" \
    -alpha extract -threshold 2% \
    -define connected-components:keep=1 \
    -define connected-components:mean-color=true \
    -connected-components 8 "$WORK/mask-$index.png"

  magick "$WORK/keyed/walk-$index.png" \
    \( "$WORK/mask-$index.png" -alpha copy \) \
    -compose DstIn -composite \
    -channel G -fx 'a < 0.99 ? min(g,max(r,b)) : g' +channel \
    "$WORK/clean/walk-$index.png"

  magick "$WORK/clean/walk-$index.png" \
    -trim +repage \
    -resize 460x278 \
    -gravity south -background none -extent 500x330 \
    "$FRAMES/walk12-$index.png"
done

# Bidirectional motion estimation creates real in-between limb positions, not ghosted blends.
for index in 0 1 2 3 4 5 6 7 8 9 10 11; do
  cp "$FRAMES/walk12-$(printf '%02d' "$index").png" \
    "$WORK/input/frame-$(printf '%02d' "$index").png"
done
cp "$WORK/input/frame-00.png" "$WORK/input/frame-12.png"
cp "$WORK/input/frame-01.png" "$WORK/input/frame-13.png"
cp "$WORK/input/frame-02.png" "$WORK/input/frame-14.png"

ffmpeg -hide_banner -loglevel error \
  -framerate 16.666667 -i "$WORK/input/frame-%02d.png" \
  -vf "minterpolate=fps=60:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1" \
  -frames:v 43 "$WORK/tweens/walk-%02d.png"

webp_args=(-loop 0 -min_size)
frame_index=0
for frame_path in "$WORK/tweens"/walk-*.png; do
  duration=17
  if ((frame_index % 3 == 2)); then duration=16; fi
  webp_args+=(-d "$duration" -lossless -m 6 "$frame_path")
  frame_index=$((frame_index + 1))
done
img2webp "${webp_args[@]}" -o "$OUT/walk-43-smooth.webp"

echo "Built $OUT/walk-43-smooth.webp"
