import { AREA_NAMES, num } from './ui.ts';

export type Result = { distance: number; ash: number; perfects: number; cause: string; area: number; cycle: number; seed: number; cleared: boolean; score: number };

const W = 1200, H = 675;
/** 倒れた瞬間の画面に成績を重ねて、1枚の絵にする */
export function makeCard(shot: HTMLCanvasElement | null, r: Result): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#0b0a0b';
  c.fillRect(0, 0, W, H);
  if (shot && shot.width) {
    const k = Math.max(W / shot.width, H / shot.height), w = shot.width * k, h = shot.height * k;
    c.drawImage(shot, (W - w) / 2, (H - h) / 2, w, h);
  }
  const g = c.createLinearGradient(0, 0, W * 0.75, 0);
  g.addColorStop(0, 'rgba(6,5,5,.93)');
  g.addColorStop(0.55, 'rgba(6,5,5,.7)');
  g.addColorStop(1, 'rgba(6,5,5,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const face = '"Shippori","Yu Mincho","Hiragino Mincho ProN",serif';
  const text = (s: string, x: number, y: number, size: number, color: string, gap = 0): void => {
    c.font = `${size}px ${face}`;
    c.fillStyle = color;
    if ('letterSpacing' in c) (c as unknown as { letterSpacing: string }).letterSpacing = `${gap}px`;
    c.fillText(s, x, y);
  };
  text('ASHRUN', 64, 96, 34, '#a39c8d', 10);
  text(r.cleared ? 'THE BELL IS SILENT' : 'THE BELL TOLLS', 60, 208, 70, r.cleared ? '#ffd9a0' : '#c94330', 4);
  text(r.cleared ? `${r.cycle + 1}周目を踏破` : `${AREA_NAMES[r.area]!}　死因　${r.cause}`, 64, 268, 28, '#d8d0c0');
  text(`${num(r.distance)} m`, 60, 412, 104, '#f2ecdf');
  const cols: [string, string][] = [['集めた遺灰', num(r.ash)], ['見切り', num(r.perfects)], ['スコア', num(r.score)]];
  cols.forEach(([k, v], i) => {
    text(k, 64 + i * 210, 498, 22, '#8d8678');
    text(v, 64 + i * 210, 544, 40, '#a9ded6');
  });
  text(`道の番号 ${r.seed}`, 64, 618, 22, '#8d8678');
  return cv;
}
/** 公開された場所で開かれているときだけ、同じ道に挑める住所を返す */
/** 他のページの枠の中では、保存・共有メニュー・自分の住所が使えない */
export const framed = window.self !== window.top;
export function wayLink(seed: number): string | null {
  if (framed || !/^https?:$/.test(location.protocol) || ['localhost', '127.0.0.1'].includes(location.hostname)) return null;
  const u = new URL(location.href);
  u.hash = '';
  u.search = '';
  u.searchParams.set('way', String(seed));
  return u.href;
}
export function shareText(r: Result): string {
  const head = r.cleared ? `【ASHRUN】${r.cycle + 1}周目を踏破` : `【ASHRUN】${AREA_NAMES[r.area]!}で死亡　死因 ${r.cause}`;
  return `${head}\n走った距離 ${num(r.distance)}m / 遺灰 ${num(r.ash)} / 見切り ${r.perfects} / スコア ${num(r.score)}\n道の番号 ${r.seed}`;
}
export function xLink(r: Result): string {
  const u = new URL('https://x.com/intent/post');
  u.searchParams.set('text', `${shareText(r)}\n#ASHRUN`);
  const link = wayLink(r.seed);
  if (link) u.searchParams.set('url', link);
  return u.href;
}
const toBlob = (cv: HTMLCanvasElement): Promise<Blob> => new Promise((ok, ng) => cv.toBlob((b) => (b ? ok(b) : ng(new Error('画像を作れなかった'))), 'image/png'));
export const canShare = !framed && typeof navigator.share === 'function';
export async function nativeShare(cv: HTMLCanvasElement, r: Result): Promise<void> {
  const file = new File([await toBlob(cv)], 'ashrun.png', { type: 'image/png' });
  const link = wayLink(r.seed);
  const data: ShareData = { text: shareText(r), ...(link ? { url: link } : {}) };
  await navigator.share(navigator.canShare?.({ files: [file] }) ? { ...data, files: [file] } : data);
}
export async function saveImage(cv: HTMLCanvasElement): Promise<void> {
  const url = URL.createObjectURL(await toBlob(cv));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ashrun-${Date.now()}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export async function copyText(r: Result): Promise<void> {
  await navigator.clipboard.writeText([shareText(r), wayLink(r.seed)].filter(Boolean).join('\n'));
}
