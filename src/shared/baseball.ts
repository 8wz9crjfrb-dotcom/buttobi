// 野球（トバセ・ベースボール）：投げる・打つ・打球・判定・カウント・塁・イニングを計算する。
// 画面に依存しない決まった計算（同じ入力なら同じ結果）なので、あとでオンライン対戦にも使える。
//
// 座標（メートル）：ホームベースが原点。z = ピッチャーの方（外野）、x = 横（キャッチャーから見て右が +）、y = 高さ。
// 1イニングは表（チーム0が打つ）と裏（チーム1が打つ）で、どちらも3アウトで攻守交代。

import { Rng } from './rng';
import type { InputState } from './types';
import { BTN_A, BTN_B } from './types';

/** キャラごとの野球の性能（1〜5。3がふつう） */
export interface BBStats {
  /** 球の速さ */
  speed: number;
  /** 変化球の曲がり */
  brk: number;
  /** コントロール（大きいほど狙ったところへ） */
  control: number;
  /** ミート（ミートの丸の大きさ） */
  meet: number;
  /** パワー（打球の速さ） */
  power: number;
  /** 走力（塁を走る速さ） */
  run: number;
}

export const BB_STATS: Record<string, BBStats> = {
  guard: { speed: 3, brk: 2, control: 4, meet: 3, power: 4, run: 3 },
  hacker: { speed: 2, brk: 5, control: 4, meet: 4, power: 2, run: 2 },
  thief: { speed: 3, brk: 3, control: 3, meet: 5, power: 2, run: 5 },
  streamer: { speed: 4, brk: 3, control: 2, meet: 3, power: 4, run: 3 },
  dopa: { speed: 4, brk: 4, control: 1, meet: 3, power: 3, run: 4 },
  gacha: { speed: 3, brk: 4, control: 2, meet: 2, power: 5, run: 1 },
  courier: { speed: 5, brk: 2, control: 3, meet: 4, power: 2, run: 5 },
  ai: { speed: 3, brk: 4, control: 5, meet: 3, power: 3, run: 3 },
  trainer: { speed: 5, brk: 1, control: 2, meet: 2, power: 5, run: 2 },
  threeb: { speed: 3, brk: 3, control: 3, meet: 4, power: 3, run: 3 },
  menhera: { speed: 2, brk: 5, control: 3, meet: 3, power: 3, run: 2 },
};
export function bbStats(charId: string): BBStats {
  return BB_STATS[charId] ?? { speed: 3, brk: 3, control: 3, meet: 3, power: 3, run: 3 };
}

/** 走力（1〜5）による走る速さの倍率：3 がふつう、1つちがうごとに 6% */
export function bbRunK(charId: string): number {
  return 1 + (bbStats(charId).run - 3) * 0.06;
}

/** 固有技（ピッチャー） */
export type PitchSkill = 'lockon' | 'bug' | 'swap' | 'buzz' | 'full' | 'gacha' | 'express' | 'learn' | 'heavy' | 'shake' | 'chase';
/** 固有技（バッター） */
export type BatSkill = 'wall' | 'hack' | 'steal' | 'god' | 'tension' | 'gacha' | 'dash' | 'predict' | 'fullswing' | 'adlib' | 'cling';
/** キャラごとの持ち球・得意球（ストレートが得意なら球が速い、変化球が得意ならよく曲がる）・固有技 */
export interface BBRep {
  pitches: PitchKind[];
  fav: PitchKind | null;
  ps: PitchSkill;
  bs: BatSkill;
}
const ALL_PITCHES: PitchKind[] = ['straight', 'slider', 'curve', 'fork', 'shoot'];
export const BB_REP: Record<string, BBRep> = {
  guard: { pitches: ['straight', 'shoot', 'fork'], fav: 'shoot', ps: 'lockon', bs: 'wall' },
  hacker: { pitches: ['straight', 'slider', 'curve', 'fork'], fav: 'slider', ps: 'bug', bs: 'hack' },
  thief: { pitches: ['straight', 'slider', 'fork'], fav: 'fork', ps: 'swap', bs: 'steal' },
  streamer: { pitches: ['straight', 'slider', 'curve'], fav: 'straight', ps: 'buzz', bs: 'god' },
  dopa: { pitches: ['straight', 'shoot', 'fork'], fav: 'straight', ps: 'full', bs: 'tension' },
  gacha: { pitches: ALL_PITCHES, fav: null, ps: 'gacha', bs: 'gacha' },
  courier: { pitches: ['straight', 'shoot'], fav: 'straight', ps: 'express', bs: 'dash' },
  ai: { pitches: ['straight', 'slider', 'curve', 'fork'], fav: 'fork', ps: 'learn', bs: 'predict' },
  trainer: { pitches: ['straight', 'fork'], fav: 'straight', ps: 'heavy', bs: 'fullswing' },
  threeb: { pitches: ['straight', 'slider', 'shoot'], fav: 'shoot', ps: 'shake', bs: 'adlib' },
  menhera: { pitches: ['straight', 'slider', 'curve', 'fork'], fav: 'curve', ps: 'chase', bs: 'cling' },
};
export function bbRep(charId: string): BBRep {
  return BB_REP[charId] ?? { pitches: ALL_PITCHES, fav: null, ps: 'lockon', bs: 'wall' };
}
/** 右投げ・左投げ、右打ち・左打ち（キャラごと） */
export interface BBHand {
  thr: 'R' | 'L';
  bat: 'R' | 'L';
}
export const BB_HANDS: Record<string, BBHand> = {
  guard: { thr: 'R', bat: 'R' },
  hacker: { thr: 'L', bat: 'L' },
  thief: { thr: 'R', bat: 'L' },
  streamer: { thr: 'R', bat: 'R' },
  dopa: { thr: 'L', bat: 'R' },
  gacha: { thr: 'R', bat: 'L' },
  courier: { thr: 'R', bat: 'L' },
  ai: { thr: 'R', bat: 'R' },
  trainer: { thr: 'R', bat: 'R' },
  threeb: { thr: 'L', bat: 'L' },
  menhera: { thr: 'L', bat: 'L' },
};
export function bbHand(charId: string): BBHand {
  return BB_HANDS[charId] ?? { thr: 'R', bat: 'R' };
}
/** 「右投げ左打ち」などの表記 */
export function handText(charId: string): string {
  const h = bbHand(charId);
  return `${h.thr === 'R' ? '右' : '左'}投げ${h.bat === 'R' ? '右' : '左'}打ち`;
}
/** 固有球のもとになる球種（固有球を選ぶと、ほかの球種は選べない） */
export function skillBase(charId: string): PitchKind {
  const r = bbRep(charId);
  if (r.ps === 'bug' || r.ps === 'learn' || r.ps === 'chase') return r.fav && r.fav !== 'straight' ? r.fav : r.pitches[1] ?? 'straight';
  return 'straight';
}
export const PITCH_SKILLS: Record<PitchSkill, { name: string; desc: string }> = {
  lockon: { name: 'ロックオン', desc: 'ゾーンの四隅に吸い寄せられる（ぶれない）' },
  bug: { name: 'バグ球', desc: '途中で一瞬消え、球の来る所の予告もずれる' },
  swap: { name: 'すり替え', desc: 'ストレートに見せて、手元で大きく落ちる' },
  buzz: { name: 'バズ球', desc: '途中から急に加速する' },
  full: { name: '全開', desc: 'とても速いストレート。ただし少し荒れる' },
  gacha: { name: 'ガチャ球', desc: '投げるまで分からない。当たりは大きく曲がり、はずれは遅い棒球' },
  express: { name: '速達便', desc: '速いストレート。球の来る所の予告がぎりぎりまで出ない' },
  learn: { name: '学習球', desc: 'この試合で相手が空振りしたコースへ向かう（ぶれない）' },
  heavy: { name: '重い球', desc: '当てられても打球が飛びにくい' },
  shake: { name: 'シェイク', desc: '左右にゆらゆら揺れながら来る' },
  chase: { name: '追いかけ球', desc: 'バットから逃げるように曲がる' },
};
export const BAT_SKILLS: Record<BatSkill, { name: string; desc: string }> = {
  wall: { name: '鉄壁ブロック', desc: 'バットの当たる範囲が1.5倍' },
  hack: { name: 'ハッキング', desc: 'この球は曲がらない（相手の固有球も消える）' },
  steal: { name: '盗塁', desc: '1塁・2塁の走者が1つ先の塁へ進む（先の塁があいているときだけ。ホームには走らない）' },
  god: { name: '神回', desc: 'バットの芯が2倍の大きさ' },
  tension: { name: 'ハイテンション', desc: '振るタイミングの幅が2倍' },
  gacha: { name: 'ガチャ打法', desc: '当たると、3回に1回は大当たり（打球1.6倍）' },
  dash: { name: '快足', desc: 'ゴロがヒットになりやすい' },
  predict: { name: '予測', desc: '球の来る所が投げる前から分かる' },
  fullswing: { name: 'フルスイング', desc: '打球が1.2倍近く速い' },
  adlib: { name: 'アドリブ', desc: 'バットが球の方へ少し寄る' },
  cling: { name: '粘着', desc: '少し外れた空振りもファウルにする' },
};

/** その試合の個人成績（打つ：打数・安打・本塁打・四死球、投げる：対戦した打者・奪三振・被安打） */
export interface BBLine {
  ab: number;
  h: number;
  hr: number;
  bb: number;
  bf: number;
  k: number;
  ha: number;
}
const HIT_R = new Set<BBResult>(['single', 'double', 'triple', 'homer']);
export function bbLine(log: [number, BBResult, number][], slot: number): BBLine {
  const o: BBLine = { ab: 0, h: 0, hr: 0, bb: 0, bf: 0, k: 0, ha: 0 };
  for (const [b, r, p] of log) {
    if (b === slot) {
      if (r === 'walk' || r === 'hbp') o.bb++;
      else o.ab++;
      if (HIT_R.has(r)) o.h++;
      if (r === 'homer') o.hr++;
    }
    if (p === slot) {
      o.bf++;
      if (r === 'strikeout') o.k++;
      if (HIT_R.has(r)) o.ha++;
    }
  }
  return o;
}
/** MVP の点：打撃（単打1・二塁打2・三塁打3・本塁打4・四死球0.5）＋投球（奪三振1・打ち取り0.4・被安打-0.5）＋勝ったチーム1 */
export function bbMvpScore(log: [number, BBResult, number][], slot: number, won: boolean): number {
  let v = won ? 1 : 0;
  const W: Partial<Record<BBResult, number>> = { single: 1, double: 2, triple: 3, homer: 4, walk: 0.5, hbp: 0.5 };
  for (const [b, r, p] of log) {
    if (b === slot) v += W[r] ?? 0;
    if (p === slot) v += r === 'strikeout' ? 1 : HIT_R.has(r) ? -0.5 : r === 'walk' || r === 'hbp' ? -0.2 : 0.4;
  }
  return v;
}

/** その試合の MVP：勝ったチームの中で、点がいちばん高い人（引き分けは両チームから）。-1 = だれもいない */
export function bbMvp(g: { setup: BBSetup; log: [number, BBResult, number][]; winner: number }): number {
  let best = -1;
  let bestV = -Infinity;
  for (const p of g.setup.players) {
    if (g.winner >= 0 && p.team % 2 !== g.winner) continue;
    const won = g.winner >= 0 && p.team % 2 === g.winner;
    const v = bbMvpScore(g.log, p.slot, won) + (won ? 0.001 : 0);
    if (v > bestV) {
      bestV = v;
      best = p.slot;
    }
  }
  return best;
}

