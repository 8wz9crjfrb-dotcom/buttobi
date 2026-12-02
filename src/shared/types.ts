// 端末（クライアント）とサーバーで共用する型定義

export const BTN_A = 1;
export const BTN_B = 2;
export const BTN_JUMP = 4;
export const BTN_SHIELD = 8;

/** 1フレーム分の入力。mx/my はスティック（-1〜1、上が +）。buttons はビットの組み合わせ */
export interface InputState {
  mx: number;
  my: number;
  buttons: number;
}

export const EMPTY_INPUT: InputState = { mx: 0, my: 0, buttons: 0 };

export type FighterStateName =
  | 'idle'
  | 'run'
  | 'air'
  | 'land'
  | 'attack'
  | 'hitstun'
  | 'shield'
  | 'shieldbreak'
  | 'dodge'
  | 'airdodge'
  | 'ledge'
  | 'helpless'
  | 'dead'
  | 'respawn'
  | 'sleep'
  | 'grab'
  | 'grabbed';

export const STATE_NAMES: FighterStateName[] = [
  'idle',
  'run',
  'air',
  'land',
  'attack',
  'hitstun',
  'shield',
  'shieldbreak',
  'dodge',
  'airdodge',
  'ledge',
  'helpless',
  'dead',
  'respawn',
  'sleep',
  'grab',
  'grabbed',
];

export type MoveId =
  | 'jab'
  | 'side'
  | 'smash'
  | 'up'
  | 'down'
  | 'nair'
  | 'fair'
  | 'bair'
  | 'uair'
  | 'dair'
  | 'nspecial'
  | 'sspecial'
  | 'uspecial'
  | 'dspecial'
  | 'grab'
  | 'charge'
  | 'pummel'
  | 'fthrow'
  | 'bthrow'
  | 'uthrow'
  | 'dthrow'
  | 'taunt';

export const MOVE_IDS: MoveId[] = [
  'jab',
  'side',
  'smash',
  'up',
  'down',
  'nair',
  'fair',
  'bair',
  'uair',
  'dair',
  'nspecial',
  'sspecial',
  'uspecial',
  'dspecial',
  'grab',
  'charge',
  'pummel',
  'fthrow',
  'bthrow',
  'uthrow',
  'dthrow',
  'taunt',
];

/** stock = 残機制、time = タイム制、stamina = 体力制（HPが0になるか場外で撃墜） */
export type RuleMode = 'stock' | 'time' | 'stamina' | 'area' | 'ball' | 'crown' | 'vault' | 'bounty' | 'coins' | 'baseball';

/** 赤・青の2チームで戦うルール（玉入れ・金庫まもり）。チームはいつも2つで、選んだ番号を2で割った余りで決まる */
export function isTwoTeam(mode: RuleMode | undefined): boolean {
  return mode === 'ball' || mode === 'vault' || mode === 'baseball';
}

/** 残機を使わない（何度でも復活する）ルール */
export function isNoStock(mode: RuleMode | undefined): boolean {
  return mode === 'time' || mode === 'area' || mode === 'ball' || mode === 'crown' || mode === 'vault' || mode === 'bounty' || mode === 'coins';
}
/** エリアバトルのエリアの形：移動する1つ／動かない2つ／おまかせ（試合ごとにどちらか） */
export type AreaShape = 'move' | 'fix2' | 'random';

