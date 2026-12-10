#!/usr/bin/env bash
# Full pass: render every registered id on Modal (only stale ids render; only changed ids download), then pack locally,
# rebuild terrain tiles, the 32 px set and the contact sheet. Usage: art/pipeline/full_pass.sh [extra modal_render args]
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE/../.."
PYTHONIOENCODING=utf-8 modal run art/pipeline/modal_render.py --all "$@"
python "$HERE/pack.py"
python "$HERE/terrain_tiles.py" > /dev/null
python "$HERE/lo_set.py"
python "$HERE/contact_sheet.py"
python "$HERE/stats.py" | tail -1