/** 野球の決まりと数値 */
export const BB = {
  /** ピッチャーが投げる位置と、ホームベースまでの距離 */
  releaseZ: 17.5,
  releaseY: 1.75,
  /** ストライクゾーン（ホームベースの上） */
  zone: { x: 0.27, y1: 0.48, y2: 1.12 },
  /** 狙い・ミートの丸を動かせる範囲 */
  aimX: 0.62,
  /** ここより内側（バッター側）に来た球はバッターに当たる（デッドボール） */
  hbpX: 0.6,
  /** ボール球を打ったときの弱まり方（ゾーンから1メートル外れるごと） */
  ballWeak: 3.2,
  aimY1: 0.12,
  aimY2: 1.55,
  /** 球の速さ（1フレームに進む距離。速さ3のとき）と、1段階ごとの差。変化球は少し遅い */
  pitchSpeed: 0.27,
  perSpeed: 0.025,
  breakSlow: 0.84,
  /** 変化球の曲がる量（ホームベースでのずれ。曲がり3のとき）と、1段階ごとの差 */
  brk: 0.18,
  perBrk: 0.02,
  /** 変化球が曲がり始める所（投げてからホームベースまでの割合）。手元で曲がるほど打ちにくい */
  breakStart: 0.3,
  /** 打つとき、球が来る所の予告を出し始める所（投げてからホームベースまでの割合） */
  arriveShow: 0.5,
  /** 予告をそれよりさらに早く出すフレーム数（0.5秒） */
  arriveEarly: 30,
  /** 打つとき、予告が出るこのフレーム数前にストライクゾーンの枠を消す */
  zoneHideLead: 6,
  /** 投球モーション：A を押してから球が手を離れるまで（フレーム） */
  windup: 40,
  /** 固有技のカットインを見せる間（フレーム）。固有球は投球モーションの前に、打者の固有技は投げられるまでの間に待つ */
  cutinT: 66,
  /** 固有技を使える回数（1試合・投げる固有球と打つ固有技それぞれ） */
  skillUses: 2,
  /** 得意球：変化球は曲がりがこの倍、ストレートは速さがこの倍 */
  favBreak: 1.1,
  favSpeed: 1.06,
  /** バットの当たる範囲（横長のだ円）：ミートの丸の半径に対する横・縦の大きさと、芯（いちばん強く飛ぶ所）の大きさ */
  batW: 2.1,
  batH: 0.63,
  sweet: 0.35,
  /** コントロールのぶれ（コントロール3のとき）と、1段階ごとの差 */
  wild: 0.07,
  perControl: 0.016,
  /** 狙い・ミートの丸を動かすいちばん速い速さ（1フレーム）と、速さが追いつく割合（なめらかに加速・減速する） */
  cursorMax: 0.042,
  cursorEase: 0.3,
  /** スティックの遊び（これより小さい傾きは動かない） */
  cursorDead: 0.1,
  /** 打球が地面ではねるときの、はね返り・転がるときの減り方と、落ちてから結果を出すまで（フレーム） */
  bounce: 0.42,
  roll: 0.78,
  rollT: 55,
  /** 転がる球が1フレームごとに遅くなる割合 */
  rollDecay: 0.985,
  /** ミートの丸の半径（ミート3のとき）と、1段階ごとの差 */
  meetR: 0.15,
  perMeet: 0.02,
  /** バットを振り始めてから当たるまで（フレーム）と、当たるタイミングの幅（これより外れると空振り） */
  swingDelay: 4,
  timingWin: 9,
  /** 打球の速さ（メートル/秒）：基本 + 当たりの良さ × 幅 × パワー */
  exitBase: 17,
  exitRange: 27,
  perPower: 0.07,
  /** 重力と空気抵抗（1秒あたり） */
  gravity: 9.8,
  /** 打球の時間の速さ（1.2 = 1.2倍の速さで飛ぶ。飛ぶ道と距離は同じ、落ちるまでの時間が短くなる） */
  ballTime: 1.2,
  drag: 0.035,
  /** フェンスまでの距離（両翼・センター） */
  fenceLine: 84,
  fenceCenter: 100,
  /** ファウルになる角度（度） */
  foulDeg: 45,
  /** 守備：走る速さ（m/秒）・打ってから動き出すまで（フレーム）・手が届く距離・空中で取れる高さ */
  fieldRun: 7.2,
  fieldReact: 22,
  catchR: 0.8,
  catchH: 2.0,
  /** 送球の速さ（m/秒）と、捕ってから投げるまで（フレーム） */
  throwV: 30,
  transfer: 20,
  /** 走者の速さ（m/秒）と、打ってから走り出すまで（フレーム）、次の塁を狙うときの余裕（フレーム） */
  runV: 7.4,
  runStart: 15,
  safeMargin: 20,
  /** 塁にいた走者が、送球より遅れてもこれ（フレーム）までなら次の塁へ突っ込む（際どいプレーで刺せることがある） */
  runnerDare: 10,
  /** タッチアップ：外野がフライを捕ってから投げるまでに足す時間（体勢を整える）と、走者が走る判断（送球よりこれ以上遅れそうなら走らない） */
  flyTransfer: 14,
  tagDare: 6,
  /** ダブルプレーで、塁で捕ってから1塁へ投げるまで（フレーム） */
  relayTransfer: 12,
  /** 内野がこの距離（m）より塁の近くで捕ったら、投げずに自分で塁を踏む */
  selfTagDist: 6,
  /** 内野ゴロの間に3塁走者がホームをねらう目安（フレーム）と、守備がタッチプレーでホームに投げる目安（フレーム） */
  runnerDare3: 40,
  tagMargin: 38,
  /** 塁と塁の間（m） */
  basePath: 20.03,
  /** 1イニングの打席の数（チームごと） */
  outsPerHalf: 3,
  /** 間の時間（フレーム） */
  readyT: 50,
  /** 試合の始まりの間（フレーム）：球場を空から見せる（flyT）と、プレイボールの合図 */
  openT: 400,
  flyT: 270,
  /** 延長戦の上限（イニング）：これを過ぎても同点なら引き分け */
  extraMax: 1,
  /** サヨナラのときに、結果を長めに見せる（フレーム） */
  walkoffT: 90,
  aimMax: 12 * 60,
  /** オンライン：遠くのバッターが「見送った」と知らせてこないとき、ホームベースを過ぎてから見送りにするまで（フレーム） */
  remoteWait: 50,
  callT: 55,
  resultT: 110,
  changeT: 110,
};

/** 球種 */
export type PitchKind = 'straight' | 'slider' | 'curve' | 'fork' | 'shoot';
export const PITCH_KINDS: PitchKind[] = ['straight', 'slider', 'curve', 'fork', 'shoot'];
export const PITCH_NAMES: Record<PitchKind, string> = { straight: 'ストレート', slider: 'スライダー', curve: 'カーブ', fork: 'フォーク', shoot: 'シュート' };
/**
 * 球種ごとの速さ（ストレートを1）と、ホームベースでの曲がり（曲がりの強さ1あたり。x = 横、y = 縦。右打ちのバッターから見て、
 * スライダー・カーブは外へ逃げる（x がマイナス）、シュートは内へ食い込む（x がプラス）、フォーク・カーブは落ちる）
 */
export const PITCH_SPECS: Record<PitchKind, { speed: number; x: number; y: number }> = {
  straight: { speed: 1, x: 0, y: 0 },
  slider: { speed: 0.88, x: -1, y: -0.25 },
  curve: { speed: 0.76, x: -0.55, y: -1.15 },
  fork: { speed: 0.86, x: 0, y: -1.1 },
  shoot: { speed: 0.92, x: 0.85, y: -0.3 },
};

export type BBPhase = 'ready' | 'aim' | 'pitch' | 'call' | 'hit' | 'result' | 'change' | 'end';
export type BBResult = 'single' | 'double' | 'triple' | 'homer' | 'walk' | 'hbp' | 'strikeout' | 'groundout' | 'flyout' | 'lineout' | 'fc' | 'dp';
export type BBCall = 'strike' | 'ball' | 'foul' | 'whiff';

export interface BBPlayer {
  slot: number;
  name: string;
  charId: string;
  costume?: string;
  cpu: boolean;
  /** CPU の強さ（1〜9） */
  level: number;
  team: number;
  /** 表示の色（オンラインで先攻・後攻を入れかえても、ロビーの赤・青のまま見せる） */
  color?: number;
}

export interface BBSetup {
  players: BBPlayer[];
  /** イニング数 */
  innings: number;
  /** 延長戦：同点のときに足すイニングの上限（0・なし = 延長しない） */
  extra?: number;
  /** 球場（広さ・フェンスの高さが変わる）。なし = いつもの球場 */
  park?: string;
  seed: number;
}

export type BBEvent =
  | { k: 'windup' }
  | { k: 'skill'; slot: number; bat: boolean; name: string; desc: string }
  | { k: 'pitch'; type: PitchKind }
  | { k: 'swing' }
  | { k: 'contact'; q: number; sweet?: boolean }
  | { k: 'call'; c: BBCall }
  | { k: 'result'; r: BBResult; runs: number; note?: string; walkoff?: boolean }
  | { k: 'change' }
  | { k: 'end' };

interface Vec {
  x: number;
  y: number;
  z: number;
}

export class Baseball {
  readonly setup: BBSetup;
  private rng: Rng;
  frame = 0;
  /** イニング（1〜）と表（0）・裏（1） */
  inning = 1;
  half = 0;
  /** この半イニングで何打席目か（0〜2） */
  pa = 0;
  balls = 0;
  strikes = 0;
  /** この半イニングのアウトの数（表示用。アウトでは交代しない） */
  outs = 0;
  bases: [boolean, boolean, boolean] = [false, false, false];
  /** 塁にいる人（slot。いなければ -1） */
  runners: [number, number, number] = [-1, -1, -1];
  score: [number, number] = [0, 0];
  /** イニングごとの点（スコアボード用）：[チーム][イニング-1] */
  lines: [number[], number[]] = [[], []];
  phase: BBPhase = 'ready';
  /** はじめはプレイボールの合図のぶん長く待つ */
  timer = BB.readyT + BB.openT;
  /** 打順：チームごとに、次に打つ人の番号 */
  private order: [number, number] = [0, 0];
  /** ピッチャーの狙い、バッターのミートの丸 */
  aim = { x: 0, y: 0.8 };
  cursor = { x: 0, y: 0.8 };
  /** 狙い・ミートの丸が動いている速さ（なめらかに動かすため） */
  private aimV = { x: 0, y: 0 };
  private cursorV = { x: 0, y: 0 };
  /** 投げた球の曲がる向き（-1・1 = 横、0 = 落ちる）と、速さ（1フレームに進む距離） */
  pitchSide = 0;
  pitchSpeed = 0;
  /** 打球が落ちてから結果を出すまで（はねて転がる間）。落ちたときに結果は決めておく */
  private landing: { left: number; result: BBResult | 'foul' } | null = null;
  /** 投げた球：最初の位置・速さ・曲がり（1フレームあたり）と、ホームベースに着くまでのフレーム数 */
  private p0: Vec = { x: 0, y: BB.releaseY, z: BB.releaseZ };
  private v0: Vec = { x: 0, y: 0, z: 0 };
  private acc: Vec = { x: 0, y: 0, z: 0 };
  pitchT = 0;
  pitchF = 60;
  pitchType: PitchKind = 'straight';
  /** ピッチャーが選んでいる球種（投げる前に選ぶ）と、固有球を使うか */
  choice: PitchKind = 'straight';
  choiceSkill = false;
  /** 固有技の残り回数（slot ごと）。投げる固有球と、打つ固有技は別々に数える */
  private skillLeft = new Map<number, number>();
  private batSkillLeft = new Map<number, number>();
  /** 投げている球の固有球（なければ null）と、この球でバッターが使っている固有技 */
  pitchSkill: PitchSkill | null = null;
  batSkill: BatSkill | null = null;
  /** ガチャ球の当たり・はずれ */
  gachaWin = false;
  /** バグ球：球が消えるフレームと、予告のずれ */
  vanish: [number, number] | null = null;
  fakeOff = { x: 0, y: 0 };
  private warp = false;
  private shakeAmp = 0;
  private chaseOn = false;
  /** バッターごとの空振りした所（学習球が使う） */
  private whiffs = new Map<number, { x: number; y: number }[]>();
  /** バットを振ったフレーム（振っていなければ -1） */
  swingAt = -1;
  /** 打球 */
  hitBall: Vec & { vx: number; vy: number; vz: number; landed: boolean; spray: number; launch: number; speed: number } = {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, landed: false, spray: 0, launch: 0, speed: 0,
  };
  /** 直前に振ったタイミングのずれ（フレーム。マイナス = 早い。振らなければ null）：「やや早い」などの表示用 */
  lastDiff: number | null = null;
  /** 直前の結果（表示用） */
  lastCall: BBCall | null = null;
  lastResult: BBResult | null = null;
  lastRuns = 0;
  /** 打席の結果の記録（自分の成績用）：[slot, 結果] */
  /** 打席の結果：[打った人, 結果, 投げた人] */
  log: [number, BBResult, number][] = [];
  events: BBEvent[] = [];
  private prevButtons = new Map<number, number>();
  /** 当たりを計算するための、ホームベースでの球の位置 */
  private plate = { x: 0, y: 0 };
  private resolved: BBResult | null = null;
  finished = false;
  /** サヨナラで終わった（最終回・延長の裏に後攻が勝ち越した） */
  walkoff = false;

