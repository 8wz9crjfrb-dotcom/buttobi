// 戦績・称号・デイリーミッション・チュートリアルの進み具合（端末のブラウザに保存）

import { CHARACTERS, getCharacter } from '../shared/characters';
import { GACHA_COSTUMES } from '../shared/costumes';
import { dayKey, GACHA_COST, type Wallet } from './wallet';

const KEY = 'buttobi-progress-v1';

export interface CharRecord {
  matches: number;
  wins: number;
  kos: number;
  falls: number;
  dealt: number;
}

export interface Totals {
  matches: number;
  wins: number;
  kos: number;
  throws: number;
  taunts: number;
  specials: number;
  items: number;
}

export interface MissionState {
  id: string;
  progress: number;
  done: boolean;
}

export interface Progress {
  records: Record<string, CharRecord>;
  totals: Totals;
  /** 手に入れた称号 */
  titles: string[];
  missions: { day: string; list: MissionState[]; bonus: boolean };
  tutorialDone: boolean;
  /** チュートリアルをやるか一度聞いた */
  tutorialAsked?: boolean;
  /** 100人組手の自己ベスト（倒した数と、そのときの時間） */
  hordeBest?: { kos: number; frames: number; charId: string };
  /** トーナメントの成績（優勝・3位の回数） */
  /** トーナメント：優勝・3位・準優勝の回数（準優勝はあとから足したので、ないこともある） */
  tour?: { wins: number; third: number; second?: number };
  /** ルール（モード）ごとの勝ち数（称号用） */
  modeWins?: Record<string, number>;
  /** 野球の成績（試合・勝ち・安打・ホームラン・投げて取った三振）。称号に使う */
  bb?: { games: number; wins: number; hits: number; hr: number; ks: number };
  /** 勝敗予想の成績（予想した回数・当たった回数・予想でもらったコイン） */
  pred?: { n: number; hit: number; coins: number };
  /** メニューの赤い点：最後にその画面を開いたときの状態（開くと赤い点が消える） */
  /** afford：最後に見たとき、ガチャを引けるだけコインがあったか */
  seen?: { coins: number; missionDay: string; missionsDone: number; titles: number; afford?: boolean };
  /**
   * 称号に数える記録。ひとりで遊ぶ試合（CPU戦・野球のCPU戦・100人組手）は、CPUの強さが TITLE_CPU_LEVEL 以上のときだけ足す。
   * オンライン対戦はいつも足す。この仕組みを入れる前の記録は、はじめて読み込んだときにそのまま写す
   */
  titleStats?: TitleStats;
  /** プレイヤーレベル（lv）と、今のレベルでたまっている経験値（xp）・これまでの経験値の合計（total） */
  level?: { lv: number; xp: number; total: number };
  /** 連勝：今の連勝数・一番長い連勝・最後に止まった連勝（2連勝以上のとき） */
  winStreak?: { cur: number; best: number };
}

export interface TitleStats {
  totals: Totals;
  modeWins: Record<string, number>;
  /** キャラごとの勝ち数 */
  charWins: Record<string, number>;
  bb: { games: number; wins: number; hits: number; hr: number; ks: number };
}

/** ひとりで遊ぶとき、称号に数えるCPUの強さ（これ以上） */
export const TITLE_CPU_LEVEL = 7;

/** 称号に数える記録（なければ、今までの記録から作る） */
export function titleStatsOf(p: Progress): TitleStats {
  return (p.titleStats ??= {
    totals: { ...p.totals },
    modeWins: { ...(p.modeWins ?? {}) },
    charWins: Object.fromEntries(Object.entries(p.records).map(([k, r]) => [k, r.wins])),
    bb: { games: 0, wins: 0, hits: 0, hr: 0, ks: 0, ...(p.bb ?? {}) },
  });
}

/** 称号の条件を調べるときに使う記録（勝利・撃墜などの数は、称号に数える記録に置きかえる） */
function titleView(p: Progress): Progress {
  const ts = titleStatsOf(p);
  return {
    ...p,
    totals: ts.totals,
    modeWins: ts.modeWins,
    records: Object.fromEntries(Object.entries(ts.charWins).map(([k, wins]) => [k, { matches: 0, wins, kos: 0, falls: 0, dealt: 0 }])),
    bb: ts.bb,
  };
}

