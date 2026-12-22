export const STATS = {
  vigor: { name: '生命力', text: '最大体力が増える' },
  endurance: { name: '持久力', text: '最大スタミナが増える' },
  strength: { name: '筋力', text: 'ボスへの攻撃力が高まる' },
  faith: { name: '信仰', text: '灯瓶の回復量と、得る遺灰が増える' },
} as const;
export type StatId = keyof typeof STATS;
export type Stats = Record<StatId, number>;
export const STAT_IDS = Object.keys(STATS) as StatId[];
export const STAT_CAP = 20;

export const maxHp = (s: Stats): number => 100 + 9 * s.vigor;
export const maxStamina = (s: Stats): number => 100 + 7 * s.endurance;
export const power = (s: Stats): number => 1 + 0.09 * s.strength;
export const healRatio = (s: Stats): number => 0.42 + 0.02 * s.faith;
export const ashRatio = (s: Stats): number => 1 + 0.03 * s.faith;
export const soulLevel = (s: Stats): number => STAT_IDS.reduce((n, k) => n + s[k], 1);
export const levelCost = (s: Stats): number => Math.round(180 * 1.13 ** (soulLevel(s) - 1));