  /** 球場の広さ */
  readonly park: BBPark;

  constructor(setup: BBSetup) {
    this.setup = setup;
    this.park = bbPark(setup.park);
    this.rng = new Rng(setup.seed);
    for (let t = 0; t < 2; t++) this.lines[t] = [];
    for (const p of setup.players) {
      this.skillLeft.set(p.slot, BB.skillUses);
      this.batSkillLeft.set(p.slot, BB.skillUses);
    }
  }

  /** 画面に出す、打者の固有技の残り回数。打者の固有技は投げるまで相手に知らせないので、相手チームから見たときは使う前の回数 */
  shownBatLeft(slot: number, viewerTeam: number): number {
    const n = this.skillsLeft(slot, 'bat');
    const hidden = this.batter.slot === slot && !!this.batSkill && this.batSkill !== 'steal' && (this.phase === 'ready' || this.phase === 'aim') && viewerTeam !== this.half;
    return n + (hidden ? 1 : 0);
  }
  /** 固有技の残り回数 */
  skillsLeft(slot: number, kind: 'pitch' | 'bat'): number {
    return (kind === 'pitch' ? this.skillLeft : this.batSkillLeft).get(slot) ?? 0;
  }
  private spendSkill(slot: number, kind: 'pitch' | 'bat'): boolean {
    const n = this.skillsLeft(slot, kind);
    if (n <= 0) return false;
    (kind === 'pitch' ? this.skillLeft : this.batSkillLeft).set(slot, n - 1);
    return true;
  }
  /** キャラの持ち球ごとの、ホームベースでの曲がり（得意球は大きい） */
  shiftOf(charId: string, kind: PitchKind): { x: number; y: number } {
    const r = bbRep(charId);
    const sh = pitchShift(kind, bbStats(charId).brk);
    const k = r.fav === kind && kind !== 'straight' ? BB.favBreak : 1;
    // 左投げは横の曲がりが逆（スライダーは x のプラスへ、シュートはマイナスへ）
    const side = bbHand(charId).thr === 'L' ? -1 : 1;
    return { x: sh.x * k * side, y: sh.y * k };
  }
  /** キャラの球種ごとの速さ（ストレートが得意なら速い） */
  speedOf(charId: string, kind: PitchKind): number {
    const r = bbRep(charId);
    return pitchSpeedOf(kind, bbStats(charId).speed) * (r.fav === 'straight' && kind === 'straight' ? BB.favSpeed : 1);
  }
  /** ピッチャー：固有球を使うかを切りかえる（投げる前だけ。残りがあるとき） */
  toggleSkill(slot: number): void {
    if (this.pitcher.slot !== slot || (this.phase !== 'ready' && this.phase !== 'aim')) return;
    if (!this.choiceSkill && this.skillsLeft(slot, 'pitch') <= 0) return;
    this.choiceSkill = !this.choiceSkill;
  }
  /** バッター：固有技を使う（ピッチャーが投げる前だけ。1球に1つ） */
  canBatSkill(slot: number): boolean {
    if (this.batter.slot !== slot || (this.phase !== 'ready' && this.phase !== 'aim') || this.batSkill || this.skillsLeft(slot, 'bat') <= 0) return false;
    if (bbRep(this.batter.charId).bs === 'steal' && !this.canSteal) return false;
    return true;
  }
  /** 盗塁できる走者がいるか（1塁か2塁にいて、先の塁があいている） */
  get canSteal(): boolean {
    const b = this.bases;
    return (b[1] && !b[2]) || (b[0] && (!b[1] || !b[2]));
  }
  useBatSkill(slot: number): void {
    if (!this.canBatSkill(slot)) return;
    const bs = bbRep(this.batter.charId).bs;
    this.spendSkill(slot, 'bat');
    this.batSkill = bs;
    if (bs === 'steal') {
      // 盗塁は使った瞬間に走者が進むので、その場で見せる（カットインの間は、ピッチャーは投げられない）
      this.events.push({ k: 'skill', slot, bat: true, name: BAT_SKILLS[bs].name, desc: BAT_SKILLS[bs].desc });
      this.holdT = BB.cutinT;
      // 2塁・1塁の走者が、先の塁があいていれば1つ進む（3塁の走者はホームには走らない＝これで点は入らない）
      const b = this.bases;
      const rs = this.runners;
      for (const i of [1, 0]) {
        if (!b[i] || b[i + 1]) continue;
        b[i + 1] = true;
        rs[i + 1] = rs[i];
        b[i] = false;
        rs[i] = -1;
      }
    }
  }
  private addRuns(runs: number): void {
    const team = this.half;
    this.score[team] += runs;
    const ln = this.lines[team];
    while (ln.length < this.inning) ln.push(0);
    ln[this.inning - 1] += runs;
  }
  /** 次の球を待つ（1球ごとの固有技は消える） */
  private toReady(): void {
    this.phase = 'ready';
    // 次の球：バットの位置はまん中に戻す
    this.resetCursor();
    this.fixChoice();
    this.timer = BB.readyT;
    this.batSkill = null;
    this.choiceSkill = this.choiceSkill && this.skillsLeft(this.pitcher.slot, 'pitch') > 0;
  }
  /** 球が見えないとき（バグ球） */
  get ballHidden(): boolean {
    return this.phase === 'pitch' && this.windup <= 0 && !!this.vanish && this.pitchT >= this.vanish[0] && this.pitchT < this.vanish[1];
  }

  teamPlayers(team: number): BBPlayer[] {
    return this.setup.players.filter((p) => p.team % 2 === team);
  }
  /** 今打っている人・投げている人 */
  get batter(): BBPlayer {
    const t = this.teamPlayers(this.half);
    return t[this.order[this.half] % t.length];
  }
  get pitcher(): BBPlayer {
    const t = this.teamPlayers(1 - this.half);
    return t[(this.inning - 1) % t.length];
  }

  /** 投げた球の、t フレーム後の位置 */
  pitchPos(t: number): Vec {
    // バズ球：前半は遅く、後半は速い（道筋は同じで、進み方だけ変える）
    const F = this.pitchF;
    const s = this.warp ? (t < F * 0.5 ? t * 0.7 : F * 0.35 + (t - F * 0.5) * 1.3) : t;
    // 曲がり始めるまではまっすぐ、そこから曲がる
    const u = Math.max(0, s - this.breakT);
    // シェイク：左右に揺れる（ホームベースではもとの所に戻る）
    const sh = this.shakeAmp ? this.shakeAmp * Math.sin((3 * Math.PI * s) / F) * Math.min(1, s / F + 0.2) : 0;
    return {
      x: this.p0.x + this.v0.x * s + 0.5 * this.acc.x * u * u + sh,
      y: this.p0.y + this.v0.y * s + 0.5 * this.acc.y * u * u,
      z: this.p0.z + this.v0.z * s,
    };
  }
  /** 変化球が曲がり始めるフレーム */
  private breakT = 0;

  /** 画面から：ピッチャーの狙い・バッターのバットの位置を直接決める（指で動かすとき）。振るのは requestSwing */
  setAim(slot: number, x: number, y: number): void {
    if (this.pitcher.slot !== slot || this.phase !== 'aim') return;
    this.aim.x = clamp(x, -BB.aimX, BB.aimX);
    this.aim.y = clamp(y, BB.aimY1, BB.aimY2);
    this.aimV = { x: 0, y: 0 };
  }
  setCursor(slot: number, x: number, y: number): void {
    if (this.batter.slot !== slot || !this.cursorFree) return;
    this.cursor.x = clamp(x, -BB.aimX, BB.aimX);
    this.cursor.y = clamp(y, BB.aimY1, BB.aimY2);
    this.cursorV = { x: 0, y: 0 };
  }
  /** バットを動かせるとき：次の球を待っている間（ピッチャーが球種を選んでいる・投げる前）と、球が来ていてまだ振っていない間 */
  /** バットの位置をストライクゾーンのまん中に戻す */
  resetCursor(): void {
    this.cursor = { x: 0, y: (BB.zone.y1 + BB.zone.y2) / 2 };
    this.cursorV = { x: 0, y: 0 };
  }
  get cursorFree(): boolean {
    const ph = this.phase;
    return ph === 'ready' || ph === 'aim' || ph === 'call' || (ph === 'pitch' && this.swingAt < 0);
  }
  /** 変化球が曲がり始めるフレーム（画面の予告に使う） */
  get breakFrame(): number {
    return this.breakT;
  }
  private swingReq = -1;
  /** オンライン：ピッチャーが投げると知らせてきた／遠くのバッターが見送ったと知らせてきた */
  private throwReq = -1;
  /** 打者の固有技のカットイン中（フレーム）：その間は投げられない */
  holdT = 0;
  private takeReq = -1;
  /** オンライン：画面の前にいる人（振る・見送るを知らせてくるので、それまで判定を待つ） */
  remote = new Set<number>();
  /** 投げた球の通し番号（端末が、自分の振りをサーバーの状態で消さないように使う） */
  pitchNo = 0;
  /** 投球モーションの残り（フレーム）。0 になると球が手を離れる */
  windup = 0;
  requestSwing(slot: number): void {
    if (this.batter.slot === slot && this.phase === 'pitch' && this.windup <= 0 && this.swingAt < 0) this.swingReq = slot;
  }
  /** オンライン：ピッチャーが投げる（狙い・球種・固有球をいっしょに受け取る） */
  requestThrow(slot: number, x?: number, y?: number, kind?: PitchKind, skill?: boolean): void {
    if (this.pitcher.slot !== slot || this.phase !== 'aim') return;
    if (typeof x === 'number' && typeof y === 'number') this.setAim(slot, x, y);
    if (kind) this.choosePitch(slot, kind);
    if (typeof skill === 'boolean' && skill !== this.choiceSkill) this.toggleSkill(slot);
    this.throwReq = slot;
  }
  /** オンライン：バッターが振った（at = 端末で振った時の、投げてからのフレーム。x, y = バットの位置） */
  remoteSwing(slot: number, at: number, x: number, y: number): void {
    if (this.batter.slot !== slot || this.phase !== 'pitch' || this.windup > 0 || this.swingAt >= 0) return;
    if (!Number.isFinite(at) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    this.cursor.x = clamp(x, -BB.aimX, BB.aimX);
    this.cursor.y = clamp(y, BB.aimY1, BB.aimY2);
    this.cursorV = { x: 0, y: 0 };
    // 端末の画面はサーバーより少し遅れているので、振った時はサーバーの今より前になる（先の時は今にそろえる）
    this.swingAt = clamp(Math.round(at), 1, this.pitchT);
    this.events.push({ k: 'swing' });
  }
  /** オンライン：バッターが見送った */
  remoteTake(slot: number): void {
    if (this.batter.slot === slot && this.phase === 'pitch') this.takeReq = slot;
  }

  /** オンライン：端末に送る状態（サーバーだけが使うもの・乱数は送らない） */
  snapshot(): Record<string, unknown> {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(this)) {
      if (SNAP_SKIP.has(k)) continue;
      o[k] = v instanceof Map ? [...v] : v instanceof Set ? undefined : v;
    }
    return o;
  }
  /**
   * 端末：サーバーから届いた状態に置きかえる（表示用のコピー）。自分が動かしているもの（バット・狙い・この球で振ったこと）は端末の方を残す
   */
  applySnap(o: Record<string, unknown>, mySlot: number): void {
    const keepCursor = this.batter.slot === mySlot && this.cursorFree;
    const keepAim = this.pitcher.slot === mySlot && this.phase === 'aim';
    const cursor = { ...this.cursor };
    const aim = { ...this.aim };
    const mySwing = this.swingAt >= 0 && this.batter.slot === mySlot && this.pitchNo === o.pitchNo ? this.swingAt : -1;
    const choosing = this.pitcher.slot === mySlot && (this.phase === 'ready' || this.phase === 'aim');
    const choice = this.choice;
    const choiceSkill = this.choiceSkill;
    for (const [k, v] of Object.entries(o)) {
      if (SNAP_SKIP.has(k) || v === undefined) continue;
      const cur = (this as unknown as Record<string, unknown>)[k];
      (this as unknown as Record<string, unknown>)[k] = cur instanceof Map ? new Map(v as [unknown, unknown][]) : v;
    }
    if (this.batter.slot === mySlot && keepCursor && this.cursorFree) this.cursor = cursor;
    if (this.pitcher.slot === mySlot && keepAim && this.phase === 'aim') this.aim = aim;
    if (mySwing >= 0 && this.phase === 'pitch' && this.swingAt < 0) this.swingAt = mySwing;
    // ピッチャー：選んでいる球種・固有球は、投げるときにいっしょに送るので端末の方を残す
    if (choosing && this.pitcher.slot === mySlot && (this.phase === 'ready' || this.phase === 'aim')) {
      this.choice = choice;
      this.choiceSkill = choiceSkill && this.skillsLeft(mySlot, 'pitch') > 0;
    }
    this.fixChoice();
  }
  /** 選んでいる球種が今のピッチャーの持ち球でなければ（ピッチャーが代わったときなど）ストレートにする */
  private fixChoice(): void {
    if (!bbRep(this.pitcher.charId).pitches.includes(this.choice)) this.choice = 'straight';
  }
  /** 端末の表示用コピーを1フレーム進める（判定や結果はサーバーが決めるので、ここでは決めない）。my = 自分の操作 */
  stepMirror(mySlot: number, my: InputState): void {
    this.events = [];
    if (this.finished) return;
    this.frame++;
    if (this.cursorFree && this.batter.slot === mySlot) moveCursor(this.cursor, this.cursorV, my);
    switch (this.phase) {
      case 'aim':
        if (this.pitcher.slot === mySlot) moveCursor(this.aim, this.aimV, my);
        if (this.timer > 1) this.timer--;
        break;
      case 'pitch':
        if (this.windup > 0) this.windup--;
        else if (this.pitchT < this.pitchF + BB.remoteWait) this.pitchT++;
        break;
      case 'hit':
        this.stepPlay(true);
        break;
      default:
        if (this.phase === 'result' && this.play) this.playT++;
        if (this.timer > 1) this.timer--;
    }
  }
  /** 端末：自分が振った（表示用コピーに記録し、振った時のフレームを返す。振れないときは -1） */
  localSwing(mySlot: number): number {
    if (this.batter.slot !== mySlot || this.phase !== 'pitch' || this.windup > 0 || this.swingAt >= 0) return -1;
    this.swingAt = Math.max(1, this.pitchT);
    return this.swingAt;
  }

