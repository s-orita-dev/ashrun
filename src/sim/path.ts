import { BEAT_M, CORNER_R } from './config.ts';

export type Dir = -1 | 1;
export type Turn = { s: number; dir: Dir };
export type Pose = { x: number; z: number; h: number };
type Piece = { s0: number; pose: Pose; dir: Dir | 0 };

/** 道のりの距離 s を、世界の位置と向きに変える。向き h は three の rotation.y と同じ。 */
export class Path {
  private readonly pieces: Piece[] = [{ s0: 0, pose: { x: 0, z: 0, h: 0 }, dir: 0 }];
  /** 角を末尾に足す。分かれ道は選ばれてから足される。 */
  add(t: Turn): void {
    const last = this.pieces[this.pieces.length - 1]!;
    const at = straight(last.pose, t.s - last.s0);
    this.pieces.push({ s0: t.s, pose: at, dir: t.dir });
    this.pieces.push({ s0: t.s + BEAT_M, pose: arc(at, BEAT_M, t.dir), dir: 0 });
  }
  pose(s: number): Pose {
    let i = this.pieces.length - 1;
    while (i > 0 && this.pieces[i]!.s0 > s) i--;
    const p = this.pieces[i]!;
    return p.dir === 0 ? straight(p.pose, s - p.s0) : arc(p.pose, s - p.s0, p.dir);
  }
}
export function straight(p: Pose, d: number): Pose {
  return { x: p.x - Math.sin(p.h) * d, z: p.z - Math.cos(p.h) * d, h: p.h };
}
export function arc(p: Pose, d: number, dir: Dir): Pose {
  // dir=1 は右折。右折で h は減る。
  const cx = p.x + Math.cos(p.h) * CORNER_R * dir;
  const cz = p.z - Math.sin(p.h) * CORNER_R * dir;
  const h = p.h - (dir * d) / CORNER_R;
  return { x: cx - Math.cos(h) * CORNER_R * dir, z: cz + Math.sin(h) * CORNER_R * dir, h };
}
