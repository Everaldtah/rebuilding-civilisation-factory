// The Versus raid arena (src/sim/raid.ts through src/game/versus.ts): drawn instead of the area while the player's
// body is in a raid, the way journey.ts draws a voyage. Top-down, procedural (no sprites needed): the defender's
// plate, props, vaults and the core, defences with their shield domes, Sentry Drones and guard mechs, the fighters,
// the raid fleet, shots / zaps / blasts / Dyson strikes, the pod, and a minimap. Wanted sprites: art/REQUESTS.md "Versus".
import type { RaidFx } from '../sim/raid';

export interface RaidStructDraw {
  key: string;
  id: string;
  kind: 'core' | 'vault' | 'defence';
  name: string;
  x: number;
  z: number;
  r: number;
  hp: number;
  hpMax: number;
  dead: boolean;
  vault: boolean;
  /** a shield dome generator's dome (pool share, radius) */
  dome?: { frac: number; radius: number };
  /** under a dome */
  domed?: boolean;
  /** fired within the last moment (aim point) */
  aim?: [number, number];
}

export interface RaidFighterDraw {
  key: string;
  side: 'raid' | 'def';
  name: string;
  x: number;
  z: number;
  hp: number;
  hpMax: number;
  shield: number;
  down: boolean;
  me: boolean;
  piloting: boolean;
  firing: boolean;
}

export interface RaidDraw {
  /** arena seconds */
  t: number;
  phase: 'approach' | 'lobby' | 'fight' | 'over';
  /** studs: the camera centre (my fighter, else the core) */
  cx: number;
  cz: number;
  /** CSS px per stud */
  zoom: number;
  radius: number;
  pod: [number, number];
  structs: RaidStructDraw[];
  props: { id: string; x: number; z: number; rot: number }[];
  guards: { key: string; kind: 'drone' | 'mech'; x: number; z: number; hp: number; hpMax: number; dead: boolean; stunned: boolean; aim?: [number, number] }[];
  fighters: RaidFighterDraw[];
  units: { id: number; kind: string; cls: string; x: number; z: number; hp: number; hpMax: number; dead: boolean; piloted: boolean; firing: boolean }[];
  /** effects with their age (seconds) */
  fx: { fx: RaidFx; age: number }[];
}

const COL = {
  ground: '#1c2420',
  plate: '#2a332c',
  grid: 'rgba(255,255,255,0.035)',
  ring: 'rgba(240,200,120,0.18)',
  prop: '#4a5148',
  propEdge: '#5d655b',
  vault: '#c9a24a',
  core: '#e6c25a',
  defence: '#7d8a96',
  dead: '#3a3a36',
  raid: '#5fb4ff',
  def: '#ff6a5a',
  me: '#ffffff',
  drone: '#ff9a6a',
  mech: '#d46050',
  unit: '#7fd0ff',
  dome: 'rgba(120,200,255,',
  hpBack: 'rgba(0,0,0,0.55)',
  hpRaid: '#6fd1ff',
  hpDef: '#ff7a64',
  hpStruct: '#f0c060',
  text: '#f3efe2',
};