  /** 今の球の位置（投げていなければピッチャーの手元） */
  get ballPos(): Vec {
    if (this.phase === 'pitch' || this.phase === 'call') return this.pitchPos(Math.min(this.pitchT, this.pitchF + 12));
    if (this.phase === 'hit' || this.phase === 'result') return { x: this.hitBall.x, y: this.hitBall.y, z: this.hitBall.z };
    return { ...this.p0 };
  }

  private pressed(slot: number, inp: InputState, btn: number): boolean {
    return (inp.buttons & btn) !== 0 && ((this.prevButtons.get(slot) ?? 0) & btn) === 0;
  }

  step(inputs: Map<number, InputState>): void {
    this.events = [];
    if (this.finished) return;
    this.frame++;
    const none: InputState = { mx: 0, my: 0, buttons: 0 };
    const bat = this.batter;
    const pit = this.pitcher;
    const bi = inputs.get(bat.slot) ?? none;
    const pi = inputs.get(pit.slot) ?? none;
    const sb = bbStats(bat.charId);
    const sp = bbStats(pit.charId);
    // バッター：投げる前と、球が来ている間はミートの丸を動かせる
    if (this.cursorFree) {
      moveCursor(this.cursor, this.cursorV, bi);
    }
    switch (this.phase) {
      case 'ready':
        if (--this.timer <= 0) {
          this.phase = 'aim';
          this.timer = BB.aimMax;
          this.aim = { x: 0, y: 0.8 };
          this.aimV = { x: 0, y: 0 };
        }
        break;
      case 'aim': {
        moveCursor(this.aim, this.aimV, pi);
        // 打者の固有技のカットイン中は投げられない（押した分は、終わってから投げる）
        if (this.holdT > 0) {
          this.holdT--;
          break;
        }
        const a = this.pressed(pit.slot, pi, BTN_A);
        const b = this.pressed(pit.slot, pi, BTN_B);
        // ピッチャー：狙いを動かし、A で選んだ球種を投げる（B で球種を順に切りかえ。画面のボタンでも選べる）
        if (b) {
          const own = bbRep(pit.charId).pitches;
          this.choice = own[(own.indexOf(this.choice) + 1) % own.length];
        }
        if (a || this.throwReq === pit.slot || --this.timer <= 0) this.throwPitch(this.choice, sp);
        this.throwReq = -1;
        break;
      }
      case 'pitch': {
        // 投球モーション中：球はまだ手の中（バットは動かせる・振れない）
        if (this.windup > 0) {
          if (--this.windup === 0) this.events.push({ k: 'pitch', type: this.pitchType });
          break;
        }
        this.pitchT++;
        if (this.chaseOn && this.pitchT === this.breakT) {
          const est = this.pitchPos(this.pitchF);
          let dx = est.x - this.cursor.x;
          let dy = est.y - this.cursor.y;
          const len = Math.hypot(dx, dy) || 1;
          dx /= len;
          dy /= len;
          const n = this.pitchF - this.breakT;
          this.acc.x += (2 * 0.19 * dx) / (n * n);
          this.acc.y += (2 * 0.19 * dy) / (n * n);
        }
        if (this.swingAt < 0 && (this.pressed(bat.slot, bi, BTN_A) || this.swingReq === bat.slot)) {
          this.swingReq = -1;
          this.swingAt = this.pitchT;
          this.events.push({ k: 'swing' });
        }
        // ホームベースを通るときの球の位置を覚えておく
        if (this.pitchT === this.pitchF) {
          const p = this.pitchPos(this.pitchF);
          this.plate = { x: p.x, y: p.y };
        }
        // 振った：バットが当たる瞬間（球が来る前なら、球が来たとき）に判定。振らなかった：遅れて振れる時間が過ぎたら見送り
        if (this.swingAt >= 0) {
          if (this.pitchT >= Math.max(this.swingAt + BB.swingDelay, this.pitchF)) this.judge(sb);
        } else if (this.pitchT >= this.pitchF + BB.timingWin - BB.swingDelay) {
          // 遠くのバッター：見送ったと知らせてくるまで待つ（来なければ少しして見送り）
          if (!this.remote.has(bat.slot) || this.takeReq === bat.slot || this.pitchT >= this.pitchF + BB.remoteWait) this.judge(sb);
        }
        break;
      }
      case 'call':
        if (--this.timer <= 0) this.afterCall();
        break;
      case 'hit':
        this.stepPlay();
        break;
      case 'result':
        if (this.play) this.playT++;
        if (--this.timer <= 0) this.nextBatter();
        break;
      case 'change':
        if (--this.timer <= 0) this.toReady();
        break;
      case 'end':
        break;
    }
    for (const p of this.setup.players) this.prevButtons.set(p.slot, (inputs.get(p.slot) ?? none).buttons);
  }

  /** 球種を選ぶ（投げる番のピッチャーだけ。投げる前なら何度でも選び直せる） */
  choosePitch(slot: number, kind: PitchKind): void {
    if (this.pitcher.slot !== slot || (this.phase !== 'ready' && this.phase !== 'aim')) return;
    if (!bbRep(this.pitcher.charId).pitches.includes(kind)) return;
    this.choice = kind;
    // 球種を選んだら固有球はやめる（固有球はそれだけで1つの球）
    this.choiceSkill = false;
  }

  private throwPitch(type: PitchKind, s: BBStats): void {
    const pit = this.pitcher;
    const rep = bbRep(pit.charId);
    if (!rep.pitches.includes(type)) type = 'straight';
    // 固有球（バッターのハッキング中は、使っても普通の球になる）
    let ps: PitchSkill | null = null;
    if (this.choiceSkill && this.spendSkill(pit.slot, 'pitch')) {
      ps = rep.ps;
      this.events.push({ k: 'skill', slot: pit.slot, bat: false, name: PITCH_SKILLS[ps].name, desc: PITCH_SKILLS[ps].desc });
    }
    // カットインを見せる（ハッキングで消されても、使ったことは見せる）
    let cutin = ps ? 1 : 0;
    // 打者の固有技（盗塁のほか）は、ピッチャーが投げるまで相手に知らせない。投げた瞬間（狙いと球種が決まったあと）に見せる
    const bt = this.batSkill;
    if (bt && bt !== 'steal') {
      this.events.push({ k: 'skill', slot: this.batter.slot, bat: true, name: BAT_SKILLS[bt].name, desc: BAT_SKILLS[bt].desc });
      cutin++;
    }
    this.choiceSkill = false;
    const hacked = this.batSkill === 'hack';
    if (hacked) ps = null;
    this.pitchSkill = ps;
    this.vanish = null;
    this.warp = ps === 'buzz';
    this.shakeAmp = ps === 'shake' ? 0.26 : 0;
    this.chaseOn = ps === 'chase';
    this.gachaWin = false;
    let gachaBad = false;
    if (ps === 'gacha') {
      this.gachaWin = this.rng.next() < 0.75;
      gachaBad = !this.gachaWin;
      type = this.gachaWin ? rep.pitches[1 + Math.floor(this.rng.next() * (rep.pitches.length - 1))] : 'straight';
    }
    if (ps && ps !== 'gacha') type = skillBase(pit.charId);
    this.pitchType = type;
    const spec = PITCH_SPECS[type];
    this.pitchSide = Math.sign(spec.x) * (bbHand(pit.charId).thr === 'L' ? -1 : 1);
    const speed = this.speedOf(pit.charId, type) * (ps === 'full' || ps === 'express' ? 1.12 : gachaBad ? 0.9 : ps === 'buzz' ? 0.95 : 1);
    const F = Math.round(BB.releaseZ / speed);
    this.pitchSpeed = speed;
    // 変化球：狙い（投げ出す向き）に向かってまっすぐ飛び、途中から球種ごとの向きへ曲がる（ホームベースで shift だけずれる）
    let shift = this.shiftOf(pit.charId, type);
    let start = BB.breakStart;
    if (this.gachaWin) shift = { x: shift.x * 1.5, y: shift.y * 1.5 };
    if (ps === 'swap') {
      shift = { x: 0, y: pitchShift('fork', s.brk).y * 1.4 };
      start = 0.62;
    }
    if (hacked) shift = { x: 0, y: 0 };
    // 狙いから、コントロールのぶんだけぶれる
    let wild = Math.max(0.02, BB.wild - (s.control - 3) * BB.perControl);
    if (ps === 'full') wild *= 1.6;
    if (ps === 'lockon' || ps === 'learn' || gachaBad) wild = 0;
    const ang = this.rng.next() * Math.PI * 2;
    const r = wild * Math.sqrt(this.rng.next());
    let tx = this.aim.x + Math.cos(ang) * r;
    let ty = this.aim.y + Math.sin(ang) * r;
    if (ps === 'lockon') {
      // 狙った所にいちばん近い、ゾーンの隅へ
      const ex = this.aim.x + shift.x;
      const ey = this.aim.y + shift.y;
      const cx = (ex >= 0 ? 1 : -1) * (BB.zone.x - 0.03);
      const cy = ey >= (BB.zone.y1 + BB.zone.y2) / 2 ? BB.zone.y2 - 0.04 : BB.zone.y1 + 0.04;
      tx = cx - shift.x;
      ty = cy - shift.y;
    } else if (ps === 'learn') {
      // 相手が空振りした所のまん中へ（まだなければ外角低め）
      const w = this.whiffs.get(this.batter.slot) ?? [];
      const gx = w.length ? w.reduce((a, q) => a + q.x, 0) / w.length : -(BB.zone.x - 0.04);
      const gy = w.length ? w.reduce((a, q) => a + q.y, 0) / w.length : BB.zone.y1 + 0.04;
      tx = gx - shift.x;
      ty = gy - shift.y;
    } else if (gachaBad) {
      // はずれ：真ん中寄りの遅い棒球
      tx = this.aim.x * 0.4;
      ty = 0.8 + (this.aim.y - 0.8) * 0.4;
    }
    if (ps === 'bug') {
      const v0 = Math.round(F * 0.42);
      this.vanish = [v0, v0 + 18];
      const a = this.rng.next() * Math.PI * 2;
      this.fakeOff = { x: Math.cos(a) * 0.22, y: Math.sin(a) * 0.22 };
    }
    const tb = Math.round(F * start);
    const n = F - tb;
    this.breakT = tb;
    this.acc = { x: (2 * shift.x) / (n * n), y: (2 * shift.y) / (n * n), z: 0 };
    // 投げる腕の側から出る（右投げは x のプラス側）
    this.p0 = { x: bbHand(pit.charId).thr === 'L' ? -0.35 : 0.35, y: BB.releaseY, z: BB.releaseZ };
    this.v0 = { x: (tx - this.p0.x) / F, y: (ty - this.p0.y) / F, z: -BB.releaseZ / F };
    this.pitchF = F;
    this.pitchT = 0;
    this.swingAt = -1;
    this.swingReq = -1;
    this.takeReq = -1;
    this.lastDiff = null;
    this.pitchNo++;
    this.play = null;
    this.phase = 'pitch';
    // 固有球：カットインを見せてから投球モーションに入る
    this.windup = BB.windup + cutin * BB.cutinT;
    this.events.push({ k: 'windup' });
  }