// ---------------------------------------------------------------- プレイヤーレベル
export const LEVEL_MAX = 99;
/** レベル lv から次のレベルに上がるのに要る経験値（レベルが上がるほど多くなる） */
export function xpNeed(lv: number): number {
  return 80 + 20 * lv + 2 * lv * lv;
}
/** ひとりで遊ぶ試合の経験値の倍率（オンラインより上がりにくい） */
export const SOLO_XP_RATE = 0.4;
/** 1試合でもらえる経験値（もとの量）。ひとりで遊ぶ試合は SOLO_XP_RATE をかける */
export function matchXp(o: { online: boolean; won: boolean; kos: number; horde?: number; baseball?: boolean }): number {
  const base = o.horde !== undefined ? 10 + Math.min(100, o.horde) : 20 + (o.won ? 20 : 0) + Math.min(10, o.kos) * 3;
  return o.online ? base : Math.max(1, Math.round(base * SOLO_XP_RATE));
}
/** レベルが上がったときのコイン（10の倍数のレベルは多め） */
export function levelReward(lv: number): number {
  return lv % 10 === 0 ? 200 : 30;
}
export interface XpGain {
  /** もらった経験値 */
  xp: number;
  from: { lv: number; xp: number };
  to: { lv: number; xp: number };
  /** 上がったレベル（順に） */
  ups: number[];
  coins: number;
}
/** 経験値を足して、レベルが上がったらコインを渡す */
export function addXp(p: Progress, w: Wallet, xp: number): XpGain {
  const st = (p.level ??= { lv: 1, xp: 0, total: 0 });
  const from = { lv: st.lv, xp: st.xp };
  const ups: number[] = [];
  let coins = 0;
  st.total += xp;
  st.xp += xp;
  while (st.lv < LEVEL_MAX && st.xp >= xpNeed(st.lv)) {
    st.xp -= xpNeed(st.lv);
    st.lv++;
    ups.push(st.lv);
    coins += levelReward(st.lv);
  }
  if (st.lv >= LEVEL_MAX) st.xp = 0;
  w.coins += coins;
  return { xp, from, to: { lv: st.lv, xp: st.xp }, ups, coins };
}

// ---------------------------------------------------------------- 連勝
/** 勝ち負けを記録する。止まった連勝（2連勝以上のとき）を返す */
export function recordStreak(p: Progress, won: boolean): { cur: number; ended: number } {
  const st = (p.winStreak ??= { cur: 0, best: 0 });
  if (won) {
    st.cur++;
    st.best = Math.max(st.best, st.cur);
    return { cur: st.cur, ended: 0 };
  }
  const ended = st.cur >= 2 ? st.cur : 0;
  st.cur = 0;
  return { cur: 0, ended };
}

// ---------------------------------------------------------------- メニューの赤い点（一度見ると消える）
function seenOf(p: Progress): NonNullable<Progress['seen']> {
  return (p.seen ??= { coins: 0, missionDay: '', missionsDone: 0, titles: 0 });
}

/** ガチャ：前に見たときよりコインが増えていて、1回引ける */
export function gachaBadge(p: Progress, w: Wallet, cost: number): boolean {
  // 赤い点は「引けない → 引ける」に変わったときだけ（もともと引ける状態でコインが少し増えただけでは出さない）
  const s = seenOf(p);
  if (w.coins < cost) {
    s.afford = false;
    return false;
  }
  return s.afford === undefined ? w.coins > s.coins : !s.afford;
}

/** 戦績・ミッション：今日のミッションをまだ見ていない／ミッションを達成した／称号が増えた */
export function recordsBadge(p: Progress): boolean {
  const s = p.seen;
  const done = p.missions.list.filter((m) => m.done).length;
  return !s || s.missionDay !== p.missions.day || done > s.missionsDone || p.titles.length > s.titles;
}

