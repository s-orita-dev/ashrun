// 重い計算を裏方に振り分ける。裏方を使えない場所では、本体で順にこなす。
import Bench from './worker.ts?worker&inline';
import { perform, unpack } from './work.ts';
import type { Order, Reply, Task } from './work.ts';

/** 終わった順に done へ渡す。全部済むと解決する */
export async function forge(tasks: readonly Task[], detail: number, done: (t: Task, out: unknown) => void): Promise<void> {
  if (!tasks.length) return;
  const left = tasks.map((t, id) => ({ ...t, id }) as Task & { id: number }), open = new Set(left.map((t) => t.id));
  const finish = (id: number, out: unknown): void => { if (open.delete(id)) done(tasks[id]!, out); };
  const team: Worker[] = [];
  try {
    const size = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
    await new Promise<void>((ok, ng) => {
      for (let i = 0; i < size; i++) {
        const w = new Bench();
        team.push(w);
        const next = (): void => { const t = left.shift(); if (t) w.postMessage({ ...t, detail } satisfies Order); };
        w.onerror = (e) => ng(new Error(e.message || '裏方を起こせなかった'));
        w.onmessage = (e: MessageEvent<Reply>) => {
          finish(e.data.id, unpack(e.data.out));
          if (open.size) next(); else ok();
        };
        next();
      }
      // 埋め込み先の決まりで、黙って止められることがある
      setTimeout(() => { if (open.size === tasks.length) ng(new Error('裏方から返事がない')); }, 6000);
    });
  } catch (e) {
    console.warn('裏方を使えないため、本体で計算します', e);
    for (const id of [...open]) {
      finish(id, perform(tasks[id]!, detail));
      await new Promise((r) => setTimeout(r));
    }
  } finally {
    for (const w of team) w.terminate();
  }
}