/** Draws the arena; W/H are device pixels, dpr the device pixel ratio. */
export function drawRaid(g: CanvasRenderingContext2D, W: number, H: number, dpr: number, d: RaidDraw, now: number): void {
  g.save();
  const s = d.zoom * dpr;
  const ox = W / 2 - d.cx * s;
  const oy = H / 2 - d.cz * s;
  const X = (x: number) => ox + x * s;
  const Y = (z: number) => oy + z * s;
  // ground, the defender's plate, the raid ring
  g.fillStyle = COL.ground;
  g.fillRect(0, 0, W, H);
  g.fillStyle = COL.plate;
  g.beginPath();
  g.arc(X(0), Y(0), (d.radius + 60) * s, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = COL.grid;
  g.lineWidth = 1;
  const step = 40;
  const x0 = Math.floor((d.cx - W / 2 / s) / step) * step;
  const z0 = Math.floor((d.cz - H / 2 / s) / step) * step;
  g.beginPath();
  for (let x = x0; x < d.cx + W / 2 / s + step; x += step) {
    g.moveTo(X(x), 0);
    g.lineTo(X(x), H);
  }
  for (let z = z0; z < d.cz + H / 2 / s + step; z += step) {
    g.moveTo(0, Y(z));
    g.lineTo(W, Y(z));
  }
  g.stroke();
  g.strokeStyle = COL.ring;
  g.setLineDash([8 * dpr, 8 * dpr]);
  g.lineWidth = 2 * dpr;
  g.beginPath();
  g.arc(X(0), Y(0), d.radius * s, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  // the pod (raiders' drop point)
  const [px, pz] = d.pod;
  g.fillStyle = 'rgba(95,180,255,0.16)';
  g.beginPath();
  g.arc(X(px), Y(pz), 18 * s, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(95,180,255,0.7)';
  g.lineWidth = 2 * dpr;
  g.stroke();
  label(g, 'Drop pod', X(px), Y(pz) + 26 * s, dpr, 'rgba(180,220,255,0.85)');
  // props
  for (const p of d.props) {
    const r = 5 * s;
    g.save();
    g.translate(X(p.x), Y(p.z));
    g.rotate((p.rot * Math.PI) / 2);
    g.fillStyle = COL.prop;
    g.fillRect(-r, -r, r * 2, r * 2);
    g.strokeStyle = COL.propEdge;
    g.lineWidth = dpr;
    g.strokeRect(-r, -r, r * 2, r * 2);
    g.restore();
  }
  // shield domes (under everything that stands)
  for (const st of d.structs) {
    if (!st.dome || st.dead) continue;
    const a = 0.08 + 0.18 * st.dome.frac;
    g.fillStyle = `${COL.dome}${a.toFixed(3)})`;
    g.strokeStyle = `${COL.dome}${(0.25 + 0.5 * st.dome.frac).toFixed(3)})`;
    g.lineWidth = 2 * dpr;
    g.beginPath();
    g.arc(X(st.x), Y(st.z), st.dome.radius * s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  // structures
  for (const st of d.structs) {
    const x = X(st.x);
    const y = Y(st.z);
    const r = Math.max(4, st.r) * s;
    if (st.vault) {
      g.fillStyle = st.dead ? COL.dead : st.kind === 'core' ? COL.core : COL.vault;
      hex(g, x, y, r);
      g.fill();
      g.strokeStyle = st.dead ? '#222' : '#5a4518';
      g.lineWidth = 2 * dpr;
      g.stroke();
      if (!st.dead) {
        g.fillStyle = '#3b2c0c';
        hex(g, x, y, r * 0.45);
        g.fill();
      }
    } else {
      g.fillStyle = st.dead ? COL.dead : COL.defence;
      g.beginPath();
      g.arc(x, y, r * 0.8, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = st.dead ? '#222' : '#c8d2dc';
      g.lineWidth = 1.5 * dpr;
      g.stroke();
      if (!st.dead) {
        g.fillStyle = defenceTint(st.id);
        g.beginPath();
        g.arc(x, y, r * 0.38, 0, Math.PI * 2);
        g.fill();
        if (st.aim) {
          g.strokeStyle = defenceTint(st.id);
          g.lineWidth = 3 * dpr;
          const ang = Math.atan2(st.aim[1] - st.z, st.aim[0] - st.x);
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(ang) * r, y + Math.sin(ang) * r);
          g.stroke();
        }
      }
    }
    if (st.domed && !st.dead) {
      g.strokeStyle = 'rgba(140,210,255,0.8)';
      g.lineWidth = dpr;
      g.beginPath();
      g.arc(x, y, r * 1.15, 0, Math.PI * 2);
      g.stroke();
    }
    if (!st.dead && st.hp < st.hpMax) bar(g, x, y - r - 8 * dpr, Math.max(26 * dpr, r * 1.6), st.hp / st.hpMax, COL.hpStruct, dpr);
    if (st.vault) label(g, st.dead ? `${st.name} (breached)` : st.name, x, y + r + 12 * dpr, dpr, st.dead ? '#9a958a' : COL.text);
  }
  // the raid fleet
  for (const u of d.units) {
    if (u.dead) continue;
    const x = X(u.x);
    const y = Y(u.z);
    const r = (u.cls === 'colossus' ? 16 : u.cls === 'mech' ? 8 : 4) * s;
    g.fillStyle = u.piloted ? '#bde8ff' : COL.unit;
    g.strokeStyle = '#123044';
    g.lineWidth = 1.5 * dpr;
    g.beginPath();
    if (u.cls === 'squad') {
      g.arc(x, y, r, 0, Math.PI * 2);
    } else {
      g.moveTo(x, y - r);
      g.lineTo(x + r, y);
      g.lineTo(x, y + r);
      g.lineTo(x - r, y);
      g.closePath();
    }
    g.fill();
    g.stroke();
    if (u.hp < u.hpMax) bar(g, x, y - r - 6 * dpr, Math.max(18 * dpr, r * 1.8), u.hp / u.hpMax, COL.hpRaid, dpr);
  }
  // guards
  for (const gd of d.guards) {
    if (gd.dead) continue;
    const x = X(gd.x);
    const y = Y(gd.z);
    const r = (gd.kind === 'mech' ? 8 : 3.5) * s;
    g.fillStyle = gd.stunned ? '#9aa' : gd.kind === 'mech' ? COL.mech : COL.drone;
    g.strokeStyle = '#2a0f0a';
    g.lineWidth = 1.5 * dpr;
    g.beginPath();
    if (gd.kind === 'drone') {
      g.moveTo(x, y - r * 1.3);
      g.lineTo(x + r, y + r);
      g.lineTo(x - r, y + r);
      g.closePath();
    } else {
      g.rect(x - r, y - r, r * 2, r * 2);
    }
    g.fill();
    g.stroke();
    if (gd.hp < gd.hpMax) bar(g, x, y - r - 6 * dpr, Math.max(16 * dpr, r * 2), gd.hp / gd.hpMax, COL.hpDef, dpr);
  }
  // fighters
  for (const f of d.fighters) {
    const x = X(f.x);
    const y = Y(f.z);
    const r = Math.max(5 * dpr, 3.2 * s);
    if (f.down) {
      g.strokeStyle = f.side === 'raid' ? COL.raid : COL.def;
      g.lineWidth = 2 * dpr;
      g.globalAlpha = 0.6;
      g.beginPath();
      g.moveTo(x - r, y - r);
      g.lineTo(x + r, y + r);
      g.moveTo(x + r, y - r);
      g.lineTo(x - r, y + r);
      g.stroke();
      g.globalAlpha = 1;
      continue;
    }
    if (f.piloting) continue;
    if (f.me) {
      g.strokeStyle = 'rgba(255,255,255,0.7)';
      g.lineWidth = 2 * dpr;
      g.beginPath();
      g.arc(x, y, r * 2.1 + Math.sin(now * 4) * dpr, 0, Math.PI * 2);
      g.stroke();
    }
    if (f.shield > 0) {
      g.strokeStyle = 'rgba(150,220,255,0.85)';
      g.lineWidth = 2 * dpr;
      g.beginPath();
      g.arc(x, y, r * 1.5, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = f.side === 'raid' ? COL.raid : COL.def;
    g.strokeStyle = '#0b0f14';
    g.lineWidth = 2 * dpr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    bar(g, x, y - r - 8 * dpr, 30 * dpr, f.hp / Math.max(1, f.hpMax), f.side === 'raid' ? COL.hpRaid : COL.hpDef, dpr);
    label(g, f.name, x, y + r + 12 * dpr, dpr, f.me ? COL.me : COL.text);
  }
  // effects
  for (const { fx, age } of d.fx) drawFx(g, fx, age, X, Y, s, dpr);
  minimap(g, W, H, dpr, d);
  g.restore();
}

function drawFx(g: CanvasRenderingContext2D, fx: RaidFx, age: number, X: (x: number) => number, Y: (z: number) => number, s: number, dpr: number): void {
  switch (fx.type) {
    case 'shot': {
      const life = fx.style === 'melee' ? 0.18 : 0.25;
      if (age > life) return;
      const a = 1 - age / life;
      const col = fx.style === 'beam' ? `rgba(255,120,90,${a})` : fx.style === 'slug' ? `rgba(255,220,140,${a})` : fx.style === 'bolt' ? `rgba(160,220,255,${a})`
        : fx.side === 'def' ? `rgba(255,150,120,${a})` : `rgba(200,235,255,${a})`;
      g.strokeStyle = col;
      g.lineWidth = (fx.style === 'slug' ? 4 : fx.style === 'beam' ? 3 : 2) * dpr;
      g.beginPath();
      g.moveTo(X(fx.from[0]), Y(fx.from[1]));
      g.lineTo(X(fx.to[0]), Y(fx.to[1]));
      g.stroke();
      return;
    }
    case 'zap': {
      if (age > 0.3 || fx.pts.length < 2) return;
      g.strokeStyle = `rgba(170,200,255,${1 - age / 0.3})`;
      g.lineWidth = 2.5 * dpr;
      g.beginPath();
      g.moveTo(X(fx.pts[0]![0]), Y(fx.pts[0]![1]));
      for (let i = 1; i < fx.pts.length; i++) {
        const [ax, az] = fx.pts[i - 1]!;
        const [bx, bz] = fx.pts[i]!;
        const mx = (ax + bx) / 2 + ((i * 37) % 7) - 3;
        const mz = (az + bz) / 2 + ((i * 53) % 7) - 3;
        g.lineTo(X(mx), Y(mz));
        g.lineTo(X(bx), Y(bz));
      }
      g.stroke();
      return;
    }
    case 'pulse': {
      if (age > 0.6) return;
      g.strokeStyle = fx.color;
      g.globalAlpha = 1 - age / 0.6;
      g.lineWidth = 3 * dpr;
      g.beginPath();
      g.arc(X(fx.x), Y(fx.z), fx.r * s * (0.4 + age), 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
      return;
    }
    case 'blast': {
      if (age > 0.6) return;
      const a = 1 - age / 0.6;
      g.fillStyle = `rgba(255,170,80,${0.5 * a})`;
      g.beginPath();
      g.arc(X(fx.x), Y(fx.z), fx.r * s * (0.5 + age), 0, Math.PI * 2);
      g.fill();
      return;
    }
    case 'strike': {
      if (age > 0.8) return;
      const a = 1 - age / 0.8;
      g.strokeStyle = fx.side === 'raid' ? `rgba(255,230,140,${a})` : `rgba(255,200,90,${a})`;
      g.lineWidth = 6 * dpr * a + dpr;
      g.beginPath();
      g.moveTo(X(fx.x) - 140 * dpr, Y(fx.z) - 420 * dpr);
      g.lineTo(X(fx.x), Y(fx.z));
      g.stroke();
      g.fillStyle = `rgba(255,240,180,${0.6 * a})`;
      g.beginPath();
      g.arc(X(fx.x), Y(fx.z), 10 * s * (1 + age), 0, Math.PI * 2);
      g.fill();
      return;
    }
    default:
      return;
  }
}

function minimap(g: CanvasRenderingContext2D, W: number, H: number, dpr: number, d: RaidDraw): void {
  const size = 150 * dpr;
  const pad = 16 * dpr;
  const x0 = W - size - pad;
  const y0 = H - size - pad - 64 * dpr;
  const span = (d.radius + 160) * 2;
  const k = size / span;
  const cx = x0 + size / 2;
  const cy = y0 + size / 2 - 40 * k;
  g.fillStyle = 'rgba(10,14,12,0.72)';
  g.strokeStyle = 'rgba(240,220,170,0.35)';
  g.lineWidth = dpr;
  g.beginPath();
  g.rect(x0, y0, size, size);
  g.fill();
  g.stroke();
  g.save();
  g.beginPath();
  g.rect(x0, y0, size, size);
  g.clip();
  g.strokeStyle = 'rgba(240,200,120,0.3)';
  g.beginPath();
  g.arc(cx, cy, d.radius * k, 0, Math.PI * 2);
  g.stroke();
  for (const st of d.structs) {
    g.fillStyle = st.dead ? '#555' : st.vault ? COL.vault : COL.defence;
    const r = st.vault ? 3.5 * dpr : 2 * dpr;
    g.fillRect(cx + st.x * k - r, cy + st.z * k - r, r * 2, r * 2);
  }
  for (const gd of d.guards) {
    if (gd.dead) continue;
    g.fillStyle = COL.drone;
    g.fillRect(cx + gd.x * k - dpr, cy + gd.z * k - dpr, 2 * dpr, 2 * dpr);
  }
  for (const u of d.units) {
    if (u.dead) continue;
    g.fillStyle = COL.unit;
    g.fillRect(cx + u.x * k - 1.5 * dpr, cy + u.z * k - 1.5 * dpr, 3 * dpr, 3 * dpr);
  }
  for (const f of d.fighters) {
    if (f.down) continue;
    g.fillStyle = f.me ? '#fff' : f.side === 'raid' ? COL.raid : COL.def;
    g.beginPath();
    g.arc(cx + f.x * k, cy + f.z * k, (f.me ? 3.5 : 2.5) * dpr, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

function defenceTint(id: string): string {
  if (id.includes('tesla')) return '#9fc4ff';
  if (id.includes('coilgun')) return '#ffd27a';
  if (id.includes('sonic')) return '#b8ff9a';
  if (id.includes('emp')) return '#7af0ff';
  if (id.includes('dome')) return '#8fd8ff';
  if (id.includes('watchtower')) return '#e8b070';
  return '#cccccc';
}

function hex(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
}

function bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, frac: number, col: string, dpr: number): void {
  const h = 4 * dpr;
  g.fillStyle = COL.hpBack;
  g.fillRect(x - w / 2, y - h / 2, w, h);
  g.fillStyle = col;
  g.fillRect(x - w / 2, y - h / 2, w * Math.max(0, Math.min(1, frac)), h);
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, dpr: number, col: string): void {
  g.font = `${Math.round(11 * dpr)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 3 * dpr;
  g.strokeStyle = 'rgba(0,0,0,0.65)';
  g.strokeText(text, x, y);
  g.fillStyle = col;
  g.fillText(text, x, y);
}
