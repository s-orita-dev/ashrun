import type { Verb } from './sim/run.ts';

const KEYS: Record<string, Verb> = { KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'jump', KeyS: 'roll', KeyW: 'roll' };
const SWIPE = 22; // この画素数だけ動いた瞬間に決まる。指を離すのは待たない

export function listen(on: { verb: (v: Verb) => boolean; escape: () => void; wake: () => void }): void {
  addEventListener('keydown', (e) => {
    on.wake();
    if (e.code === 'Escape') { on.escape(); return; }
    const v = KEYS[e.code];
    if (!v || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.repeat) { e.preventDefault(); return; }
    if (on.verb(v)) e.preventDefault();
  });
  let id: number | null = null, x = 0, y = 0;
  addEventListener('pointerdown', (e) => {
    on.wake();
    if (e.pointerType === 'mouse' || (e.target as Element).closest('button, a, img, input, label, .pane')) return;
    id = e.pointerId;
    x = e.clientX;
    y = e.clientY;
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x, dy = e.clientY - y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    on.verb(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'jump' : 'roll');
    id = null; // 一筆で一動作。続けて動くには指を置き直す
  });
  const end = (e: PointerEvent): void => { if (e.pointerId === id) id = null; };
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
  addEventListener('touchmove', (e) => { if (!(e.target as Element).closest('.pane')) e.preventDefault(); }, { passive: false });
  addEventListener('contextmenu', (e) => { if (!(e.target as Element).closest('img')) e.preventDefault(); });
}