export interface MatchRules {
  mode: RuleMode;
  stocks: number;
  /** 制限時間（秒） */
  timeLimit: number;
  /** アイテムが出る */
  items?: boolean;
  /** 出るアイテムの種類（番号。なければ全部）。乱入アイテムもこの中から選ぶ */
  itemKinds?: number[];
  /** アイテムの出る頻度（なければ普通） */
  itemRate?: 'low' | 'mid' | 'high';
  /** ステージギミックが動く */
  gimmicks?: boolean;
  /** 体力制のHP */
  hp?: number;
  /** チーム戦 */
  teams?: boolean;
  /** チーム戦で味方にも攻撃が当たる */
  /** 前の版の「味方への攻撃：当たる」。今は使わない（味方には当たらない） */
  friendlyFire?: boolean;
  /** 100人組手：倒す敵の人数（端末だけで遊ぶモード。players の先頭が自分、ほかは全員敵） */
  horde?: number;
  /** エリアバトルのエリアの形 */
  area?: AreaShape;
  /** 玉入れ：先に何点入れたら勝ちか */
  goals?: number;
  /** 玉入れ：相手チームに攻撃が当たる（false ならボールにだけ当たる。未指定は当たる） */
  pvp?: boolean;
  /** 王冠うばい：王冠を合計何秒持ったら勝ちか */
  crownGoal?: number;
  /** 金庫まもり（前の版）：金庫の耐久。今は使わない */
  vaultHp?: number;
  /** 金塊どろぼう：先に何本運び込んだら勝ちか */
  vaultGoal?: number;
  /** 野球：イニング数 */
  innings?: number;
  /** 野球：同点なら延長戦をする（なし = する） */
  bbExtra?: boolean;
  /** 野球：先攻・後攻（random = ランダム、a = CPU戦は自分が先攻／オンラインは赤が先攻、b = その逆） */
  bbFirst?: 'random' | 'a' | 'b';
  /** 野球（CPU戦）：1チームの人数（1〜3） */
  bbSize?: number;
  /** 野球：スタジアム（day = 昼、night = ナイター、bay = ハーバー、wall = レンガの壁、random = ランダム） */
  bbStadium?: string;
}

/** 体力制のHP（未指定のとき） */
export const DEFAULT_HP = 150;
/** チームの数（赤・青・緑・黄） */
export const TEAM_COUNT = 4;

/** 決まりの初期値。ストック制は時間制限なし（timeLimit 0） */
export const DEFAULT_RULES: MatchRules = { mode: 'stock', stocks: 3, timeLimit: 0, items: false, gimmicks: false };

export interface PlayerSetup {
  slot: number;
  name: string;
  charId: string;
  cpu: boolean;
  cpuLevel: number;
  /** 衣装の id（未指定ならいつもの服） */
  costume?: string;
  /** チーム（0〜3。チーム戦のときだけ使う） */
  team?: number;
}

export interface MatchSetup {
  players: PlayerSetup[];
  stageId: string;
  rules: MatchRules;
  seed: number;
}

