import { Platform } from 'react-native';

/**
 * Drives the launch screen in public/index.html (web only; it is plain HTML so
 * it shows before this code has downloaded). On iPhone/Android these do nothing.
 */

/** Long enough to read the welcome; short enough not to be in the way. */
const MIN_MS = 1800;
/** Never keep someone waiting on slow feeds: Home fills in the rest live. */
const MAX_WAIT_MS = 4000;

let finished = Platform.OS !== 'web' || typeof document === 'undefined';
let capped = false;

/** Fills the sonar ring and shows "9 of 22 spots". */
export function launchProgress(done: number, total: number) {
  if (finished || total <= 0) return;
  const bar = document.getElementById('launch-bar');
  // The ring's path is 100 long, so the offset is the percentage still to come.
  if (bar) bar.style.strokeDashoffset = `${100 - 100 * Math.max(0.02, Math.min(1, done / total))}`;
  const count = document.getElementById('launch-count');
  if (count) count.textContent = `${done} of ${total} spots`;
}

/** Call once the app's own screens can draw. Starts the longest-wait timer. */
export function launchMounted() {
  if (finished || capped) return;
  capped = true;
  setTimeout(finishLaunch, MAX_WAIT_MS);
}

/** Fades the launch screen out and hands the page to the app. Safe to call more than once. */
export function finishLaunch() {
  if (finished) return;
  finished = true;
  // performance.now() counts from when the page was opened.
  setTimeout(() => {
    document.getElementById('root')?.removeAttribute('inert');
    const el = document.getElementById('launch');
    if (!el) return;
    el.classList.add('done');
    setTimeout(() => {
      el.remove();
      document.getElementById('launch-style')?.remove();
    }, 400);
  }, Math.max(0, MIN_MS - performance.now()));
}
