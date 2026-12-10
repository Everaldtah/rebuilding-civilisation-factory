"""Building specs (id, name, kind, size, h, arc) read from the source game's Defs (read-only), or from
data/buildings.json when the data export exists. Heights in the source are studs; 1 cell = 4 studs."""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
def _src_defs():
    """Defs folder of the Roblox edition: $RC_SRC_DEFS, else <path in .rc-source>/src/ReplicatedStorage/Shared/Defs."""
    if os.environ.get("RC_SRC_DEFS"):
        return os.environ["RC_SRC_DEFS"]
    f = os.path.join(PROJECT, ".rc-source")
    base = open(f, encoding="utf-8").read().strip() if os.path.exists(f) else ""
    return os.path.join(base, "src", "ReplicatedStorage", "Shared", "Defs") if base else ""


SRC_DEFS = _src_defs()
STUDS_PER_CELL = 4.0

_RX_FIELD = {
    'id': re.compile(r'\bid\s*=\s*"([^"]+)"'),
    'name': re.compile(r'\bname\s*=\s*"([^"]+)"'),
    'kind': re.compile(r'\bkind\s*=\s*"([^"]+)"'),
    'size': re.compile(r'\bsize\s*=\s*\{\s*([\d.]+)\s*,\s*([\d.]+)\s*\}'),
    'h': re.compile(r'\bh\s*=\s*([\d.]+)'),
    'arc': re.compile(r'\barc\s*=\s*([\d.]+)'),
}


def _parse_luau(path):
    out = []
    if not os.path.exists(path):
        return out
    txt = open(path, encoding='utf-8').read()
    # each D({ ... }) / table entry with an id + size
    for m in re.finditer(r'\{[^{}]*?\bid\s*=\s*"[^"]+"[^{}]*?size\s*=\s*\{[^}]*\}[^{}]*?\}', txt, re.S):
        chunk = m.group(0)
        d = {}
        for k, rx in _RX_FIELD.items():
            mm = rx.search(chunk)
            if mm:
                d[k] = [float(mm.group(1)), float(mm.group(2))] if k == 'size' else mm.group(1)
        if 'id' in d and 'size' in d and 'h' in d:
            d['h'] = float(d['h'])
            d['arc'] = int(float(d.get('arc', 1)))
            out.append(d)
    return out


def load():
    j = os.path.join(PROJECT, "data", "buildings.json")
    specs = {}
    if os.path.exists(j):
        try:
            data = json.load(open(j, encoding='utf-8'))
            lst = data if isinstance(data, list) else data.get('list', data.get('buildings', []))
            for b in lst:
                specs[b['id']] = dict(id=b['id'], name=b.get('name', b['id']), kind=b.get('kind', 'machine'),
                                      size=list(b['size']), h=float(b['h']), arc=int(b.get('arc', 1)))
        except Exception:
            specs = {}
    if not specs:
        for p in ("Buildings.luau", "Space/SpaceBuildings.luau", "Space/Machines.luau"):
            for d in _parse_luau(os.path.join(SRC_DEFS, p)):
                specs.setdefault(d['id'], d)
    return specs


def cells(spec):
    """(w, d, h) in cells."""
    w, d = spec['size']
    return float(w), float(d), float(spec['h']) / STUDS_PER_CELL


if __name__ == '__main__':
    s = load()
    print(len(s))
    for k, v in s.items():
        print(k, v['kind'], v['size'], v['h'], v['arc'])