  /** 球がホームベースに来た：見送り（ストライク・ボール）・空振り・当たり */
  private judge(s: BBStats): void {
    const p = this.plate;
    const inZone = Math.abs(p.x) <= BB.zone.x && p.y >= BB.zone.y1 && p.y <= BB.zone.y2;
    // 振らずにバッターの体に当たった：デッドボール（1塁へ）
    if (this.swingAt < 0 && hitsBatter(p, bbHand(this.batter.charId).bat === 'L')) {
      this.finishAtBat('hbp');
      return;
    }
    if (this.swingAt < 0) {
      this.setCall(inZone ? 'strike' : 'ball');
      return;
    }
    const diff = this.swingAt + BB.swingDelay - this.pitchF; // マイナス = 早い
    this.lastDiff = diff;
    // バット：横長のだ円。真ん中（芯）に近いほど強い当たり
    const bs = this.batSkill;
    const r = (BB.meetR + (s.meet - 3) * BB.perMeet) * (bs === 'wall' ? 1.5 : 1);
    const rw = r * BB.batW;
    const rh = r * BB.batH;
    // アドリブ：バットが球の方へ少し寄る
    const cx = bs === 'adlib' ? this.cursor.x + (p.x - this.cursor.x) * 0.4 : this.cursor.x;
    const cy = bs === 'adlib' ? this.cursor.y + (p.y - this.cursor.y) * 0.4 : this.cursor.y;
    const ex = (cx - p.x) / rw;
    const ey = (cy - p.y) / rh;
    const e = Math.hypot(ex, ey);
    const win = BB.timingWin * (bs === 'tension' ? 2 : 1);
    if (Math.abs(diff) > win || e > 1) {
      // 粘着：少し外れただけならファウル
      if (bs === 'cling' && Math.abs(diff) <= win && e <= 2) {
        this.setCall('foul');
        return;
      }
      const w = this.whiffs.get(this.batter.slot) ?? [];
      w.push({ x: p.x, y: p.y });
      this.whiffs.set(this.batter.slot, w);
      this.setCall('whiff');
      return;
    }
    // 当たった：当たりの良さ（芯に近く、タイミングが合うほど良い。芯の中なら満点）
    const sweet = Math.min(0.9, BB.sweet * (bs === 'god' ? 2 : 1));
    const core = Math.max(0, (e - sweet * 0.5) / (1 - sweet * 0.5));
    // ボール球は芯でとらえても強く飛ばない（ゾーンから外れるほど弱い当たり）
    const out = zoneOut(p);
    const q = Math.pow(1 - core, 0.6) * (1 - Math.pow(Math.abs(diff) / win, 2)) * clamp(1 - out * BB.ballWeak, 0.2, 1);
    let mul = 1;
    if (this.pitchSkill === 'heavy') mul *= 0.82;
    if (bs === 'fullswing') mul *= 1.18;
    if (bs === 'gacha') mul *= this.rng.next() < 1 / 3 ? 1.6 : 1;
    const speed = (BB.exitBase + BB.exitRange * q) * (1 + (s.power - 3) * BB.perPower) * mul;
    // バットが球より上 = 球の上をたたく（ゴロ）、下 = 下をすくう（フライ）
    const dy = ey * 0.75;
    // 低いボール球はゴロ、高いボール球はポップフライになりやすい
    const lowHigh = p.y < BB.zone.y1 ? -(BB.zone.y1 - p.y) * 45 : p.y > BB.zone.y2 ? (p.y - BB.zone.y2) * 60 : 0;
    // 芯を外すほど、上下のずれが大きく効き（ゴロ・フライ）、当たり方もばらつく（凡打が増える）
    const launch = clamp(16 - dy * 38 * (1 + core * 0.9) + lowHigh + (this.rng.next() - 0.5) * (8 + 28 * core), -15, 68);
    // タイミングが早いと引っ張り（右打ちなので左＝3塁側、x のプラス）、遅いと流し（右）
    const spray = (bbHand(this.batter.charId).bat === 'L' ? 1 : -1) * diff * 7 + (this.rng.next() - 0.5) * (10 + 14 * core);
    // 芯でとらえて、タイミングもほぼ合った当たり（カキーンの音・演出に使う）
    this.events.push({ k: 'contact', q, ...(core === 0 && Math.abs(diff) <= 2 ? { sweet: true } : {}) });
    const la = (launch * Math.PI) / 180;
    const sa = (spray * Math.PI) / 180;
    this.hitBall = {
      x: p.x,
      y: p.y,
      z: 0.3,
      vx: Math.cos(la) * Math.sin(sa) * speed,
      vy: Math.sin(la) * speed,
      vz: Math.cos(la) * Math.cos(sa) * speed,
      landed: false,
      spray,
      launch,
      speed,
    };
    this.beginPlay(this.hitBall);
  }

  /** 打球からプレーを決めて、打球の画面にする */
  beginPlay(h: HitInit): void {
    const h0: HitInit = { x: h.x, y: h.y, z: h.z, vx: h.vx, vy: h.vy, vz: h.vz, spray: h.spray, launch: h.launch };
    this.play = computePlay(++this.playNo, h0, this.bases, this.runners, this.batter.slot, this.batSkill === 'dash', this.outs, (slot) => bbRunK(this.setup.players.find((p) => p.slot === slot)?.charId ?? ''), this.park);
    this.playT = 0;
    this.phase = 'hit';
    this.timer = 0;
    this.landing = null;
  }

  /** 打ったあとのプレー（守備・送球・走塁）と、その経過フレーム */
  play: BBPlay | null = null;
  playT = 0;
  private playNo = 0;
  /** 打球の通り道（play から計算し直せるので送らない） */
  private pathCache: { id: number; p: number[] } | null = null;
  /** 今のプレーの打球の通り道 */
  get path(): number[] {
    const pl = this.play;
    if (!pl) return [];
    if (!this.pathCache || this.pathCache.id !== pl.id) this.pathCache = { id: pl.id, p: ballPath(pl.h0, this.park).p };
    return this.pathCache.p;
  }
  /** 打球の、プレーが始まってから t フレーム後の位置 */
  playBall(t: number): Vec {
    const p = this.path;
    const n = p.length / 3;
    const i = Math.min(n - 1, Math.max(0, Math.round(t))) * 3;
    return { x: p[i] ?? 0, y: p[i + 1] ?? 0, z: p[i + 2] ?? 0 };
  }

  /** 打球を飛ばし、守備・走塁を進める。決まったフレームで結果を出す（mirror = 端末の表示用。結果は出さない） */
  private stepPlay(mirror = false): void {
    const pl = this.play;
    if (!pl) return;
    this.playT++;
    const t = this.playT;
    // 捕るまでは打球の通り道、捕ったあとは守備の手の中（カメラと表示用）
    const held = (pl.kind === 'catch' || pl.kind === 'field') && t >= pl.tf;
    const b = held ? { x: pl.fx, y: 1.1, z: pl.fz } : this.playBall(t);
    this.hitBall.x = b.x;
    this.hitBall.y = b.y;
    this.hitBall.z = b.z;
    this.hitBall.landed = t >= pl.tf;
    if (mirror || t < pl.end) return;
    if (pl.result === 'foul') this.setCall('foul');
    else this.finishAtBat(pl.result);
  }

  /** フェンスまでの距離（打球の向きで変わる） */
  fenceAt(spray: number): number {
    return fenceDist(spray, this.park);
  }

  private setCall(c: BBCall): void {
    this.lastCall = c;
    this.events.push({ k: 'call', c });
    this.phase = 'call';
    this.timer = BB.callT;
  }

  private afterCall(): void {
    const c = this.lastCall;
    if (c === 'ball') {
      this.balls++;
      if (this.balls >= 4) return this.finishAtBat('walk');
    } else if (c === 'foul') {
      if (this.strikes < 2) this.strikes++;
    } else {
      this.strikes++;
      if (this.strikes >= 3) return this.finishAtBat('strikeout');
    }
    this.toReady();
  }

