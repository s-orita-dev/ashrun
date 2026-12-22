// 計算して作った形の置き場。同じものは二度作らない。裏方が先に作ったものも、ここに届く。
const made = new Map<string, unknown>();
export function take<T>(key: string, make: () => T): T {
  if (!made.has(key)) made.set(key, make());
  return made.get(key) as T;
}
export const put = (key: string, value: unknown): void => { made.set(key, value); };
export const has = (key: string): boolean => made.has(key);
