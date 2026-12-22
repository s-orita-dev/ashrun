import { pick } from './rng.ts';
import type { Rng } from './rng.ts';

/** 遺物はその挑戦のあいだだけ効く。死ねば失う。 */
export const RELICS = {
  fang: { name: '吸血の指輪', text: '見切るたびに体力が回復する' },
  hand: { name: '墓守の指輪', text: '離れた遺灰を引き寄せる' },
  lung: { name: '斥候の指輪', text: 'スタミナの回復が速くなる' },
  knell: { name: '鐘楼の証', text: '見切りの受付が長くなる' },
  shield: { name: '砕けた騎士盾', text: '区間ごとに一度だけ攻撃を防ぐ' },
  blade: { name: '処刑者の砥石', text: 'ボスへの攻撃力が高まる' },
  greed: { name: '強欲者の指輪', text: '得る遺灰が増えるが、被ダメージも増える' },
  drop: { name: '灯守の小瓶', text: '灯瓶の所持数が一つ増える' },
  cloak: { name: '葬送の外套', text: '攻撃で取り戻せる体力が増える' },
  incense: { name: '獣避けの香', text: '背後の獣に噛まれない' },
  bone: { name: '石工の護符', text: '罠と壁の被ダメージを半減する' },
  oath: { name: '殉教者の証', text: '一度だけ死亡を防ぐ' },
} as const;
export type RelicId = keyof typeof RELICS;
export const RELIC_IDS = Object.keys(RELICS) as RelicId[];

export function offerRelics(r: Rng, owned: readonly RelicId[]): [RelicId, RelicId] {
  const pool = RELIC_IDS.filter((id) => !owned.includes(id));
  const a = pick(r, pool);
  return [a, pick(r, pool.filter((id) => id !== a))];
}