/** ガチャ画面を開いた */
export function markGachaSeen(p: Progress, w: Wallet): void {
  seenOf(p).coins = w.coins;
  seenOf(p).afford = w.coins >= GACHA_COST.one;
}

/** 戦績・ミッション画面を開いた */
export function markRecordsSeen(p: Progress): void {
  const s = seenOf(p);
  s.missionDay = p.missions.day;
  s.missionsDone = p.missions.list.filter((m) => m.done).length;
  s.titles = p.titles.length;
}

// ---------------------------------------------------------------- 100人組手
/** 敵のCPUの強さ（はじめ）と、何人倒すごとに強くなるか */
export const HORDE_CPU_LEVEL = 2;
export const HORDE_LEVEL_STEP = 25;
/** 区切りごとに上がる強さ（2 → 3 → 4 → 5） */
export const HORDE_LEVEL_ADD = 1;
/** 100人組手のコイン：10人ごとに5コイン、全員倒すと100コイン追加 */
export function hordeReward(kos: number, total: number): number {
  return Math.floor(kos / 10) * 5 + (kos >= total ? 100 : 0);
}

/** 1試合の自分の成績（main.ts で数える） */
export interface MatchStats {
  charId: string;
  won: boolean;
  kos: number;
  falls: number;
  dealt: number;
  throws: number;
  taunts: number;
  specials: number;
  smashes: number;
  items: number;
  /** ルール（モード）。100人組手は入れない */
  mode?: string;
}

// ---------------------------------------------------------------- 称号
export interface TitleDef {
  id: string;
  name: string;
  /** 手に入れる条件（表示用） */
  cond: string;
  coins: number;
  check(p: Progress, w: Wallet): boolean;
}

/** 名前を変えた称号（前の名前 → 今の名前）。プロフィールに前の名前を設定していた人も、そのまま表示できるように */
export const RENAMED_TITLES: Record<string, string> = { ぶっとびの王: 'トバセの王', ぶっとび中毒: 'トバセ中毒', 石油王: '錬金術師' };
/**
 * 名前を別の称号へ移した称号：前は id=from の称号の名前だった name が、今は id=to の称号の名前になった。
 * to をまだ持っていない人がその名前を表示していたら、from の今の名前に入れ替える（50撃墜の「撃墜王」→「撃墜スナイパー」）
 */
export const MOVED_TITLES: { name: string; from: string; to: string }[] = [{ name: '撃墜王', from: 'ko50', to: 'ko1000' }];

/** 称号の種類（戦績・ミッションの称号の画面で、この順にまとめて並べる） */
export const TITLE_GROUPS: { name: string; match: (id: string) => boolean }[] = [
  { name: '勝利・撃墜', match: (id) => /^(win|ko|match)\d/.test(id) },
  { name: 'わざ・プレイ', match: (id) => /^(throw|taunt|item|special)\d/.test(id) },
  { name: 'ルール別', match: (id) => id.startsWith('mode-') },
  { name: '100人組手', match: (id) => id.startsWith('horde') },
  { name: 'トーナメント・予想', match: (id) => /^(tour|pred)\d/.test(id) },
  { name: '衣装・ログイン', match: (id) => /^(costume|login)/.test(id) },
  { name: 'キャラマスター', match: (id) => id.startsWith('master-') },
];

/** キャラで300勝の称号（キャラにちなんだ名前。衣装・ほかの称号・技の名前と重ならないもの） */
const MASTER300: Record<string, string> = {
  guard: '最後の防衛線',
  hacker: '管理者権限',
  thief: '盗めぬものなし',
  streamer: '殿堂入り配信者',
  dopa: 'おすすめ欄の支配者',
  gacha: '排出率の支配者',
  courier: '伝説の配達王',
  ai: '全知のモデル',
  trainer: '筋肉の伝道師',
  threeb: '夜の帝王',
  menhera: '運命の赤い糸',
};