/** 演出用のイベント（ヒット・撃墜など） */
export type GameEvent =
  /** 当たった（s = 当たった人、a = 当てた人） */
  | { k: 'hit'; x: number; y: number; p: number; s: number; a?: number }
  | { k: 'shield'; x: number; y: number }
  /** 撃墜（s = 撃墜された人、a = 撃墜した人。自滅などは無し） */
  | { k: 'ko'; x: number; y: number; s: number; a?: number }
  | { k: 'jump'; s: number }
  | { k: 'land'; x: number; y: number; s: number; p: number }
  | { k: 'counter'; x: number; y: number; s: number }
  | { k: 'flash'; x: number; y: number; s: number }
  | { k: 'boom'; x: number; y: number }
  /** w = ワープホールの出口から出てきた */
  | { k: 'teleport'; x: number; y: number; s: number; w?: 1 }
  | { k: 'sleep'; x: number; y: number; s: number }
  | { k: 'gacha'; x: number; y: number; s: number; r: number }
  | { k: 'absorb'; x: number; y: number; s: number }
  | { k: 'heal'; x: number; y: number; s: number }
  | { k: 'buff'; s: number }
  | { k: 'poof'; x: number; y: number }
  /** 玉入れ：ゴール（t = 点を取ったチーム、s = 最後にボールに触った人） */
  /** p = 入った点（2ポイントラインの外からなら2） */
  | { k: 'goal'; x: number; y: number; t: number; s: number; p?: number }
  /** 玉入れ：ボールを打った */
  /** 玉入れで投げた。s = 投げた人、pass = 1 ならパス（頭の上に「シュート！」「パス！」を出す） */
  | { k: 'kick'; x: number; y: number; p: number; s?: number; pass?: number }
  | { k: 'swap'; x: number; y: number; x2: number; y2: number; s: number }
  | { k: 'pull'; x: number; y: number; tx: number; ty: number }
  | { k: 'shot'; s: number }
  /** アピール（i = セリフの番号） */
  | { k: 'taunt'; s: number; i: number }
  /** アイテムを拾った（t = 種類） */
  | { k: 'item'; s: number; t: number; x: number; y: number }
  /** Ctrl+Z（ハッカー）：(x, y) から (tx, ty) へ戻った */
  | { k: 'rewind'; x: number; y: number; tx: number; ty: number; s: number }
  /** 王冠うばい：王冠を手に入れた・奪った */
  | { k: 'crown'; s: number; x: number; y: number }
  /** 金塊どろぼう：金庫の扉に攻撃が当たった（t = 金庫の番号、p = ダメージ）・扉が開いた・閉まった */
  | { k: 'vhit'; x: number; y: number; t: number; p: number }
  | { k: 'vopen'; x: number; y: number; t: number }
  /** エリアバトル：ラストスパートが始まった（ゲージ2倍） */
  | { k: 'arush' }
  | { k: 'vclose'; x: number; y: number; t: number }
  /** 金塊どろぼう：金塊を持った（t = どちらの金庫の金塊か）・落とした・持ち主の金庫へ戻った・運び込んで点が入った（t = 点が入ったチーム） */
  | { k: 'vgrab'; x: number; y: number; s: number; t: number }
  | { k: 'vdrop'; x: number; y: number; s: number }
  | { k: 'vreturn'; x: number; y: number; t: number; s?: number }
  | { k: 'vscore'; x: number; y: number; t: number; s: number }
  /** 賞金首：撃墜で点が入った（s = 倒した人、p = 入った点、b = 賞金首を倒した） */
  | { k: 'bpt'; s: number; x: number; y: number; p: number; b: boolean }
  /** 賞金首：新しい賞金首が決まった */
  | { k: 'bnew'; s: number }
  /** コイン集め：コインを拾った（v = 枚数）・攻撃を受けてコインを落とした（p = 枚数） */
  | { k: 'coin'; s: number; x: number; y: number; v: number }
  | { k: 'cdrop'; s: number; x: number; y: number; p: number }
  /** サドンデスが始まった */
  | { k: 'sudden' }
  /** エリア・王冠の延長戦が始まった */
  | { k: 'overtime' }
  /** 玉入れ：ボールを拾った・奪った（a = 奪われた人）・奪いに失敗した */
  | { k: 'catch'; x: number; y: number; s: number }
  | { k: 'steal'; x: number; y: number; s: number; a: number }
  | { k: 'whiff'; x: number; y: number; s: number }
  /** 鬼電（メンヘラ）の着信音が鳴った・泣き落とし */
  | { k: 'ring'; x: number; y: number; s: number }
  | { k: 'cry'; x: number; y: number; s: number }
  /** 赤い糸が切れて、ためていたダメージが一気に加わった（p = %） */
  | { k: 'leashDmg'; s: number; x: number; y: number; p: number }
  /** 重い愛のハート（深夜のワンルームのギミック）を拾った */
  | { k: 'heavy'; s: number; x: number; y: number }
  | { k: 'alarm'; s: number; x: number; y: number }
  /** メガホン（アイテム）の衝撃波 */
  | { k: 'shout'; x: number; y: number }
  /** ステージギミックの予告（h = 種類、x/y = 位置、d = 向き） */
  | { k: 'warn'; h: string; x: number; y: number; d: number }
  /** 撃墜が確定するほどの一撃（演出：スロー＆ズーム） */
  | { k: 'finish'; x: number; y: number; s: number }
  /** ギリギリ場外まで届かない一撃（演出：少しスローで寄る）／そのふっとびが終わった（「セーフ」） */
  | { k: 'close'; x: number; y: number; s: number }
  | { k: 'safe'; x: number; y: number; s: number }
  /** 深夜の金庫室：これから飛んでくるレーザーの通り道（i = 何本目か） */
  | { k: 'aim'; x: number; y: number; vx: number; vy: number; i: number }
  /** ガチャ会場：ルーレットが止まった（マスごとに 1 = 当たり、-1 = ハズレ、0 = なし） */
  | { k: 'roulette'; t: number[] };

