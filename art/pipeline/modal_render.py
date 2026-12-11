"""Sprite rendering on Modal (owner decision 2026-12-09: renders run on Modal, not on this PC).

One container renders ONE id (all variants, frames and the shadow pass) with the same Blender as local (5.1.2) and
the same render.py / rc/*.py, mounted at start-up (code edits never rebuild the image). Raw frames go to the Modal
Volume `rc-factory-sprites` under raw/<id>/ and are downloaded into art/out/raw/<id>/; then run pack.py locally.

Resumable: a cheap `plan` call runs `render.py --plan` against the volume, so only ids whose hash (builder source,
rig, library version, spec, options, samples, model file) changed are rendered, and only changed ids download.

  modal run art/pipeline/modal_render.py --ids kiln,water_wheel           # render (if stale) + download
  modal run art/pipeline/modal_render.py --all                            # everything registered
  modal run art/pipeline/modal_render.py --group terrain --device cpu
  modal run art/pipeline/modal_render.py --all --dry                      # show the plan only
  modal run art/pipeline/modal_render.py --bench cpu,t4,l4 --ids kiln,water_wheel,iron_belt   # measure, no download
  modal run art/pipeline/modal_render.py --download-only --all             # fetch what the volume has
Then: python art/pipeline/pack.py --ids <ids>   (or pack.py with no args for everything)
"""
import json
import os
import subprocess
import sys
import time

import modal

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
def _src_defs():
    # Defs folder of the Roblox edition: $RC_SRC_DEFS, else <path in the git-ignored .rc-source>/src/ReplicatedStorage/Shared/Defs
    if os.environ.get("RC_SRC_DEFS"):
        return os.environ["RC_SRC_DEFS"]
    f = os.path.join(ROOT, ".rc-source")
    base = open(f, encoding="utf-8").read().strip() if os.path.exists(f) else ""
    return os.path.join(base, "src", "ReplicatedStorage", "Shared", "Defs") if base else ""


SRC_DEFS = _src_defs()
LOCAL_RAW = os.path.join(ROOT, "art", "out", "raw")
BLENDER_URL = "https://download.blender.org/release/Blender5.1/blender-5.1.2-linux-x64.tar.xz"
VOLUME = "rc-factory-sprites"

# Modal list prices (USD per second) used for the cost figures printed here; check modal.com/pricing for changes.
PRICE = {"cpu_core": 0.0000131, "mem_gib": 0.00000222, "T4": 0.000164, "L4": 0.000222, "A10G": 0.000306,
         "L40S": 0.000542}
CPU_CORES = 16.0          # cpu container: physical cores
GPU_CORES = 4.0
MEM_MIB = 8192

app = modal.App("rc-factory-sprites")
vol = modal.Volume.from_name(VOLUME, create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("curl", "xz-utils", "libx11-6", "libxi6", "libxxf86vm1", "libxfixes3", "libxrender1", "libxext6",
                 "libgl1", "libegl1", "libglu1-mesa", "libxkbcommon0", "libsm6", "libice6", "libwayland-client0",
                 "libdbus-1-3", "libgomp1")
    .run_commands(f"curl -fsSL {BLENDER_URL} -o /tmp/b.tar.xz && mkdir -p /opt/blender && "
                  "tar -xJf /tmp/b.tar.xz -C /opt/blender --strip-components=1 && rm /tmp/b.tar.xz && "
                  "/opt/blender/blender -b --factory-startup --version")
    .env({"RC_OUT": "/vol/raw", "RC_SRC_DEFS": "/work/defs", "NVIDIA_DRIVER_CAPABILITIES": "all",
          "PYTHONDONTWRITEBYTECODE": "1"})
    .add_local_dir(HERE, "/work/art/pipeline",
                   ignore=["**/__pycache__/**", "**/*.pyc", "rc/_draft*", "*.log"])
    .add_local_file(os.path.join(ROOT, "data", "buildings.json"), "/work/data/buildings.json")
)
for _f in ("items.json", "space_items.json", "space_buildings.json", "sciencepacks.json"):   # item icons (rc/icons.py)
    if os.path.exists(os.path.join(ROOT, "data", _f)):
        image = image.add_local_file(os.path.join(ROOT, "data", _f), "/work/data/" + _f)
for _rel in ("Buildings.luau", "Items.luau", "Characters.luau", "Space/SpaceBuildings.luau", "Space/Machines.luau"):
    if os.path.exists(os.path.join(SRC_DEFS, _rel)):
        image = image.add_local_file(os.path.join(SRC_DEFS, _rel), "/work/defs/" + _rel)
if os.path.isdir(os.path.join(ROOT, "art", "characters")):
    image = image.add_local_dir(os.path.join(ROOT, "art", "characters"), "/work/art/characters")