export const TITLES: TitleDef[] = [
  { id: 'win1', name: 'はじめての勝利', cond: '1回勝つ', coins: 50, check: (p) => p.totals.wins >= 1 },
  { id: 'win10', name: '駆け出しファイター', cond: '通算10勝', coins: 100, check: (p) => p.totals.wins >= 10 },
  { id: 'win50', name: '歴戦の勇者', cond: '通算50勝', coins: 200, check: (p) => p.totals.wins >= 50 },
  { id: 'win100', name: 'トバセの王', cond: '通算100勝', coins: 500, check: (p) => p.totals.wins >= 100 },
  { id: 'ko50', name: '撃墜スナイパー', cond: '通算50撃墜', coins: 150, check: (p) => p.totals.kos >= 50 },
  { id: 'throw30', name: '投げ名人', cond: '投げを30回決める', coins: 100, check: (p) => p.totals.throws >= 30 },
  { id: 'taunt20', name: '目立ちたがり', cond: 'アピールを20回する', coins: 50, check: (p) => p.totals.taunts >= 20 },
  { id: 'item30', name: 'アイテムハンター', cond: 'アイテムを30回拾う', coins: 100, check: (p) => p.totals.items >= 30 },
  { id: 'costume12', name: 'おしゃれさん', cond: '衣装を12着集める', coins: 150, check: (_p, w) => w.owned.length >= 12 },
  { id: 'costumeAll', name: 'コンプリート', cond: '衣装を全部集める', coins: 500, check: (_p, w) => GACHA_COSTUMES.every((c) => w.owned.includes(c.id)) },
  { id: 'horde10', name: '組手入門', cond: '100人組手で10人倒す', coins: 100, check: (p) => (p.hordeBest?.kos ?? 0) >= 10 },
  { id: 'horde30', name: '組手の達人', cond: '100人組手で30人倒す', coins: 200, check: (p) => (p.hordeBest?.kos ?? 0) >= 30 },
  { id: 'horde50', name: '折り返し地点', cond: '100人組手で50人倒す', coins: 300, check: (p) => (p.hordeBest?.kos ?? 0) >= 50 },
  { id: 'horde70', name: '組手の猛者', cond: '100人組手で70人倒す', coins: 500, check: (p) => (p.hordeBest?.kos ?? 0) >= 70 },
  { id: 'horde90', name: 'あと一歩', cond: '100人組手で90人倒す', coins: 700, check: (p) => (p.hordeBest?.kos ?? 0) >= 90 },
  { id: 'horde100', name: '百人斬り', cond: '100人組手をクリアする', coins: 1000, check: (p) => (p.hordeBest?.kos ?? 0) >= 100 },
  { id: 'tour1', name: '初優勝', cond: 'トーナメントで1回優勝する', coins: 100, check: (p) => (p.tour?.wins ?? 0) >= 1 },
  { id: 'tour3', name: 'トーナメント王者', cond: 'トーナメントで3回優勝する', coins: 300, check: (p) => (p.tour?.wins ?? 0) >= 3 },
  { id: 'pred10', name: '予想名人', cond: '勝敗予想を10回当てる', coins: 100, check: (p) => (p.pred?.hit ?? 0) >= 10 },
  { id: 'pred300', name: '予想王', cond: '勝敗予想で合計300コインもらう', coins: 200, check: (p) => (p.pred?.coins ?? 0) >= 300 },
  { id: 'login7', name: '皆勤賞', cond: '7日連続でログイン', coins: 100, check: (_p, w) => w.streak >= 7 },
  // 積み重ね
  { id: 'win300', name: '伝説のファイター', cond: '通算300勝', coins: 800, check: (p) => p.totals.wins >= 300 },
  { id: 'ko200', name: '撃墜マシーン', cond: '通算200撃墜', coins: 300, check: (p) => p.totals.kos >= 200 },
  { id: 'ko500', name: '撃墜レジェンド', cond: '通算500撃墜', coins: 400, check: (p) => p.totals.kos >= 500 },
  { id: 'ko1000', name: '撃墜王', cond: '通算1000撃墜', coins: 700, check: (p) => p.totals.kos >= 1000 },
  { id: 'match100', name: '場慣れファイター', cond: '100試合する', coins: 100, check: (p) => p.totals.matches >= 100 },
  { id: 'match500', name: 'トバセ好き', cond: '500試合する', coins: 250, check: (p) => p.totals.matches >= 500 },
  { id: 'match1000', name: 'トバセ中毒', cond: '1000試合する', coins: 500, check: (p) => p.totals.matches >= 1000 },
  { id: 'special500', name: '必殺技マニア', cond: '必殺技を500回使う', coins: 150, check: (p) => p.totals.specials >= 500 },
  { id: 'special1000', name: '必殺技の達人', cond: '必殺技を1000回使う', coins: 300, check: (p) => p.totals.specials >= 1000 },
  { id: 'special5000', name: '必殺技の鬼', cond: '必殺技を5000回使う', coins: 500, check: (p) => p.totals.specials >= 5000 },
  { id: 'special10000', name: '必殺技の神', cond: '必殺技を10000回使う', coins: 1000, check: (p) => p.totals.specials >= 10000 },
  { id: 'costume24', name: '着せ替え上手', cond: '衣装を24着集める', coins: 300, check: (_p, w) => w.owned.length >= 24 },
  { id: 'login30', name: '常連さん', cond: '30日連続でログイン', coins: 300, check: (_p, w) => (w.run ?? 0) >= 30 },
  // ルール（モード）別
  ...(
    [
      ['ball', '玉入れ', 'ゴールハンター', 'ストライカー', '玉入れの神'],
      ['crown', '王冠うばい', '王様', '大王', '皇帝'],
      ['vault', '金塊どろぼう', '金庫番', '鉄壁の金庫番', '伝説の金庫番'],
      ['bounty', '賞金首', '賞金稼ぎ', '凄腕ハンター', '伝説の賞金稼ぎ'],
      ['coins', 'コイン集め', '大富豪', '億万長者', '錬金術師'],
      ['area', 'エリアバトル', '陣取り名人', '領主', '天下統一'],
    ] as const
  ).flatMap(([mode, label, n10, n50, n100]) =>
    (
      [
        [10, n10, 150, ''],
        [50, n50, 300, '-50'],
        [100, n100, 600, '-100'],
      ] as const
    ).map(([wins, name, coins, suffix]) => ({
      id: `mode-${mode}${suffix}`,
      name,
      cond: `${label}で${wins}勝`,
      coins,
      check: (p: Progress) => (p.modeWins?.[mode] ?? 0) >= wins,
    })),
  ),
  // 野球（試合・勝ち・ホームラン・安打・奪三振）
  ...(
    [
      ['games1', 'プレイボール', '野球を1試合する', 50, (b) => b.games >= 1],
      ['win1', '初勝利のウイニングボール', '野球で1回勝つ', 50, (b) => b.wins >= 1],
      ['win10', 'エースの風格', '野球で10勝', 150, (b) => b.wins >= 10],
      ['win30', '常勝チーム', '野球で30勝', 300, (b) => b.wins >= 30],
      ['hr1', '初アーチ', 'ホームランを1本打つ', 50, (b) => b.hr >= 1],
      ['hr10', 'スラッガー', '通算ホームラン10本', 150, (b) => b.hr >= 10],
      ['hr30', 'ホームラン王', '通算ホームラン30本', 300, (b) => b.hr >= 30],
      ['hit50', 'ヒットメーカー', '通算50安打', 150, (b) => b.hits >= 50],
      ['k30', '奪三振ショー', '通算30奪三振', 150, (b) => b.ks >= 30],
      ['k100', 'ドクターK', '通算100奪三振', 300, (b) => b.ks >= 100],
    ] as [string, string, string, number, (b: NonNullable<Progress['bb']>) => boolean][]
  ).map(([id, name, cond, coins, ok]) => ({
    id: `mode-bb-${id}`,
    name,
    cond,
    coins,
    check: (p: Progress) => !!p.bb && ok(p.bb),
  })),
  ...CHARACTERS.flatMap((c) =>
    (
      [
        [10, `${c.name}マスター`, 100, ''],
        [50, `${c.name}の達人`, 300, '-50'],
        [100, `${c.name}の伝説`, 600, '-100'],
        [300, MASTER300[c.id] ?? `${c.name}の神`, 1000, '-300'],
      ] as const
    ).map(([wins, name, coins, suffix]) => ({
      id: `master-${c.id}${suffix}`,
      name,
      cond: `${c.name}で${wins}勝`,
      coins,
      check: (p: Progress) => (p.records[c.id]?.wins ?? 0) >= wins,
    })),
  ),
];