/** 描画用の選手の状態（ローカル対戦でもオンライン対戦でも同じ形） */
export interface ViewFighter {
  slot: number;
  x: number;
  y: number;
  facing: number;
  state: FighterStateName;
  stateTime: number;
  move: MoveId | null;
  moveFrame: number;
  damage: number;
  stocks: number;
  invuln: boolean;
  shield: number;
  charge: number;
  kos: number;
  falls: number;
  out: boolean;
  /** 毒（マルウェア）でじわじわダメージを受けている */
  poison: boolean;
  /** 状態のビット：1=倍速 2=課金 4=自転車 8=操作反転 16=吸収済み、32〜64=バズり段階（0〜3）、128=ひるまない（プロテイン）、256〜512=3Bの仕事 */
  fx: number;
}

export const FX_SPEED = 1;
export const FX_POWER = 2;
export const FX_BIKE = 4;
export const FX_CONFUSED = 8;
export const FX_CHARGED = 16;
/** プロテイン（トレーナー）でひるまない */
export const FX_ARMOR = 128;
/** 配信スタジオの視聴者リクエストで、でっかい・ちっちゃい */
export const FX_BIG = 1024;
export const FX_SMALL = 2048;
/** ワープホールをくぐったばかりで、しばらくくぐれない */
export const FX_WARPCD = 4096;
/** メンヘラの病みモード */
export const FX_YAMI = 8192;
/** 泣き落とし（メンヘラ）で気まずい（攻撃力ダウン） */
export const FX_AWK = 16384;
/** 重い愛のハートで重い */
export const FX_HEAVY = 32768;
/** 攻撃力アップ・ダウン、スピードアップ・ダウン（どのキャラでも共通の目印：剣・ブーツに↑↓） */
export const FX_ATK_UP = 65536;
export const FX_ATK_DOWN = 131072;
export const FX_SPD_UP = 262144;
export const FX_SPD_DOWN = 524288;
/** 3B の仕事（0〜2）を入れるビットの位置（256〜512） */
export const FX_JOB_SHIFT = 8;
export const fxJob = (fx: number) => (fx >> FX_JOB_SHIFT) & 3;
export const fxBuzz = (fx: number) => (fx >> 5) & 3;

export interface ViewProjectile {
  x: number;
  y: number;
  owner: number;
  kind: string;
}

/** ステージに置かれる物（壁・罠・一時的な足場） */
export interface ViewEntity {
  /** leash = 赤い糸（owner = つないだ人、dir = つながれた人）、call = 鬼電の印（owner = 付けた人、dir = 付けられた人、life = 爆発までの残り） */
  kind: 'wall' | 'trap' | 'popup' | 'food' | 'decoy' | 'drone' | 'item' | 'leash' | 'call' | 'heart';
  x: number;
  y: number;
  owner: number;
  life: number;
  /** 分身の向き */
  dir: number;
}

export interface ViewState {
  frame: number;
  timeLeft: number;
  countdown: number;
  fighters: ViewFighter[];
  projectiles: ViewProjectile[];
  entities: ViewEntity[];
  events: GameEvent[];
  ended: boolean;
  /** 100人組手：倒した敵の数 */
  horde?: number;
  /** エリアバトルの状態 */
  area?: AreaView;
  /** 玉入れの状態 */
  ball?: BallView;
  /** 王冠うばいの状態 */
  crown?: CrownView;
  /** 金庫まもりの状態 */
  vault?: VaultView;
  /** 賞金首の状態 */
  bounty?: BountyView;
  /** コイン集めの状態 */
  coins?: CoinsView;
  /** サドンデス中（1位が同点のときの延長戦） */
  sudden?: boolean;
  /** 延長中（エリア・王冠） */
  overtime?: boolean;
}