def _threads():
    """Threads = the container's CPU quota (cgroup v2 cpu.max), not the host's core count."""
    try:
        q, p = open("/sys/fs/cgroup/cpu.max").read().split()
        if q != "max":
            return max(1, round(int(q) / int(p)))
    except Exception:
        pass
    return len(os.sched_getaffinity(0))


def _blender(args, env=None, out="/vol/raw"):
    e = dict(os.environ, RC_OUT=out, RC_THREADS=str(_threads()))
    e.update(env or {})
    cmd = ["/opt/blender/blender", "-b", "--factory-startup", "-P", "/work/art/pipeline/render.py", "--"] + args
    p = subprocess.run(cmd, env=e, capture_output=True, text=True)
    return p.returncode, p.stdout + p.stderr


@app.function(image=image, volumes={"/vol": vol}, cpu=2.0, memory=4096, timeout=900)
def plan(args: list, samples: int, shadow_samples: int, out: str = "/vol/raw") -> dict:
    vol.reload()
    rc, log = _blender(args + ["--plan"], {"RC_SAMPLES": str(samples), "RC_SHADOW_SAMPLES": str(shadow_samples)}, out)
    for line in log.splitlines():
        if line.startswith("[plan] "):
            return json.loads(line[7:])
    raise RuntimeError("plan failed:\n" + log[-4000:])


def _render(i, device, samples, shadow_samples, force, out):
    """Render one id, or a comma-joined chunk of small ids (item icons) in one Blender process; a chunk returns a
    list with one result per id (container wall time split evenly between them)."""
    vol.reload()
    t0 = time.time()
    env = {"RC_DEVICE": device, "RC_SAMPLES": str(samples), "RC_SHADOW_SAMPLES": str(shadow_samples)}
    ids = [x for x in i.split(",") if x]
    rc, log = _blender(["--ids", ",".join(ids)] + (["--force"] if force else []), env, out)
    wall = time.time() - t0
    vol.commit()
    lines = [x for x in log.splitlines() if x.startswith("[rc]") or "Error" in x or "Traceback" in x]
    dev = next((x.split("device ", 1)[1] for x in lines if "cycles device" in x), "CPU")
    failed = set()
    for x in lines:
        if x.startswith("[rc] FAILED:"):
            failed |= set(x.split(":", 1)[1].strip().split(","))
    res = []
    for k in ids:
        meta = None
        mp = os.path.join(out, k, "meta.json")
        if os.path.exists(mp):
            meta = json.load(open(mp))
        ok = (rc == 0 or len(ids) > 1) and k not in failed and meta is not None
        mine = [x for x in lines if k in x] if len(ids) > 1 else lines
        res.append(dict(id=k, ok=ok, wall=round(wall / len(ids), 1), device=dev, threads=_threads(),
                        log="\n".join(mine[-12:]), tail="" if ok else log[-3000:], hash=meta and meta.get("hash"),
                        frames=meta and len(meta.get("files", [])), render_s=meta and meta.get("total")))
    return res[0] if len(ids) == 1 else res


_common = dict(image=image, volumes={"/vol": vol}, memory=MEM_MIB, timeout=3600, retries=1, max_containers=40)


@app.function(cpu=CPU_CORES, **_common)
def render_cpu(i: str, samples: int, shadow_samples: int, force: bool = False, out: str = "/vol/raw") -> dict:
    return _render(i, "CPU", samples, shadow_samples, force, out)


@app.function(gpu="T4", cpu=GPU_CORES, **_common)
def render_t4(i: str, samples: int, shadow_samples: int, force: bool = False, out: str = "/vol/raw") -> dict:
    return _render(i, "OPTIX", samples, shadow_samples, force, out)


@app.function(gpu="L4", cpu=GPU_CORES, **_common)
def render_l4(i: str, samples: int, shadow_samples: int, force: bool = False, out: str = "/vol/raw") -> dict:
    return _render(i, "OPTIX", samples, shadow_samples, force, out)


@app.function(gpu="A10G", cpu=GPU_CORES, **_common)
def render_a10g(i: str, samples: int, shadow_samples: int, force: bool = False, out: str = "/vol/raw") -> dict:
    return _render(i, "OPTIX", samples, shadow_samples, force, out)


FUNCS = {"cpu": (render_cpu, None), "t4": (render_t4, "T4"), "l4": (render_l4, "L4"), "a10g": (render_a10g, "A10G")}


def cost(device, secs):
    fn, gpu = FUNCS[device]
    cores = GPU_CORES if gpu else CPU_CORES
    per_s = cores * PRICE["cpu_core"] + MEM_MIB / 1024 * PRICE["mem_gib"] + (PRICE[gpu] if gpu else 0.0)
    return secs * per_s


