// Autosave slot in localStorage via the sim's JSON save format (saveToJson / loadFromJson).
import { loadFromJson, saveToJson, type World } from '../sim/index';

export const SAVE_KEY = 'rc-factory:save:v1';

export function hasSave(): boolean {
  try {
    return localStorage.getItem(SAVE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Writes the world; returns the byte size, or an error message. */
export function writeSave(w: World): { ok: true; bytes: number } | { ok: false; error: string } {
  try {
    const json = saveToJson(w);
    localStorage.setItem(SAVE_KEY, json);
    return { ok: true, bytes: json.length };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function readSave(): World | undefined {
  try {
    const json = localStorage.getItem(SAVE_KEY);
    return json ? loadFromJson(json) : undefined;
  } catch (e) {
    console.warn('[save] could not load the autosave:', e);
    return undefined;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // storage unavailable: nothing to clear
  }
}