// ---------------------------------------------------------------- デイリーミッション
export interface MissionDef {
  id: string;
  /** 表示用の説明（キャラ指定のミッションは日ごとに変わる） */
  text(day: string): string;
  goal: number;
  /** 1試合ぶんでどれだけ進むか */
  add(s: MatchStats, day: string): number;
}

/** 日付から決まる「今日のキャラ」 */
function charOfDay(day: string): string {
  let h = 0;
  for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CHARACTERS[h % CHARACTERS.length].id;
}

export const MISSIONS: MissionDef[] = [
  { id: 'play2', text: () => '対戦を2回する', goal: 2, add: () => 1 },
  { id: 'win1', text: () => '対戦で1回勝つ', goal: 1, add: (s) => (s.won ? 1 : 0) },
  { id: 'ko3', text: () => '相手を3回撃墜する', goal: 3, add: (s) => s.kos },
  { id: 'special10', text: () => '必殺技を10回使う', goal: 10, add: (s) => s.specials },
  { id: 'throw3', text: () => '投げを3回決める', goal: 3, add: (s) => s.throws },
  { id: 'smash3', text: () => 'スマッシュ攻撃か溜め攻撃を3回出す', goal: 3, add: (s) => s.smashes },
  { id: 'taunt1', text: () => 'アピールを1回する', goal: 1, add: (s) => s.taunts },
  { id: 'item2', text: () => 'アイテムを2回拾う', goal: 2, add: (s) => s.items },
  { id: 'char1', text: (d) => `${getCharacter(charOfDay(d)).name}で1回対戦する`, goal: 1, add: (s, d) => (s.charId === charOfDay(d) ? 1 : 0) },
];