  /** 打席の結果：塁を進めて点を入れる */
  private finishAtBat(r: BBResult): void {
    const team = this.half;
    let runs = 0;
    const b = this.bases;
    const rs = this.runners;
    const me = this.batter.slot;
    const adv = (n: number) => {
      // 走っている人を n 塁ずつ進め、打った人も n 塁へ。ヒットでは2塁の人がかえり、ツーベースでは1塁の人もかえる（ふつうの野球と同じくらい）
      for (let i = 2; i >= 0; i--) {
        if (!b[i]) continue;
        b[i] = false;
        const who = rs[i];
        rs[i] = -1;
        const go = n === 1 && i === 1 ? 2 : n === 2 && i === 0 ? 3 : n;
        if (i + go >= 3) runs++;
        else {
          b[i + go] = true;
          rs[i + go] = who;
        }
      }
      if (n >= 4) runs++;
      else {
        b[n - 1] = true;
        rs[n - 1] = me;
      }
    };
    const pl = this.phase === 'hit' ? this.play : null;
    let outsAdd = 0;
    if (pl && pl.result === r) {
      // 打ったあとのプレー：走った人の行き先（アウト・ホームイン・塁）をそのまま反映する
      const moved = new Set(pl.runners.filter((x) => x.from >= 0).map((x) => x.from));
      const nb: [boolean, boolean, boolean] = [false, false, false];
      const nr: [number, number, number] = [-1, -1, -1];
      for (let i = 0; i < 3; i++) {
        if (b[i] && !moved.has(i)) {
          nb[i] = true;
          nr[i] = rs[i];
        }
      }
      for (const x of pl.runners) {
        if (x.out) outsAdd++;
        else if (x.to >= 3) runs++;
        else {
          nb[x.to] = true;
          nr[x.to] = x.from < 0 ? me : rs[x.from];
        }
      }
      this.bases = nb;
      this.runners = nr;
      // 3つ目のアウトになったら、そのプレーの点は入らない
      if (this.outs + outsAdd >= BB.outsPerHalf) runs = 0;
      this.outs += outsAdd;
    } else if (r === 'single') adv(1);
    else if (r === 'double') adv(2);
    else if (r === 'triple') adv(3);
    else if (r === 'homer') adv(4);
    else if (r === 'walk' || r === 'hbp') {
      // 押し出し：詰まっているところだけ進む
      if (b[0]) {
        if (b[1]) {
          if (b[2]) runs++;
          b[2] = true;
          rs[2] = rs[1];
        }
        b[1] = true;
        rs[1] = rs[0];
      }
      b[0] = true;
      rs[0] = me;
    } else if (!pl) this.outs++;
    const before = this.score[1] - this.score[0];
    this.addRuns(runs);
    // サヨナラ：最終回（延長を含む）の裏に、後攻のチームが勝ち越した
    const walkoff = this.inning >= this.setup.innings && this.half === 1 && before <= 0 && this.score[1] > this.score[0];
    if (walkoff) this.walkoff = true;
    this.lastResult = r;
    this.lastRuns = runs;
    this.log.push([this.batter.slot, r, this.pitcher.slot]);
    this.events.push({ k: 'result', r, runs, ...(pl?.note ? { note: pl.note } : {}), ...(walkoff ? { walkoff: true } : {}) });
    this.resolved = r;
    this.phase = 'result';
    this.timer = BB.resultT + (r === 'homer' ? 40 : 0) + (walkoff ? BB.walkoffT : 0);
  }

  private nextBatter(): void {
    this.order[this.half]++;
    this.pa++;
    this.balls = 0;
    this.strikes = 0;
    this.resolved = null;
    const last = this.inning >= this.setup.innings;
    // サヨナラ：最終回の裏に、後攻のチームが勝ち越したら終わり
    if (last && this.half === 1 && this.score[1] > this.score[0]) return this.endGame();
    if (this.outs < BB.outsPerHalf) {
      this.toReady();
      return;
    }
    // 攻守交代
    this.pa = 0;
    this.outs = 0;
    this.bases = [false, false, false];
    this.runners = [-1, -1, -1];
    if (this.half === 0) {
      // 最終回の表が終わって、後攻のチームが勝っていれば裏はしない
      if (last && this.score[1] > this.score[0]) return this.endGame();
      this.half = 1;
    } else {
      // 最終回（延長を含む）の裏が終わった：同点で延長ありなら次の回へ。延長の上限まで来たら引き分け
      if (last && !(this.score[0] === this.score[1] && this.inning < this.setup.innings + Math.min(BB.extraMax, this.setup.extra ?? 0))) return this.endGame();
      this.half = 0;
      this.inning++;
    }
    for (let t = 0; t < 2; t++) while (this.lines[t].length < this.inning - (t === 1 && this.half === 0 ? 1 : 0)) this.lines[t].push(0);
    this.phase = 'change';
    this.timer = BB.changeT;
    this.events.push({ k: 'change' });
  }

  private endGame(): void {
    for (let t = 0; t < 2; t++) while (this.lines[t].length < this.inning - (t === 1 && this.half === 0 ? 1 : 0)) this.lines[t].push(0);
    this.phase = 'end';
    this.finished = true;
    this.events.push({ k: 'end' });
  }

  /** 延長戦の回か */
  get extraInning(): boolean {
    return this.inning > this.setup.innings;
  }

  /** 勝ったチーム（-1 = 引き分け） */
  get winner(): number {
    return this.score[0] === this.score[1] ? -1 : this.score[0] > this.score[1] ? 0 : 1;
  }

  /** 今、球がホームベースに来るまでのフレーム数と、来る場所（CPU と画面の予告に使う） */
  pitchInfo(): { left: number; x: number; y: number } {
    const p = this.pitchPos(this.pitchF);
    return { left: this.windup + this.pitchF - this.pitchT, x: p.x, y: p.y };
  }
}

/** CPU の操作（ピッチャー・バッター） */
export class BBCpu {
  private rng: Rng;
  private plan = new Map<number, { wait: number; x: number; y: number; type: PitchKind; side: number; swing: boolean; at: number; ex: number; ey: number; skill?: boolean }>();
  /** バッターが固有技を使うか決めた球（1球に1回だけ考える） */
  private batPlan = new Map<number, number>();
  constructor(seed: number) {
    this.rng = new Rng(seed ^ 0x5bd1e995);
  }

  think(g: Baseball, slot: number): InputState {
    const p = g.setup.players.find((q) => q.slot === slot);
    if (!p) return { mx: 0, my: 0, buttons: 0 };
    const lv = Math.max(1, Math.min(9, p.level));
    // ピッチャー
    if (g.pitcher.slot === slot && g.phase === 'aim') {
      let pl = this.plan.get(slot);
      if (!pl || pl.at !== g.pa * 100 + g.balls * 10 + g.strikes + g.inning * 1000 + g.half * 500) {
        // コースを決める：ゾーンの中が多め。強いほど隅を狙う
        const inside = this.rng.chance(0.72);
        const edge = 0.4 + lv * 0.05;
        const x = inside ? this.rng.range(-BB.zone.x, BB.zone.x) * edge * 1.4 : this.rng.range(-0.5, 0.42) * (bbHand(g.batter.charId).bat === 'L' ? -1 : 1);
        const y = inside ? this.rng.range(BB.zone.y1 + 0.05, BB.zone.y2 - 0.05) : this.rng.chance(0.5) ? BB.zone.y1 - 0.18 : BB.zone.y2 + 0.15;
        // 持ち球から選ぶ（得意球が多め）
        const rep = bbRep(g.pitcher.charId);
        const brk = rep.pitches.filter((k) => k !== 'straight');
        let type: PitchKind = this.rng.chance(0.4) || !brk.length ? 'straight' : brk[Math.floor(this.rng.next() * brk.length)];
        if (rep.fav && this.rng.chance(0.25)) type = rep.fav;
        const side = 0;
        // 固有球：追い込んだときや、ピンチのときに使う
        const pinch = g.strikes === 2 || g.bases[1] || g.bases[2];
        const skill = g.skillsLeft(slot, 'pitch') > 0 && pinch && this.rng.chance(0.3);
        pl = { wait: 30 + Math.floor(this.rng.range(0, 70)), x, y, type, side, swing: false, at: g.pa * 100 + g.balls * 10 + g.strikes + g.inning * 1000 + g.half * 500, ex: 0, ey: 0, skill };
        this.plan.set(slot, pl);
      }
      // 狙いは「投げ出す向き」なので、球が来てほしい所から曲がるぶんを引く
      const sh = g.shiftOf(g.pitcher.charId, pl.type);
      // 狙える範囲の外なら、範囲の端で投げる（いつまでも投げないことがないように）
      const dx = clamp(pl.x - sh.x, -BB.aimX, BB.aimX) - g.aim.x;
      const dy = clamp(pl.y - sh.y, BB.aimY1, BB.aimY2) - g.aim.y;
      const mx = Math.abs(dx) > 0.02 ? Math.sign(dx) : 0;
      const my = Math.abs(dy) > 0.02 ? Math.sign(dy) : 0;
      if (--pl.wait <= 0 && !mx && !my) {
        // 球種を選んでから A で投げる
        g.choosePitch(slot, pl.type);
        if (pl.skill && !g.choiceSkill) g.toggleSkill(slot);
        return { mx: 0, my: 0, buttons: BTN_A };
      }
      return { mx, my, buttons: 0 };
    }
    // バッター：投げる前に、固有技を使うか決める（チャンスや追い込まれたとき）
    if (g.batter.slot === slot && (g.phase === 'ready' || g.phase === 'aim')) {
      const key = g.inning * 100000 + g.half * 10000 + g.pa * 100 + g.balls * 10 + g.strikes;
      if (this.batPlan.get(slot) !== key) {
        this.batPlan.set(slot, key);
        const chance = g.bases[1] || g.bases[2] || g.strikes === 2;
        if (g.canBatSkill(slot) && chance && this.rng.chance(0.3)) g.useBatSkill(slot);
      }
      return { mx: 0, my: 0, buttons: 0 };
    }
    // バッター
    if (g.batter.slot === slot && g.phase === 'pitch') {
      const info = g.pitchInfo();
      let pl = this.plan.get(slot);
      if (!pl || pl.at !== -g.frame + g.pitchT) {
        // 来るコースを読む（弱いほどずれる）。ゾーンの外はたまに振る
        const err = 0.04 + (10 - lv) * 0.025;
        const inZone = Math.abs(info.x) <= BB.zone.x + 0.04 && info.y >= BB.zone.y1 - 0.04 && info.y <= BB.zone.y2 + 0.04;
        // ゾーンの外は、外れるほど振らない（明らかなボール球はほとんど見送る）。振ってもねらいが甘い
        const out = zoneOut(info);
        const swing = inZone ? this.rng.chance(0.72 + lv * 0.02) : this.rng.chance(Math.max(0.01, (0.3 - lv * 0.02) * (1 - out / 0.16)));
        pl = { wait: 0, x: 0, y: 0, type: 'straight', side: 0, swing, at: -g.frame + g.pitchT, ex: this.rng.range(-err, err) * (inZone ? 1 : 2), ey: this.rng.range(-err, err) * (inZone ? 1 : 2) };
        pl.wait = Math.round(BB.swingDelay + this.rng.range(-1, 1) * (1 + (10 - lv) * 0.5));
        this.plan.set(slot, pl);
      }
      const tx = info.x + pl.ex;
      const ty = info.y + pl.ey + 0.02;
      const dx = tx - g.cursor.x;
      const dy = ty - g.cursor.y;
      const mx = clamp(dx / (BB.cursorMax * 1.5), -1, 1);
      const my = clamp(dy / (BB.cursorMax * 1.5), -1, 1);
      const swing = pl.swing && g.swingAt < 0 && info.left <= pl.wait;
      void pl.side;
      return { mx, my, buttons: swing ? BTN_A : 0 };
    }
    return { mx: 0, my: 0, buttons: 0 };
  }
}

/**
 * スティックで丸を動かす。小さく倒すとゆっくり（細かく合わせられる）、大きく倒すと速く。
 * 速さはすぐには変わらず、なめらかに加速・減速する
 */
function moveCursor(c: { x: number; y: number }, v: { x: number; y: number }, inp: InputState): void {
  const mag = Math.min(1, Math.hypot(inp.mx, inp.my));
  const k = mag <= BB.cursorDead ? 0 : (mag - BB.cursorDead) / (1 - BB.cursorDead);
  const sp = (k * k * 0.65 + k * 0.35) * BB.cursorMax;
  const tx = mag > 0 ? (inp.mx / mag) * sp : 0;
  const ty = mag > 0 ? (inp.my / mag) * sp : 0;
  v.x += (tx - v.x) * BB.cursorEase;
  v.y += (ty - v.y) * BB.cursorEase;
  const nx = clamp(c.x + v.x, -BB.aimX, BB.aimX);
  const ny = clamp(c.y + v.y, BB.aimY1, BB.aimY2);
  // 端に当たったら、その向きの速さは消す
  if (nx !== c.x + v.x) v.x = 0;
  if (ny !== c.y + v.y) v.y = 0;
  c.x = nx;
  c.y = ny;
}

