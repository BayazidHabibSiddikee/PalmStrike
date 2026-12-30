#!/usr/bin/env bash
# Build a LOCAL release candidate with explicitly supplied, authorized assets.
# This never deploys, copies credentials, or changes the existing web game.
set -euo pipefail
root="$(cd "$(dirname "$0")" && pwd)"
if [ "$#" != 2 ]; then
  echo "Usage: bash build-web.sh <local asset directory> <new output directory>" >&2; exit 2
fi
assets="$(cd "$1" && pwd)"
out="$(realpath -m "$2")"
if [ -e "$out" ]; then echo "Refusing to overwrite existing output" >&2; exit 2; fi
test -f "$assets/space-suit.vrm"
test -f "$assets/hand-ai/0.10.35/hand_landmarker.task"
(cd "$assets/arenas" && sha256sum -c "$root/verification/arenas/sha256.txt")
echo "9589c956013410361264d961e973243c903a82fff281cbb3879cf00dfa048c65  $assets/space-suit.vrm" | sha256sum -c -
echo "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1  $assets/hand-ai/0.10.35/hand_landmarker.task" | sha256sum -c -
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/project/assets/private" "$tmp/output" "$tmp/camera"
cp "$root"/{rig.gd,duel_rules.gd,end_orientation.gd,mobile_controls.gd,render_budget.gd,main.tscn,project.godot,export_presets.cfg} "$tmp/project/"
cp "$assets/space-suit.vrm" "$tmp/project/assets/private/"
sed -i '0,/^include_filter=""$/s//include_filter="assets\/private\/*.vrm"/' "$tmp/project/export_presets.cfg"
cp -r "$root/camera/"{src,package.json,package-lock.json,vite.config.mjs} "$tmp/camera/"
(cd "$tmp/camera" && npm ci --no-audit --no-fund && RIG_WEB_OUTPUT="$tmp/output/camera" npx --no-install vite build --config vite.config.mjs)
cp "$root/web/arena-loader.mjs" "$tmp/output/camera/"
mkdir -p "$tmp/output/arenas"
for id in mountain_dojo sky_shrine dark_arena amber_aqueduct frostbell_monastery; do
  cp -L "$assets/arenas/$id.glb" "$tmp/output/arenas/"
done
mkdir -p "$tmp/output/hand-ai/0.10.35"
cp "$assets/hand-ai/0.10.35/hand_landmarker.task" "$tmp/output/hand-ai/0.10.35/"
cp -r "$tmp/camera/node_modules/@mediapipe/tasks-vision/wasm" "$tmp/output/hand-ai/0.10.35/"
godot --headless --path "$tmp/project" --export-release 'Web Rig Lab' "$tmp/output/index.html"
node "$root/web/prepare-web.mjs" "$tmp/output"
if find "$tmp/output" -type f -size +26214400c | grep -q .; then echo 'Static asset too large' >&2; exit 1; fi
mkdir -p "$(dirname "$out")"
mv "$tmp/output" "$out"
echo "Local browser candidate: $out"