/** ミッション1つの報酬と、3つ全部やったときのおまけ */
export const MISSION_REWARD = 50;
export const MISSION_BONUS = 100;

function freshMissions(day: string): Progress['missions'] {
  // 日付から3つ選ぶ（同じ日なら毎回同じ）
  let h = 7;
  for (const ch of day) h = (h * 131 + ch.charCodeAt(0)) >>> 0;
  const pool = [...MISSIONS];
  const list: MissionState[] = [];
  for (let i = 0; i < 3; i++) {
    h = (h * 1103515245 + 12345) >>> 0;
    const m = pool.splice(h % pool.length, 1)[0];
    list.push({ id: m.id, progress: 0, done: false });
  }
  return { day, list, bonus: false };
}

function fresh(): Progress {
  return {
    records: {},
    totals: { matches: 0, wins: 0, kos: 0, throws: 0, taunts: 0, specials: 0, items: 0 },
    titles: [],
    missions: freshMissions(dayKey(new Date())),
    tutorialDone: false,
    titleStats: { totals: { matches: 0, wins: 0, kos: 0, throws: 0, taunts: 0, specials: 0, items: 0 }, modeWins: {}, charWins: {}, bb: { games: 0, wins: 0, hits: 0, hr: 0, ks: 0 } },
  };
}

export function loadProgress(): Progress {
  const p = loadProgressRaw();
  // テスト版：称号も全部持っている（コインはもらわない）
  if (import.meta.env.VITE_TEST === '1') p.titles = [...new Set([...p.titles, ...TITLES.map((t) => t.id)])];
  return p;
}

