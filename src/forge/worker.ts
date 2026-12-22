import { pack, perform } from './work.ts';
import type { Order, Reply } from './work.ts';

self.onmessage = (e: MessageEvent<Order>): void => {
  const move: Transferable[] = [];
  const reply: Reply = { id: e.data.id, out: pack(perform(e.data, e.data.detail), move) };
  (self as unknown as { postMessage(m: Reply, t: Transferable[]): void }).postMessage(reply, move);
};
