/**
 * Device-local preferences in localStorage (not the database: adding columns
 * needs a migration through Lovable). Every component using a pref re-renders
 * when it changes, in this tab (Study and Settings) and in other tabs.
 */
import { useCallback, useSyncExternalStore } from "react";

const PREFIX = "desk-tutor:";
const EVENT = "desk-tutor:pref";

export type BoolPref = "whitelines" | "removeBackground";

/** Defaults: Whitelines paper and background removal are on. */
export const BOOL_PREF_DEFAULTS: Record<BoolPref, boolean> = {
  whitelines: true,
  removeBackground: true,
};

export function readBoolPref(name: BoolPref): boolean {
  try {
    const v = window.localStorage.getItem(PREFIX + name);
    return v === null ? BOOL_PREF_DEFAULTS[name] : v === "true";
  } catch {
    return BOOL_PREF_DEFAULTS[name]; // private mode, storage blocked, or no window (server)
  }
}

export function writeBoolPref(name: BoolPref, value: boolean) {
  try {
    window.localStorage.setItem(PREFIX + name, String(value));
  } catch {
    /* storage blocked: the change still applies until reload */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: name }));
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith(PREFIX)) onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage); // other tabs
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** [value, setValue] for a boolean pref; the server render uses the default. */
export function useBoolPref(name: BoolPref): [boolean, (v: boolean) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => readBoolPref(name),
    () => BOOL_PREF_DEFAULTS[name],
  );
  const set = useCallback((v: boolean) => writeBoolPref(name, v), [name]);
  return [value, set];
}