@app.function(image=image, volumes={"/vol": vol}, cpu=2.0, memory=4096, timeout=900)
def bundle(have: dict, remote_root: str = "raw", max_bytes: int = 120_000_000) -> dict:
    """Server-side half of download(): tar (no compression; PNGs are already compressed) the ids whose meta hash
    differs from `have` (id -> local hash or None). Returns {"tar": bytes, "ids": [...], "more": [...]} - ids that
    did not fit under max_bytes come back in "more" for the next call. One round trip instead of one per file."""
    import io
    import tarfile
    vol.reload()
    buf = io.BytesIO()
    done, more, size = [], [], 0
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for i, h in have.items():
            d = f"/vol/{remote_root}/{i}"
            mp = os.path.join(d, "meta.json")
            if not os.path.exists(mp):
                continue
            m = json.load(open(mp))
            if h and m.get("hash") == h:
                continue
            files = [f for f in m.get("files", []) if os.path.exists(os.path.join(d, f))]
            n = sum(os.path.getsize(os.path.join(d, f)) for f in files)
            if done and size + n > max_bytes:
                more.append(i)
                continue
            for f in files + ["meta.json"]:          # meta.json last: a partial extract never looks complete
                tf.add(os.path.join(d, f), arcname=f"{i}/{f}")
            done.append(i)
            size += n
    return {"tar": buf.getvalue(), "ids": done, "more": more}


def download(ids, remote_root="raw", local_root=LOCAL_RAW, refetch=()):
    """Fetch raw/<id>/ for ids whose remote meta hash differs from the local one, as tar bundles (bundle()).
    `refetch`: ids fetched regardless (a --force render of an unchanged hash, e.g. after a helper-only edit)."""
    import io
    import tarfile
    have = {}
    for i in ids:
        lmeta = os.path.join(local_root, i, "meta.json")
        h = None
        if os.path.exists(lmeta):
            try:
                h = json.load(open(lmeta)).get("hash")
            except Exception:
                pass
        have[i] = None if i in refetch else h
    n_ids = n_bytes = 0
    # parallel bundles of at most 30 ids each (one huge bundle hit the 900 s function timeout on a full pass)
    while have:
        keys = list(have)
        chunks = [{i: have[i] for i in keys[k:k + 30]} for k in range(0, len(keys), 30)]
        more, got = {}, 0
        for r in bundle.map(chunks, kwargs=dict(remote_root=remote_root, max_bytes=60_000_000),
                            return_exceptions=True, order_outputs=False):
            if isinstance(r, Exception):
                print(f"[modal] bundle failed: {r!r} (re-run with --download-only)")
                continue
            if r["tar"]:
                n_bytes += len(r["tar"])
                with tarfile.open(fileobj=io.BytesIO(r["tar"]), mode="r") as tf:
                    for mbr in tf.getmembers():
                        if not mbr.isfile() or mbr.name.startswith("/") or ".." in mbr.name:
                            continue
                        lp = os.path.join(local_root, *mbr.name.split("/"))
                        os.makedirs(os.path.dirname(lp), exist_ok=True)
                        tmp = lp + ".part"
                        with open(tmp, "wb") as f:
                            f.write(tf.extractfile(mbr).read())
                        os.replace(tmp, lp)
            n_ids += len(r["ids"])
            got += len(r["ids"])
            print(f"[modal] bundle: {len(r['ids'])} ids, {len(r['tar'] or b'') / 1e6:.1f} MB", flush=True)
            more.update({i: have[i] for i in r["more"]})
        have = more
        if not got:
            break
    print(f"[modal] downloaded {n_ids} ids, {n_bytes / 1e6:.1f} MB -> {local_root}", flush=True)


def download_slow(ids, remote_root="raw", local_root=LOCAL_RAW):
    """Fetch raw/<id>/ for ids whose remote meta hash differs from the local one (meta.json last, so a partial
    download never looks complete)."""
    from concurrent.futures import ThreadPoolExecutor

    def get(rpath, lpath):
        os.makedirs(os.path.dirname(lpath), exist_ok=True)
        tmp = lpath + ".part"
        with open(tmp, "wb") as f:
            for chunk in vol.read_file(rpath):
                f.write(chunk)
        os.replace(tmp, lpath)

    n_ids = n_files = n_bytes = 0
    for i in ids:
        rmeta = f"{remote_root}/{i}/meta.json"
        try:
            m = json.loads(b"".join(vol.read_file(rmeta)))
        except Exception:
            print(f"  {i}: nothing on the volume")
            continue
        lmeta = os.path.join(local_root, i, "meta.json")
        if os.path.exists(lmeta):
            try:
                if json.load(open(lmeta)).get("hash") == m.get("hash"):
                    continue
            except Exception:
                pass
        files = list(m.get("files", []))
        with ThreadPoolExecutor(8) as ex:
            list(ex.map(lambda f: get(f"{remote_root}/{i}/{f}", os.path.join(local_root, i, f)), files))
        get(rmeta, lmeta)
        n_ids += 1
        n_files += len(files)
        n_bytes += sum(os.path.getsize(os.path.join(local_root, i, f)) for f in files)
    print(f"[modal] downloaded {n_ids} ids, {n_files} files, {n_bytes / 1e6:.1f} MB -> {local_root}")