/** 球種ごとの、ホームベースでの曲がる量（x, y）。brk = キャラの「変化」 */
export function pitchShift(kind: PitchKind, brk: number): { x: number; y: number } {
  const spec = PITCH_SPECS[kind];
  const b = BB.brk + (brk - 3) * BB.perBrk;
  return { x: spec.x * b, y: spec.y * b };
}
/** 球種ごとの速さ（1フレームに進む距離）。speed = キャラの「球の速さ」 */
export function pitchSpeedOf(kind: PitchKind, speed: number): number {
  return (BB.pitchSpeed + (speed - 3) * BB.perSpeed) * PITCH_SPECS[kind].speed;
}

/** 球速の表示（km/h）。実際の速さは遊びやすく遅めにしているので、見た目の数字に直す */
export function pitchKmh(speedPerFrame: number): number {
  // 表示の数字は、速さ3のストレートが150km/hになるように（球の速さを変えても表示はそろえる）
  return Math.round(60 + (speedPerFrame / BB.pitchSpeed) * 90);
}

/** ストライクゾーンからどれだけ外れているか（メートル。中なら 0） */
export function zoneOut(p: { x: number; y: number }): number {
  const ox = Math.max(0, Math.abs(p.x) - BB.zone.x);
  const oy = Math.max(0, BB.zone.y1 - p.y, p.y - BB.zone.y2);
  return Math.hypot(ox, oy);
}
/** 球がバッターの体に当たるか（右打ちは x のプラス側、左打ちはマイナス側に立つ） */
export function hitsBatter(p: { x: number; y: number }, lefty = false): boolean {
  return (lefty ? -p.x : p.x) >= BB.hbpX && p.y >= 0.15 && p.y <= 1.7;
}

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

/** 塁の位置（x, z）：1塁・2塁・3塁・ホーム。バッター視点で画面の右が x のマイナス側なので、1塁はマイナス側 */
export const BASES: [number, number][] = [
  [-14.16, 14.16],
  [0, 28.32],
  [14.16, 14.16],
  [0, 0],
];
/** 守備位置（ピッチャー・キャッチャー・1塁・2塁・ショート・3塁・レフト・センター・ライト） */
export const FIELD_POS: { id: string; name: string; x: number; z: number }[] = [
  { id: 'P', name: 'ピッチャー', x: 0, z: 18 },
  { id: 'C', name: 'キャッチャー', x: 0, z: -1.3 },
  { id: '1B', name: 'ファースト', x: -12, z: 18.5 },
  { id: '2B', name: 'セカンド', x: -6.5, z: 27.5 },
  { id: 'SS', name: 'ショート', x: 6.5, z: 27.5 },
  { id: '3B', name: 'サード', x: 12, z: 18.5 },
  { id: 'LF', name: 'レフト', x: 25.8, z: 56 },
  { id: 'CF', name: 'センター', x: 0, z: 67 },
  { id: 'RF', name: 'ライト', x: -25.8, z: 56 },
];

/** 打球の最初の状態 */
export interface HitInit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spray: number;
  launch: number;
}
/** 打ったあとのプレー（守備・送球・走塁）。打った瞬間に決まり、時間（フレーム）で進む */
export interface BBPlay {
  id: number;
  h0: HitInit;
  /** catch = 空中で捕った、field = 転がった球を捕った、homer・foul = 守備なし */
  kind: 'catch' | 'field' | 'homer' | 'foul';
  /** 捕った守備（FIELD_POS の番号）・捕ったフレーム・場所 */
  f: number;
  tf: number;
  fx: number;
  fz: number;
  /** 送球：投げる先の塁（0〜3、-1 = 投げない）・投げるフレーム・届くフレーム */
  throwTo: number;
  throwAt: number;
  throwArrive: number;
  /** 打った人が進んだ塁（0 = アウト、4 = ホームまで） */
  bases: number;
  /** 結果が出るフレーム */
  end: number;
  result: BBResult | 'foul';
  /** 走者（打った人は from = -1）：どの塁からどの塁まで走るか（3 = ホーム）、out = 送球でアウト */
  runners: { slot: number; from: number; to: number; out?: boolean; start?: number; v?: number }[];
  /** 打った人以外がアウトになったとき（「2塁でアウト」など） */
  note?: string;
  /** 送球せず、捕った人が自分で塁を踏む */
  selfTag?: boolean;
  /** 2つ目の送球（ダブルプレーで1塁へ）：投げる先・投げるフレーム・届くフレーム */
  relayTo?: number;
  relayAt?: number;
  relayArrive?: number;
}

/** 球場の広さ：両翼・中堅までの距離（m）、これより高く越えればホームランになる高さ（m）、外野の守る位置の倍率 */
export interface BBPark {
  line: number;
  center: number;
  wall: number;
  of: number;
}
export const BB_PARKS: Record<string, BBPark> = {
  // トバセ・スタジアム（昼・ナイター）
  day: { line: BB.fenceLine, center: BB.fenceCenter, wall: 2.5, of: 1 },
  // トバセ・ハーバースタジアム：少し広い（外野も少し下がって守る）
  bay: { line: 87, center: 104, wall: 2.5, of: 1.04 },
  // レンガの球場：広さは同じで、外野の壁が高い
  wall: { line: BB.fenceLine, center: BB.fenceCenter, wall: 4.5, of: 1 },
};
/** 選べる球場（ランダムはこの中から） */
export const STADIUM_IDS = ['day', 'night', 'bay', 'wall'] as const;
/** 球場の広さ（ナイターは昼と同じ） */
export function bbPark(id?: string): BBPark {
  return BB_PARKS[id === 'night' || !id ? 'day' : id] ?? BB_PARKS.day;
}
/** ランダムの球場を決める（試合の種から。サーバーと端末で同じになる） */
export function resolveStadium(id: string | undefined, seed: number): string {
  if ((STADIUM_IDS as readonly string[]).includes(id ?? '')) return id!;
  return STADIUM_IDS[((seed >>> 4) >>> 0) % STADIUM_IDS.length];
}
/** 球場に合わせた守備位置（外野は球場の広さに合わせて下がる） */
export function fieldPos(park: BBPark = BB_PARKS.day): typeof FIELD_POS {
  if (park.of === 1) return FIELD_POS;
  return FIELD_POS.map((f, i) => (i >= 6 ? { ...f, x: f.x * park.of, z: f.z * park.of } : f));
}

/** フェンスまでの距離（打球の向きで変わる） */
export function fenceDist(spray: number, park: BBPark = BB_PARKS.day): number {
  const t = Math.min(1, Math.abs(spray) / BB.foulDeg);
  return park.center + (park.line - park.center) * t;
}

/**
 * 打球の通り道（1フレームごとの x, y, z を順に並べたもの）。空気抵抗・はね返り・転がり・フェンスに当たってはね返るまで。
 * サーバーと端末で同じ計算をするので、同じ打球なら同じ道になる。land = 最初に地面に落ちたフレーム、homer = フェンスを越えたフレーム
 */
export function ballPath(h: HitInit, park: BBPark = BB_PARKS.day, frames = 600): { p: number[]; land: number; homer: number } {
  const p: number[] = [h.x, h.y, h.z];
  let x = h.x;
  let y = h.y;
  let z = h.z;
  // 時間を速める：速さを ts 倍・重力を ts² 倍にすると、空気抵抗（速さの2乗）も合わせて同じ道を ts 倍の速さで通る
  const ts = BB.ballTime;
  const grav = BB.gravity * ts * ts;
  const decay = 1 - (1 - BB.rollDecay) * ts;
  let vx = h.vx * ts;
  let vy = h.vy * ts;
  let vz = h.vz * ts;
  let land = -1;
  let homer = -1;
  const dt = 1 / 60;
  const fence = fenceDist(h.spray, park);
  const wall = park.wall;
  const foul = Math.abs(h.spray) > BB.foulDeg;
  for (let t = 1; t <= frames; t++) {
    const sp = Math.hypot(vx, vy, vz);
    const k = Math.max(0, 1 - BB.drag * sp * dt * 0.1);
    vx *= k;
    vz *= k;
    // 転がっている間は重力で沈まない（はね直しにしない）
    if (!(y <= 0 && vy === 0)) vy = vy * k - grav * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    const dist = Math.hypot(x, z);
    if (land < 0 && homer < 0 && !foul && z > 0 && dist >= fence && y > wall) homer = t;
    // フェンスに当たったら、はね返る（越えていない球）
    if (homer < 0 && !foul && dist >= fence && y <= wall) {
      const nx = x / dist;
      const nz = z / dist;
      const vn = vx * nx + vz * nz;
      if (vn > 0) {
        vx -= 1.3 * vn * nx;
        vz -= 1.3 * vn * nz;
      }
      x = nx * (fence - 0.05);
      z = nz * (fence - 0.05);
    }
    if (y <= 0 && vy < 0) {
      y = 0;
      if (land < 0) land = t;
      vy = Math.abs(vy) * BB.bounce;
      vx *= BB.roll;
      vz *= BB.roll;
      if (vy < 1.2 * ts) vy = 0;
    }
    if (y <= 0 && vy === 0) {
      // 芝の上を転がる：少しずつ遅くなる
      vx *= decay;
      vz *= decay;
    }
    p.push(x, y, z);
  }
  return { p, land: land < 0 ? frames : land, homer };
}

/**
 * 打球から、守備（だれがいつどこで捕るか）・送球・走塁・結果を決める。
 * bases・runners = 打つ前の塁の状態、batterSlot = 打った人、dash = 「快足」（走るのが速い）
 */
