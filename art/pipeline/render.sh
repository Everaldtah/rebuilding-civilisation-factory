#!/usr/bin/env bash
# Render sprites headless through LoadGuard (one GPU-slot job, memory capped).
#   art/pipeline/render.sh --ids kiln,campfire [--force] [--quick]
#   art/pipeline/render.sh --arc 1
#   art/pipeline/render.sh --all
HERE="$(cd "$(dirname "$0")" && pwd)"
LG="$HOME/.loadguard/lg.exe"
exec "$LG" run --slot gpu --mem 8G --cpu 75 -- blender -b --factory-startup -t 8 -P "$HERE/render.py" -- "$@"