@app.local_entrypoint()
def main(ids: str = "", group: str = "", arc: str = "", all: bool = False, force: bool = False, dry: bool = False,
         device: str = "cpu", samples: int = 128, shadow_samples: int = 64, bench: str = "",
         download_only: bool = False, chunk: int = 24):
    args = []
    if ids:
        args += ["--ids", ids]
    for g in filter(None, group.split(",")):
        args += ["--group", g]
    for a in filter(None, arc.split(",")):
        args += ["--arc", a]
    if all:
        args += ["--all"]
    if not args:
        sys.exit("give --ids, --group, --arc or --all")

    if bench:
        # same ids on each device type, forced, into bench/<device>/ on the volume; prints time and cost per sprite
        rows = []
        id_list = [x for x in ids.split(",") if x]
        for dv in bench.split(","):
            fn, _ = FUNCS[dv]
            out = f"/vol/bench/{dv}"
            t0 = time.time()
            res = list(fn.map(id_list, kwargs=dict(samples=samples, shadow_samples=shadow_samples, force=True,
                                                    out=out), return_exceptions=True))
            for r in res:
                if isinstance(r, Exception):
                    print(f"[bench] {dv}: {r!r}")
                    continue
                rows.append((dv, r))
                print(f"[bench] {dv:<5} {r['id']:<18} ok={r['ok']} wall {r['wall']:>7.1f}s  render {r['render_s']}s  "
                      f"frames {r['frames']}  ${cost(dv, r['wall']):.4f}  ({r['device']}, {r['threads']} thr)")
                if not r["ok"]:
                    print(r["tail"])
            print(f"[bench] {dv} batch wall {time.time() - t0:.0f}s")
            download(id_list, f"bench/{dv}", os.path.join(ROOT, "art", "out", "bench", dv))
        tot = {}
        for dv, r in rows:
            t = tot.setdefault(dv, [0.0, 0.0, 0])
            t[0] += r["wall"]
            t[1] += cost(dv, r["wall"])
            t[2] += r["frames"] or 0
        for dv, (w, c, f) in tot.items():
            print(f"[bench] {dv:<5} total {w:.0f} container-s  ${c:.4f}  {f} frames  ${c / max(1, f) * 1000:.3f} per 1000 frames")
        return

    rendered = []
    p = plan.remote(args + (["--force"] if force else []), samples, shadow_samples)
    stale = [i for i, v in p.items() if v["stale"]]
    print(f"[modal] {len(p)} ids selected, {len(stale)} to render")
    if dry:
        print(",".join(stale))
        return
    if not download_only and stale:
        fn, _ = FUNCS[device]
        big = [i for i in stale if p[i]["group"] != "items"]
        small = [i for i in stale if p[i]["group"] == "items"]
        order = sorted(big, key=lambda i: -p[i]["work"])            # biggest first: shortest tail
        order += [",".join(small[k:k + chunk]) for k in range(0, len(small), chunk)]   # icons: chunks per container
        t0 = time.time()
        failed, spent, n_ids = [], 0.0, len(stale)
        for rr in fn.map(order, kwargs=dict(samples=samples, shadow_samples=shadow_samples, force=force),
                         return_exceptions=True, order_outputs=False):
            if isinstance(rr, Exception):
                print(f"[modal] exception {rr!r}")
                failed.append("?")
                continue
            for r in (rr if isinstance(rr, list) else [rr]):
                spent += cost(device, r["wall"])
                print(f"[modal] {r['id']:<26} ok={r['ok']} wall {r['wall']:>7.1f}s  frames {r['frames']}  "
                      f"${cost(device, r['wall']):.4f}  ({r['device']})", flush=True)
                if r["ok"]:
                    rendered.append(r["id"])
                else:
                    failed.append(r["id"])
                    print(r["log"] if isinstance(rr, list) else r["tail"])
        print(f"[modal] rendered {n_ids - len(failed)}/{n_ids} ids in {time.time() - t0:.0f}s wall, "
              f"estimated ${spent:.2f}" + (f"; FAILED: {','.join(failed)}" if failed else ""), flush=True)
    download(list(p.keys()), refetch=set(rendered) if force else set())
