/**
 * Startup animation (rendered with MotionHarness from motion/splash). It covers the first
 * appearance hand-off, so the default shell never flashes before the saved one applies.
 * The variant follows the shell used last time; the overlay leaves once the clip has
 * played and the saved appearance is on screen.
 */
const SHELL_KEY = "tide.splash.shell";
const CLIP_MS = 2400;
const BACKGROUND: Record<string, string> = { lattice: "#07080A", lens: "#06112E" };

export function mountSplash(): void {
  const host = document.getElementById("tide-splash");
  if (!host) return;
  let shell = "lens";
  try { shell = localStorage.getItem(SHELL_KEY) === "lattice" ? "lattice" : "lens"; } catch { /* first launch */ }
  host.style.background = BACKGROUND[shell]!;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduce) {
    const clip = document.createElement("img");
    clip.className = "tide-splash-clip";
    clip.alt = "";
    clip.decoding = "sync";
    clip.src = `./assets/splash/splash-${shell}.webp`;
    host.append(clip);
  }
  const started = performance.now();
  const root = document.documentElement;
  let settledShell = false;
  const remember = () => {
    const current = root.dataset.shell;
    if (current !== "lens" && current !== "lattice") return;
    try { localStorage.setItem(SHELL_KEY, current); } catch { /* storage unavailable */ }
  };
  const watch = new MutationObserver(() => { settledShell = true; remember(); });
  watch.observe(root, { attributes: true, attributeFilter: ["data-shell", "data-color-mode"] });
  const leave = () => {
    host.classList.add("is-leaving");
    window.setTimeout(() => { watch.disconnect(); remember(); host.remove(); }, 480);
  };
  // Wait for the clip and for the saved appearance; never hold the app longer than 4 s.
  const check = () => {
    const elapsed = performance.now() - started;
    if ((elapsed >= (reduce ? 250 : CLIP_MS) && settledShell) || elapsed > 4000) leave();
    else window.setTimeout(check, 120);
  };
  window.setTimeout(check, reduce ? 250 : CLIP_MS);
}
