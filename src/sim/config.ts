// ゲームの手触りを決める数値はすべてここに集める。
// 1拍で進む距離を全編で固定する。地形も柱も敵の刃も拍の上に並ぶので、曲と必ず噛み合う。
export const BEAT_M = 6.2;
export const LANE_W = 2.0;
export const CORRIDOR_HALF = 3.2;
export const CORNER_R = BEAT_M / (Math.PI / 2); // 角はちょうど1拍で曲がりきる

export const TICK = 1 / 120;
export const AREA_COUNT = 3;
/** いま遊べる区域の数。次の面を開けるときは、ここを増やすだけでよい */
export const OPEN_AREAS = 2;
export const AREA_BPM = [112, 126, 140] as const;
export const CYCLE_BPM = 5;

export const LANE_TIME = 0.16;
export const JUMP_H = 1.8;
export const JUMP_BEATS = 1.25;
export const ROLL_BEATS = 1.2;
export const ROLL_LOW_FROM = 0.03; // 押してから伏せたとみなすまでの遅れ(秒)
export const INPUT_BUFFER = 0.24;

/** 攻撃は「押すべき拍」の半拍あとに届く */
export const CONTACT_LAG = 0.5;
/** 半拍ちょうど + この猶予(秒)以内に避け始めていれば「見切り」 */
export const PERFECT_EARLY = 0.11;
/** 縦の攻撃が列を決めるのは、届く何拍前か */
export const LOCK_BEATS = 1.0;
/** 強敵の縦斬りは、押す拍の丸1拍前に狙いを定める。空いた列を見てから動ける */
export const BOSS_LOCK_BEATS = 1.5;
/** 構え始めるのは、届く何拍前か */
export const TELL_BEATS = 2.5;

export const COST = { jump: 14, roll: 18 } as const;
export const STAMINA_REGEN = 44;
export const STAMINA_DELAY = 0.3;

export const TURN_EARLY = BEAT_M * 1.6; // 角の手前、曲がる入力を受け付け始める距離
export const TURN_LATE = 3.4; // 角に入ってから間に合う距離

export const HURT_INVULN = 1.0;
export const RALLY_TIME = 6;
export const BEAST_TIME = 6;
export const VIALS = 2;
export const VIAL_AT = 0.34;

export const DMG = { obstacle: 28, crash: 38, fall: 50, thrall: 28, knight: 40, hound: 28, boss: 46, beast: 12 } as const;
export const AREA_DMG = [1, 1.25, 1.5] as const;
export const REWARD = { wisp: 4, thrall: 24, hound: 30, knight: 60 } as const;
export const BOSS_REWARD = [600, 1200, 2400] as const;