function loadProgressRaw(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh();
    const saved = JSON.parse(raw) as Partial<Progress>;
    const p = { ...fresh(), ...saved } as Progress;
    // 前の版の記録：称号に数える記録はまだないので、今までの記録から作る（空の初期値を使わない）
    if (!saved.titleStats) p.titleStats = undefined;
    p.totals = { ...fresh().totals, ...p.totals };
    if (!Array.isArray(p.titles)) p.titles = [];
    if (!p.records || typeof p.records !== 'object') p.records = {};
    // 称号に数える記録がまだなければ、今までの記録から作る
    titleStatsOf(p);
    return p;
  } catch {
    return fresh();
  }
}

export function saveProgress(p: Progress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* 保存できない環境 */
  }
}

/** 日付が変わっていたら、今日のミッションに入れ替える */
export function refreshMissions(p: Progress, now = new Date()): void {
  const day = dayKey(now);
  if (p.missions?.day !== day) p.missions = freshMissions(day);
}

export function missionText(id: string, day: string): string {
  return MISSIONS.find((m) => m.id === id)?.text(day) ?? id;
}

export function missionGoal(id: string): number {
  return MISSIONS.find((m) => m.id === id)?.goal ?? 1;
}

/** 新しく手に入れた称号を調べて、コインを渡す */
export function checkTitles(p: Progress, w: Wallet): TitleDef[] {
  const got: TitleDef[] = [];
  const view = titleView(p);
  for (const t of TITLES) {
    if (p.titles.includes(t.id) || !t.check(view, w)) continue;
    p.titles.push(t.id);
    w.coins += t.coins;
    got.push(t);
  }
  return got;
}

/**
 * 1試合の結果を記録する。終わったミッション・手に入れた称号と、もらったコインを返す。
 * titleOk = 称号に数える試合（オンライン、または CPU の強さが TITLE_CPU_LEVEL 以上）。ミッションはいつも進む
 */
export function recordMatch(p: Progress, w: Wallet, s: MatchStats, now = new Date(), titleOk = true): { missions: string[]; bonus: boolean; titles: TitleDef[]; coins: number } {
  refreshMissions(p, now);
  // 称号に数える記録は、この試合を足す前の記録から作る（はじめての人・前の版の人）
  titleStatsOf(p);
  const before = w.coins;
  const r = (p.records[s.charId] ??= { matches: 0, wins: 0, kos: 0, falls: 0, dealt: 0 });
  r.matches++;
  if (s.won) r.wins++;
  if (s.won && s.mode) (p.modeWins ??= {})[s.mode] = (p.modeWins[s.mode] ?? 0) + 1;
  r.kos += s.kos;
  r.falls += s.falls;
  r.dealt += Math.round(s.dealt);
  const t = p.totals;
  t.matches++;
  if (s.won) t.wins++;
  t.kos += s.kos;
  t.throws += s.throws;
  t.taunts += s.taunts;
  t.specials += s.specials;
  t.items += s.items;
  if (titleOk) {
    const ts = titleStatsOf(p);
    const tt = ts.totals;
    tt.matches++;
    if (s.won) {
      tt.wins++;
      ts.charWins[s.charId] = (ts.charWins[s.charId] ?? 0) + 1;
      if (s.mode) ts.modeWins[s.mode] = (ts.modeWins[s.mode] ?? 0) + 1;
    }
    tt.kos += s.kos;
    tt.throws += s.throws;
    tt.taunts += s.taunts;
    tt.specials += s.specials;
    tt.items += s.items;
  }
  const done: string[] = [];
  for (const m of p.missions.list) {
    if (m.done) continue;
    const def = MISSIONS.find((x) => x.id === m.id);
    if (!def) continue;
    m.progress = Math.min(def.goal, m.progress + def.add(s, p.missions.day));
    if (m.progress >= def.goal) {
      m.done = true;
      w.coins += MISSION_REWARD;
      done.push(def.text(p.missions.day));
    }
  }
  let bonus = false;
  if (!p.missions.bonus && p.missions.list.every((m) => m.done)) {
    p.missions.bonus = true;
    w.coins += MISSION_BONUS;
    bonus = true;
  }
  const titles = checkTitles(p, w);
  return { missions: done, bonus, titles, coins: w.coins - before };
}
