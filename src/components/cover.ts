import { useEffect, useSyncExternalStore } from "react";

/*
 * Whether something on screen is drawn on its own paper (the mountain's
 * lifts, its cameras), so the sky steps away while it's up, and only while
 * it's actually showing: a camera that hasn't come leaves the sky be.
 */

let covers = 0;
const subscribers = new Set<() => void>();
const emit = () => subscribers.forEach((f) => f());

/** Cover the sky while `on` and mounted. */
export function useCover(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    covers++;
    emit();
    return () => {
      covers--;
      emit();
    };
  }, [on]);
}

/** Whether anything covers the sky now. */
export function useCovered(): boolean {
  return useSyncExternalStore(
    (f) => {
      subscribers.add(f);
      return () => subscribers.delete(f);
    },
    () => covers > 0,
    () => false,
  );
}