/** 王冠うばいの画面用の状態 */
export interface CrownView {
  x: number;
  y: number;
  /** 持っている人の slot（-1 = だれも持っていない） */
  holder: number;
  /** 出ている（撃墜されたあとは、しばらく消えてから中央に出直す） */
  on: boolean;
  /** 持っていた時間（フレーム）。[番号, 値]（番号はチーム戦ならチーム、個人戦なら slot） */
  pts: [number, number][];
  /** 勝ちになる時間（フレーム） */
  goal: number;
  /** 王冠の残りの耐久（%）と最大 */
  armor?: number;
  armorMax?: number;
}

/** 賞金首の画面用の状態 */
export interface BountyView {
  /** 賞金首の slot（-1 = いない） */
  holder: number;
  /** 点：[slot, 点] */
  pts: [number, number][];
}

/** コイン集めの画面用の状態 */
export interface CoinsView {
  /** 落ちているコイン（v = 枚数。1 = ふつう、5 以上 = 大きいコイン） */
  list: { x: number; y: number; v: number }[];
  /** 持っている枚数：[slot, 枚数] */
  held: [number, number][];
}

/** 金塊どろぼうの画面用の状態（0 = 赤チームの金庫、1 = 青チームの金庫） */
export interface VaultView {
  /** 扉の残り（1 = 閉まったまま、0 = 開く） */
  door: [number, number];
  /** 扉が開いている残りフレーム（0 = 閉まっている） */
  open: [number, number];
  /** 運び込んだ金塊の数 */
  score: [number, number];
  /** 先に何本で勝ちか */
  target: number;
  /** 金塊（team = どちらの金庫のものか、holder = 持っている人。-1 = 落ちている） */
  golds: { x: number; y: number; team: number; holder: number }[];
}

/** 玉入れの画面用の状態 */
export interface BallView {
  x: number;
  y: number;
  vx: number;
  /** ボールが出ている（ゴールのあとや場外のあとは、しばらく消える） */
  on: boolean;
  /** チーム（0 = 赤、1 = 青）ごとの点 */
  score: [number, number];
  /** 先に何点で勝ちか */
  target: number;
  /** 持っている人（-1 = だれも持っていない） */
  holder?: number;
  /** 今ボールを取れないチーム（0 = 赤、1 = 青、-1 = なし） */
  lock?: number;
}

/** エリア（床の上の、縦に長い範囲） */
export interface AreaZone {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

/** エリアバトルの画面用の状態 */
export interface AreaView {
  /** 今のエリアと、その状態（-1 = だれもいない、-2 = 取り合い中、それ以外 = いる人のゲージの番号） */
  zones: (AreaZone & { holder: number })[];
  /** 次のエリア（移動する直前の予告）と、移るまでのフレーム数 */
  next: AreaZone[];
  nextIn: number;
  /** ゲージ：[番号, 値] の並び。番号はチーム戦ならチーム、個人戦なら slot。値は 0〜goal */
  gauges: [number, number][];
  goal: number;
  /** ラストスパート中（ゲージが2倍の速さでたまる） */
  rush?: boolean;
}

export interface ResultEntry {
  slot: number;
  rank: number;
  kos: number;
  falls: number;
  score: number;
  /** 与えたダメージ（%） */
  dealt?: number;
  /** エリアバトル：ゲージ（%。チーム戦はチームのゲージ） */
  area?: number;
  /** 玉入れ：自分が入れたゴールの数 */
  goals?: number;
  /** 玉入れ：チームの点 */
  teamGoals?: number;
  /** 王冠うばい：王冠を持っていた秒数（チーム戦はチームの合計） */
  crown?: number;
  /** 金庫まもり（前の版）：相手の金庫に与えたダメージ */
  vaultDmg?: number;
  /** 金庫まもり（前の版）：相手の金庫をどれだけ壊したか（%） */
  vaultBroke?: number;
  /** 金塊どろぼう：自分が運び込んだ金塊の数 */
  gold?: number;
  /** 金塊どろぼう：チームが運び込んだ金塊の数 */
  teamGold?: number;
  /** 投げた回数 */
  throws?: number;
  /** 賞金首：点（自分） */
  bounty?: number;
  /** コイン集め：持っていたコイン（自分） */
  coins?: number;
}