export function computePlay(id: number, h0: HitInit, bases: boolean[], runners: number[], batterSlot: number, dash: boolean, outs = 0, runK: (slot: number) => number = () => 1, park: BBPark = BB_PARKS.day): BBPlay {
  const play = computePlayInner(id, h0, bases, runners, batterSlot, dash, outs, runK, park);
  // 走る人ごとの速さ（m/秒）。画面で走る姿もこの速さで動かす
  for (const r of play.runners) r.v = BB.runV * (dash ? 1.15 : 1) * runK(r.slot);
  return play;
}
function computePlayInner(id: number, h0: HitInit, bases: boolean[], runners: number[], batterSlot: number, dash: boolean, outs: number, runK: (slot: number) => number, park: BBPark): BBPlay {
  const { p, land, homer } = ballPath(h0, park);
  const FIELD_POS = fieldPos(park);
  const n = p.length / 3;
  const at = (t: number) => {
    const i = Math.min(n - 1, Math.max(0, t)) * 3;
    return { x: p[i], y: p[i + 1], z: p[i + 2] };
  };
  const play: BBPlay = { id, h0, kind: 'homer', f: -1, tf: 0, fx: 0, fz: 0, throwTo: -1, throwAt: 0, throwArrive: 0, bases: 0, end: 0, result: 'single', runners: [] };
  const foul = Math.abs(h0.spray) > BB.foulDeg || h0.vz <= 0;
  // 走る速さは人ごと（走力）。from = -1 は打った人、0〜2 はその塁にいた人
  const vOf = (from: number) => BB.runV * (dash ? 1.15 : 1) * runK(from < 0 ? batterSlot : (runners[from] ?? -1));
  const tRun = (k: number) => BB.runStart + (60 * BB.basePath * k) / vOf(-1);
  // 塁にいる人が n 塁進むとき（ヒットでは2塁の人がかえり、ツーベースでは1塁の人もかえる）
  const moveRunners = (k: number) => {
    for (let i = 2; i >= 0; i--) {
      if (!bases[i]) continue;
      const go = k === 1 && i === 1 ? 2 : k === 2 && i === 0 ? 3 : k;
      play.runners.push({ slot: runners[i] ?? -1, from: i, to: Math.min(3, i + go) });
    }
  };
  if (foul) {
    play.kind = 'foul';
    play.result = 'foul';
    play.end = Math.min(land, 150) + 25;
    return play;
  }
  if (homer >= 0) {
    play.kind = 'homer';
    play.result = 'homer';
    play.bases = 4;
    play.end = homer;
    moveRunners(4);
    play.runners.push({ slot: batterSlot, from: -1, to: 3 });
    return play;
  }
  // いちばん早く球に届く守備（キャッチャーは守らない）。空中の球は低くなってから、転がる球は低い所で捕る
  let best = -1;
  let bestD = Infinity;
  let tf = -1;
  // 高く上がったフライ（頂点が7m以上）：内野も後ろへ9mまで下がって追い、届く範囲の限りもない（落ちてくるまでの時間で決まる）。ピッチャーはマウンドのまわりだけ
  let apex = 0;
  for (let t = 1; t < Math.min(n, land); t++) apex = Math.max(apex, at(t).y);
  const popUp = apex >= 7;
  for (let t = 1; t < n && best < 0; t++) {
    const b = at(t);
    const air = t < land;
    if (air ? b.y > BB.catchH : b.y > 1.2) continue;
    // 球の速さ（m/秒）：ゆっくり転がる球なら、内野も追いかけて捕る
    const b0 = at(t - 1);
    const bv = Math.hypot(b.x - b0.x, b.z - b0.z) * 60;
    for (let f = 0; f < FIELD_POS.length; f++) {
      if (f === 1) continue;
      const fp = FIELD_POS[f];
      // 内野（ピッチャーも）は、自分より後ろに抜けた球は追わない（外野にまかせる）。届く範囲にも限りがある（ピッチャーは投げたあとなので狭い）
      const infield = f <= 5;
      const pop = popUp && air;
      if (infield && Math.hypot(b.x, b.z) > Math.hypot(fp.x, fp.z) + (pop ? 9 : 2.5) && bv > 6) continue;
      const react = f === 0 ? BB.fieldReact + 10 : BB.fieldReact;
      // 速い打球は届く範囲に限りがある（止まりかけの球なら、だれでも走っていける）
      // ピッチャーはフライでもマウンドのまわりだけ（ほかの内野にまかせる）
      const cap = f === 0 && pop ? 3 : bv > 3 && !pop ? (f === 0 ? 2.2 : infield ? 6 : 99) : 99;
      const reach = Math.min(cap, (BB.fieldRun * Math.max(0, t - react)) / 60 + BB.catchR);
      // 同じ瞬間に何人も届くときは、球にいちばん近い人が捕る（一覧の順番で決めない）
      const dist = Math.hypot(b.x - fp.x, b.z - fp.z);
      if (dist <= reach && (best < 0 || dist < bestD)) {
        best = f;
        bestD = dist;
        tf = t;
      }
    }
  }
  if (best < 0) {
    // 止まった球をいちばん近い守備が拾う
    const b = at(n - 1);
    best = 2;
    let d = Infinity;
    for (let f = 0; f < FIELD_POS.length; f++) {
      if (f === 1) continue;
      const dd = Math.hypot(b.x - FIELD_POS[f].x, b.z - FIELD_POS[f].z);
      if (dd < d) {
        d = dd;
        best = f;
      }
    }
    tf = Math.round(BB.fieldReact + (60 * d) / BB.fieldRun);
  }
  const ball = at(tf);
  play.f = best;
  play.tf = tf;
  play.fx = ball.x;
  play.fz = ball.z;
  // 内野が塁の近くで捕ったら、投げずに自分で塁を踏む（走って入る）
  const selfRun = (base: number) => best !== 1 && best <= 5 && Math.hypot(BASES[base][0] - ball.x, BASES[base][1] - ball.z) < BB.selfTagDist;
  const tThrow = (base: number) => {
    const d = Math.hypot(BASES[base][0] - ball.x, BASES[base][1] - ball.z);
    return selfRun(base) ? tf + 6 + (60 * d) / BB.fieldRun : tf + BB.transfer + (60 * d) / BB.throwV;
  };
  if (tf < land) {
    // 空中で捕った：アウト（走者は進まない）。内野へ返球する
    play.kind = 'catch';
    play.result = h0.launch >= 24 ? 'flyout' : 'lineout';
    play.bases = 0;
    play.throwTo = 1;
    play.throwAt = tf + BB.transfer;
    play.throwArrive = Math.round(tThrow(1));
    play.end = tf + 40;
    play.runners.push({ slot: batterSlot, from: -1, to: 0, out: true });
    // タッチアップ：アウトが2つ未満なら、塁にいる走者は捕ったあとに次の塁をねらう（際どくなければ）
    // 外野が捕ったときは、体勢を整えてから投げる（そのぶん走者に余裕ができる）。1塁の走者も、深いフライなら2塁をねらう
    if (outs + 1 < BB.outsPerHalf) {
      const start = tf + 3;
      const arriveT = (from: number) => start + (60 * BB.basePath) / vOf(from);
      const tThrowFly = (base: number) => tThrow(base) + (best >= 6 ? BB.flyTransfer : 0);
      let lead: (typeof play.runners)[number] | null = null;
      // 先の塁にいる走者が走らなければ、その塁はあいていないので走れない
      const going = new Set<number>();
      for (const i of [2, 1, 0]) {
        if (!bases[i] || (i < 2 && bases[i + 1] && !going.has(i + 1))) continue;
        if (arriveT(i) - tThrowFly(i + 1) >= BB.tagDare) continue;
        const r = { slot: runners[i] ?? -1, from: i, to: i + 1, start };
        play.runners.push(r);
        going.add(i);
        if (!lead) lead = r;
      }
      if (lead) {
        play.throwTo = lead.to;
        play.throwAt = tf + BB.transfer + (best >= 6 ? BB.flyTransfer : 0);
        play.throwArrive = Math.round(tThrowFly(lead.to));
        if (arriveT(lead.from) - tThrowFly(lead.to) > 2) {
          lead.out = true;
          play.note = `${['1塁', '2塁', '3塁', 'ホーム'][lead.to]}でアウト（タッチアップ）`;
        } else play.note = lead.to === 3 ? '犠牲フライ' : 'タッチアップ';
        play.end = Math.round(Math.max(play.throwArrive, ...[...going].map((i) => arriveT(i)))) + 20;
      }
    }
    return play;
  }
  play.kind = 'field';
  play.throwAt = tf + BB.transfer;
  // 打った人がどこまで行けそうか（0 = 1塁へ投げれば間に合う）
  let k = 0;
  if (tThrow(0) >= tRun(1)) {
    k = 1;
    while (k < 4 && tRun(k + 1) + BB.safeMargin < tThrow(Math.min(3, k))) k++;
  }
  // 走る人が塁に着く時刻（塁にいた人は打った人より少し早く走り出す）
  const arrive = (from: number, to: number) => (from < 0 ? BB.runStart : BB.runStart - 8) + (60 * BB.basePath * (to - from)) / vOf(from);
  // 走る人：ヒットならみんな進む。内野ゴロなら押し出される人だけ1つ進む
  if (k >= 1) {
    moveRunners(k);
    // 先の走者から順に：送球に明らかに負けるなら手前の塁で止まる（際どいときは突っ込む）。前の走者は追い越さない
    let ahead = 4;
    for (const r of play.runners) {
      while (r.to > r.from + 1 && arrive(r.from, r.to) - tThrow(r.to) > BB.runnerDare) r.to--;
      // 送球よりはっきり先に着けるなら、もう1つ先の塁までねらう（深い当たりで1塁の走者が3塁まで、など）
      while (r.to < 3 && arrive(r.from, r.to + 1) + BB.safeMargin < tThrow(r.to + 1)) r.to++;
      if (ahead < 3 && r.to >= ahead) r.to = Math.max(r.from, ahead - 1);
      ahead = r.to;
    }
    // 打った人も前の走者を追い越さない
    if (ahead < 3 && k - 1 >= ahead) k = Math.max(1, ahead);
  } else {
    const forced = [bases[0], bases[0] && bases[1], bases[0] && bases[1] && bases[2]];
    for (let i = 2; i >= 0; i--) {
      if (!bases[i]) continue;
      // 押し出される人は進む。押し出されない人（3塁・2塁）は、アウトが2つ未満で、送球に明らかに負けないなら次の塁をねらう
      // 3塁の走者はゴロの間にホームを積極的にねらう
      const dare = i === 2 ? BB.runnerDare3 : BB.runnerDare;
      if (forced[i] || (i >= 1 && outs < 2 && arrive(i, i + 1) - tThrow(i + 1) < dare)) play.runners.push({ slot: runners[i] ?? -1, from: i, to: i + 1, ...(forced[i] ? {} : { start: BB.runStart - 8 }) });
    }
  }
  // 押し出しでない走者（タッチが必要）は、はっきり刺せるときだけねらう。それ以外は確実に1塁でアウトを取る
  const isForced = (r: (typeof play.runners)[number]) => r.from < 0 || r.start === undefined;
  play.runners.push({ slot: batterSlot, from: -1, to: k >= 1 ? Math.min(3, k - 1) : 0 });
  // 刺せる走者がいれば、いちばん先の走者を刺しに、その塁へ投げる
  let target: (typeof play.runners)[number] | null = null;
  for (const r of play.runners) {
    if (r.to <= r.from) continue;
    const margin = arrive(r.from, r.to) - tThrow(r.to);
    if (margin > (k === 0 && !isForced(r) ? BB.tagMargin : 2) && (!target || r.to > target.to)) target = r;
  }
  const bat = play.runners[play.runners.length - 1];
  if (target) {
    target.out = true;
    play.throwTo = target.to;
  } else play.throwTo = k >= 1 ? Math.min(3, k) : 0;
  play.throwArrive = Math.round(tThrow(play.throwTo));
  if (selfRun(play.throwTo)) play.selfTag = true;
  const baseName = ['1塁', '2塁', '3塁', 'ホーム'];
  if (k === 0) {
    play.bases = target === bat ? 0 : 1;
    // 打った人を1塁で刺した＝ゴロアウト、ほかの走者を刺した＝フィルダースチョイス、だれも刺せない＝内野安打
    play.result = target === bat ? 'groundout' : target ? 'fc' : 'single';
  } else {
    play.bases = k;
    play.result = k === 1 ? 'single' : k === 2 ? 'double' : k === 3 ? 'triple' : 'homer';
  }
  if (target && target !== bat) play.note = `${baseName[target.to]}でアウト`;
  play.end = Math.round(Math.max(play.throwArrive, arrive(-1, bat.to))) + 20;
  // ダブルプレー：内野ゴロで先の走者を（押し出しで）刺したあと、1塁へ転送して打った人も刺す
  if (k === 0 && target && target !== bat && outs + 1 < BB.outsPerHalf && target.to >= 1) {
    const relayAt = play.throwArrive + BB.relayTransfer;
    const relayArrive = relayAt + (60 * Math.hypot(BASES[0][0] - BASES[target.to][0], BASES[0][1] - BASES[target.to][1])) / BB.throwV;
    if (relayArrive < arrive(-1, 0) - 2) {
      bat.out = true;
      play.result = 'dp';
      play.bases = 0;
      play.relayTo = 0;
      play.relayAt = Math.round(relayAt);
      play.relayArrive = Math.round(relayArrive);
      play.note = undefined;
      play.end = play.relayArrive + 25;
    }
  }
  return play;
}

/** 端末に送らないもの（設定・乱数・サーバーだけで使うもの） */
const SNAP_SKIP = new Set(['setup', 'rng', 'events', 'prevButtons', 'whiffs', 'remote', 'swingReq', 'throwReq', 'takeReq', 'landing', 'resolved', 'pathCache']);

/** 結果の名前 */
export const BB_RESULT_NAMES: Record<BBResult, string> = {
  single: 'ヒット',
  double: 'ツーベース',
  triple: 'スリーベース',
  homer: 'ホームラン',
  walk: 'フォアボール',
  fc: 'フィルダースチョイス',
  dp: 'ダブルプレー',
  hbp: 'デッドボール',
  strikeout: '三振',
  groundout: 'ゴロアウト',
  flyout: 'フライアウト',
  lineout: 'ライナーアウト',
};
