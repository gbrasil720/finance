// The prototype's motion: Web Animations on real DOM nodes, so React keeps
// rendering plain markup. Every helper is a no-op under reduced motion.
const settle = "cubic-bezier(0.22, 1, 0.36, 1)";

export const reduced = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

export function move(
  el: Element | null | undefined,
  frames: Keyframe[],
  duration = 240,
  delay = 0,
) {
  if (reduced() || !el) return;
  return el.animate(frames, {
    duration,
    delay,
    easing: settle,
    fill: "backwards",
  });
}

/** Slides in from (x, y) while fading in. */
export function arrive(
  el: Element | null | undefined,
  x: number,
  y: number,
  delay = 0,
) {
  move(
    el,
    [
      { transform: `translate(${x}px,${y}px)`, opacity: 0 },
      { transform: "translate(0,0)", opacity: 1 },
    ],
    240,
    delay,
  );
}

/**
 * A copy of `el` leaves in place while React swaps the real one: slides
 * against `dir`, or collapses. Kept inside .onb so its styles still apply.
 */
export function depart(
  el: Element | null | undefined,
  dir: number,
  collapse = false,
) {
  if (!el || reduced()) return;
  const root = el.closest(".onb");
  if (!root) return;
  root.querySelector(".leaving")?.remove();
  const r = el.getBoundingClientRect();
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  ghost.classList.add("leaving");
  Object.assign(ghost.style, {
    position: "fixed",
    pointerEvents: "none",
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    transformOrigin: "top",
    margin: "0",
  });
  ghost.removeAttribute("id");
  for (const n of ghost.querySelectorAll("[id]")) n.removeAttribute("id");
  root.append(ghost);
  const a = move(
    ghost,
    [
      { opacity: 0.85 },
      {
        transform: collapse ? "scaleY(.05)" : `translateX(${-24 * dir}px)`,
        opacity: 0,
      },
    ],
    160,
  );
  if (a) a.onfinish = a.oncancel = () => ghost.remove();
  else ghost.remove();
}

/** Counts the text of `el` up or down to `to`, formatted by `format`. */
export function count(
  el: HTMLElement & { tick?: number; last?: number },
  to: number,
  format: (n: number) => string,
) {
  cancelAnimationFrame(el.tick ?? 0);
  const start = performance.now();
  const from = el.last ?? 0;
  function tick(t: number) {
    const k = reduced() ? 1 : Math.min(1, (t - start) / 240);
    el.last = Math.round(from + (to - from) * (1 - (1 - k) ** 4));
    el.textContent = format(el.last);
    if (k < 1) el.tick = requestAnimationFrame(tick);
  }
  tick(start);
}
