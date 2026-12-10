// Undo for the last build actions (Ctrl+Z). Not in the Roblox edition: a port addition (docs/SIM.md). The stack is
// session-only runtime (like the clipboard) and holds the player's own actions, newest last:
//   place / ghost build   -> picked up again (the building goes back to the backpack, contents too)
//   remove                -> placed again at the same cell and turn with its recipe / filter / limit (it costs
//                            the building item the remove refunded; contents stay in the backpack)
//   rotate                -> turned back
//   ghosts (stamp, ghost) -> the ghosts still waiting are cancelled
//   decon marks           -> unmarked
// A group (a dragged belt line, a cut, Shift+E) undoes as one step.
import { getBuilding, place, remove, rotate, setFilter, setRecipe } from './buildings';
import { bpCancel, deconUnmark } from './ghosts';
import type { Result } from './types';
import { at, type UndoEntry, type World } from './world';

const MAX_UNDO = 50;

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

/** Record one action (commands.ts calls this for every successful build command). */
export function pushUndo(w: World, e: UndoEntry): void {
  if (w.rt.undoOpen) {
    w.rt.undoOpen.list.push(e);
    return;
  }
  const st = (w.rt.undo ??= []);
  st.push(e);
  if (st.length > MAX_UNDO) st.splice(0, st.length - MAX_UNDO);
}

/** Actions between begin and end undo as one step (the game wraps a dragged line in these). */
export function beginUndoGroup(w: World, label: string): void {
  endUndoGroup(w);
  w.rt.undoOpen = { list: [], label };
}

export function endUndoGroup(w: World): void {
  const g = w.rt.undoOpen;
  if (!g) return;
  delete w.rt.undoOpen;
  if (g.list.length === 1) pushUndo(w, g.list[0]!);
  else if (g.list.length > 1) pushUndo(w, { k: 'group', list: g.list, label: g.label });
}

export function undoCount(w: World): number {
  return w.rt.undo?.length ?? 0;
}

function label(e: UndoEntry, w: World): string {
  const nm = (id: string): string => w.db.buildings.get(id)?.name ?? id;
  switch (e.k) {
    case 'place': return `place ${nm(e.id)}`;
    case 'remove': return `remove ${nm(e.id)}`;
    case 'rotate': return 'rotate';
    case 'ghosts': return e.gids.length === 1 ? 'ghost' : `${e.gids.length} ghosts`;
    case 'decon': return 'deconstruction marks';
    case 'group': return e.label;
  }
}

function revert(w: World, e: UndoEntry): number {
  switch (e.k) {
    case 'place': {
      // the same building, or the one an undone remove put back in its place (a new uid)
      let b = getBuilding(w, e.uid);
      if (!b) b = at(w, w.state.player.world, e.cx, e.cz);
      if (!b || b.id !== e.id || b.cx !== e.cx || b.cz !== e.cz) return 0;
      return remove(w, b.uid).ok ? 1 : 0;
    }
    case 'remove': {
      const r = place(w, e.id, e.cx, e.cz, e.rot);
      if (!r.ok) return 0;
      if (e.recipe) setRecipe(w, r.value, e.recipe);
      if (e.filter) setFilter(w, r.value, e.filter);
      const b = getBuilding(w, r.value);
      if (b && e.limit) b.limit = { ...e.limit };
      return 1;
    }
    case 'rotate': {
      if (!getBuilding(w, e.uid)) return 0;
      for (let i = 0; i < (4 - (e.turns % 4)) % 4; i++) rotate(w, e.uid);
      return 1;
    }
    case 'ghosts': {
      let n = 0;
      for (const gid of e.gids) if (w.state.logistics?.ghosts[gid] && bpCancel(w, gid).ok) n++;
      return n;
    }
    case 'decon':
      return deconUnmark(w, e.uids, e.nodes);
    case 'group': {
      let n = 0;
      for (let i = e.list.length - 1; i >= 0; i--) n += revert(w, e.list[i]!);
      return n;
    }
  }
}

/** Undo the newest action. Returns what was undone. */
export function undo(w: World): Result<string> {
  endUndoGroup(w);
  const st = w.rt.undo;
  const e = st?.pop();
  if (!e) return fail('Nothing to undo');
  const n = revert(w, e);
  if (n === 0) return fail(`Couldn't undo ${label(e, w)}: something changed there`);
  return ok(label(e, w));
}
