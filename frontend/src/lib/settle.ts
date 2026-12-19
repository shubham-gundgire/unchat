/**
 * Work that a press has set off and that has not finished yet.
 *
 * A press can change state that switches on an Every with `first`, which then
 * works something out and stores it (the other side's moves, a total, a
 * verdict). A request to the assistant that follows the press must carry that
 * result, so it waits here until every such run that is owed has finished.
 */
let owed = 0;
let waiters: (() => void)[] = [];

/** A run is owed. Returns the function that marks it finished; calling it twice counts once. */
export function oweRun(): () => void {
  owed++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    owed--;
    if (owed === 0) {
      const all = waiters;
      waiters = [];
      for (const w of all) w();
    }
  };
}

const frame = () =>
  new Promise<void>((resolve) => {
    // The screen has been drawn with the latest state and its effects have run. A hidden tab draws no frames.
    const t = setTimeout(resolve, 120);
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => { clearTimeout(t); setTimeout(resolve, 0); });
  });

/** Resolves once the screen shows the latest state and no run is owed, or after `limitMs` at the latest. */
export async function settled(limitMs = 4000): Promise<void> {
  const end = Date.now() + limitMs;
  for (let round = 0; round < 8 && Date.now() < end; round++) {
    await frame();
    await frame();
    if (owed === 0) return;
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, Math.max(0, end - Date.now()));
      waiters.push(() => { clearTimeout(t); resolve(); });
    });
  }
}
