// 野球の画面：球場・ピッチャー視点とバッター視点・打球を追う視点・スコアボード・操作の案内。
// 計算は shared/baseball.ts。ここは見た目と、操作を計算に渡すだけ。

import * as THREE from 'three';
import { CHARACTERS, getCharacter, TEAM_COLORS } from '../shared/characters';
import { defaultCostume } from '../shared/costumes';
import { Baseball, bbLine, bbMvp, BASES, BAT_SKILLS, BB, FIELD_POS, fieldPos, STADIUM_IDS, bbHand, handText, skillBase, type BBPlay, BBCpu, BB_RESULT_NAMES, bbRep, bbStats, pitchKmh, pitchShift, PITCH_KINDS, PITCH_NAMES, PITCH_SKILLS, type BBPlayer, type BBSetup, type PitchKind } from '../shared/baseball';
import { BTN_A, BTN_B } from '../shared/types';
import type { InputState, ViewFighter } from '../shared/types';
import { FighterModel, batGeometry, batStyle, type BBAnim } from './fighterModel';
import { Stadium, STADIUM_EN, stadiumLighting, type StadiumBoard, type StadiumKind } from './stadium';

/** 大型ビジョンに大きく出す場面 */
type BoardScene = Pick<StadiumBoard, 'big' | 'bigStyle' | 'sub' | 'ribbon' | 'hero' | 'from' | 'to' | 'p'>;

/** 野球のスタジアム（種類はあとで増やす） */
export const STADIUMS: { id: string; name: string; desc: string; thumb: string }[] = [
  { id: 'random', name: 'おまかせ', desc: '毎試合ランダム', thumb: 'conic-gradient(from 30deg, #ff5a5a, #ffd23f, #4fd18b, #4f9dff, #c77dff, #ff5a5a)' },
  { id: 'day', name: 'トバセ・スタジアム', desc: '昼の屋外球場', thumb: 'linear-gradient(#7cc4ff 0 45%, #2f8f3a 45% 75%, #c98a4b 75%)' },
  { id: 'night', name: 'トバセ・スタジアム（ナイター）', desc: '照明が光る夜の球場', thumb: 'radial-gradient(circle at 20% 18%, #fffbe0 0 4%, transparent 5%), radial-gradient(circle at 80% 18%, #fffbe0 0 4%, transparent 5%), linear-gradient(#0a1230 0 45%, #2c8a3c 45% 75%, #b8844f 75%)' },
  { id: 'bay', name: 'トバセ・ハーバースタジアム', desc: '海沿いの少し広い球場', thumb: 'linear-gradient(#7a4c9c 0 30%, #ff9e5e 30% 45%, #2c5f8a 45% 55%, #2c8a3c 55% 80%, #b8844f 80%)' },
  { id: 'wall', name: 'トバセ・クロックタワースタジアム', desc: '外野に高いレンガの壁', thumb: 'linear-gradient(#9fd4ff 0 40%, #a0503c 40% 55%, #2c8a3c 55% 80%, #b8844f 80%)' },
];

export type BBPadState = 'select' | 'aim' | 'bat' | 'wait';

/** 画面に出すときに呼ぶもの（音・終わったとき） */
export interface BBHooks {
  sound: (kind: 'pitch' | 'tick' | 'swing' | 'hit' | 'hitSweet' | 'strike' | 'ball' | 'homer' | 'homerSure' | 'score' | 'cheer' | 'out' | 'end' | 'playball' | 'walkoff' | 'bell' | 'splash') => void;
  onEnd: (g: Baseball, mySlot: number) => void;
  /** ボタンの名前を、投げる・打つに合わせて変える */
  /** 画面のボタンの出し方：select = 球種を選んでいる（A=決定）、aim = 狙って投げる（A=投げる・B=球種）、それ以外はボタンを出さない */
  setPad: (state: BBPadState) => void;
  /** オンライン：操作をサーバーに知らせる（あるときはオンライン。試合はサーバーが進める） */
  send?: (m: { k: 'throw' | 'swing' | 'take' | 'bskill'; x?: number; y?: number; at?: number; kind?: string; skill?: boolean }) => void;
}

/** 打つ側から見た球の、手元でゆっくりにする強さ（0 = 補正なし） */
const BB_VIS_EASE = 0.35;
/**
 * 野球のユニフォーム：キャラの形（帽子・髪型など）はそのままで、服の色をチームの配色にそろえる。
 * Aチーム（赤）＝白地に赤、Bチーム（青）＝グレー地に青。小物と光る演出は外す
 */
const UNIFORMS: { main: number; sub: number; accent: number; pants: number; shoes: number }[] = [
  { main: 0xc8302b, sub: 0xffffff, accent: 0xffffff, pants: 0xf2f2ee, shoes: 0x1e1e24 },
  { main: 0x22418f, sub: 0xffffff, accent: 0xffffff, pants: 0xc9ced8, shoes: 0x1e1e24 },
];
/** 体の服だけユニフォームの色にして作る（帽子・眼鏡など、キャラの小物はいつもの服の色のまま） */
function uniformModel(charId: string, team: number): FighterModel {
  return new FighterModel(getCharacter(charId), defaultCostume(charId), TEAM_COLORS[team % 2], UNIFORMS[team % 2], { num: UNIFORM_NUMS[charId] ?? 99, team: team % 2, thr: bbHand(charId).thr });
}
/** 背番号（キャラごとに固定） */
const UNIFORM_NUMS: Record<string, number> = { guard: 8, hacker: 1, thief: 3, streamer: 11, dopa: 5, gacha: 77, courier: 24, ai: 10, trainer: 55, threeb: 33, menhera: 18 };
/** 投げる球種による手首の向きの違い（見た目だけ。ばれないくらい小さく） */
const PITCH_WRIST: Record<string, number> = { straight: 0, curve: -1, slider: 0.8, shoot: -0.6, fork: 0.3 };
/** ベンチの位置（チームの色 0 = 1塁側、1 = 3塁側）：アウトになった走者が戻る所 */
function dugoutAt(colorTeam: number): [number, number] {
  const side = colorTeam === 0 ? -1 : 1;
  return [side * 21 * 0.7071, 5 * 0.7071];
}

/** 確定演出を出すホームラン：フェンスの上をこの高さ（m）以上で越える当たり */
const BIG_HOMER_H = 11;

export class BaseballScreen {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 700);
  game: Baseball;
  private cpu: BBCpu;
  readonly mySlot: number;
  private hooks: BBHooks;
  private ui: HTMLElement;
  private models = new Map<number, { model: FighterModel; charId: string }>();
  /** 守備（キャッチャー・内野・外野）と走者のキャラ。key = 'f<守備番号>' / 'r<slot>' */
  private extras = new Map<string, { model: FighterModel; charId: string; team: number }>();
  private ball: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private cursorRing: THREE.Mesh;
  private batShape!: THREE.Group;
  private batSweet!: THREE.Mesh;
  /** 変化の道筋（狙いの印から、曲がって来る所まで）の点と、来る所のボール */
  private breakDots: THREE.Mesh[] = [];
  private breakEnd!: THREE.Mesh;
  /** 打つとき：球がホームベースに来る所の予告（来る直前に出る） */
  private arrive!: THREE.Group;
  private arriveBall!: THREE.Mesh;
  /** 球種を選んでいるところ（投げる番の最初と、「球種選択」を押したとき） */
  private selecting = false;
  private lastAimPa = '';
  private prevB = false;
  private prevA = false;
  /** 球種選択を A で閉じたあと、A を離すまで投げない */
  private holdA = false;
  /** スティックで球種を選んだ（スティックを戻すと決定） */
  private stickPicked = false;
  /** ポーズ中は進めない（野球の表示も隠す。戻したら画面のボタンを出し直す） */
  private pausedFlag = false;
  get paused(): boolean {
    return this.pausedFlag;
  }
  set paused(v: boolean) {
    this.pausedFlag = v;
    this.ui.style.visibility = v ? 'hidden' : '';
    if (!v) this.lastKey = '';
  }
  private aimMark: THREE.Group;
  private zoneFrame: THREE.LineSegments;
  private time = 0;
  private acc = 0;
  /** 打球を追うカメラの位置（なめらかに動かす） */
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private msgT = 0;
  private swingT = -1;
  /** キャッチャー：最後の判定・判定からのフレーム・ミットを構えた所 */
  private lastCall = '';
  private callT = -1;
  private catchAim: [number, number] = [0, 0.75];
  private prevPhase = '';
  private introPa = -1;
  /** 試合の始まりの合図の間（はじめの打席の前の、長めの待ち時間） */
  private get opening(): boolean {
    const g = this.game;
    return g.phase === 'ready' && g.timer > BB.readyT && g.inning === 1 && g.half === 0 && g.pa === 0 && g.log.length === 0;
  }
  /** 試合の始まり：球場を空から見せている間の進み具合（0〜1。見せていなければ -1） */
  private get flyU(): number {
    const g = this.game;
    if (!this.opening) return -1;
    const left = g.timer - (BB.readyT + BB.openT - BB.flyT);
    return left > 0 ? 1 - left / BB.flyT : -1;
  }
  /** 空撮を飛ばす（画面のタップ） */
  private skipFly = false;
  private onSkipTap = (): void => {
    if (this.flyU >= 0) this.skipFly = true;
  };
  /** 球場の名前を出したか */
  private titleShown = false;
  private stadiumKind: StadiumKind = 'day';
  /** 試合開始の合図（プレイボール）を出したか */
  private playballShown = false;
  private introT = 0;
  private tmpV = new THREE.Vector3();
  private cursorResets = 0;
  /** 打者の動き：振った・空振り（よろける）・見逃し */
  private batAnim: 'swing' | 'whiff' | 'take' = 'swing';
  private pitchAnimT = -1;
  private pitchWrist = 0;
  /** ピッチャー：構えてからの秒（サインにうなずく）・三振のガッツポーズ */
  private setT = 0;
  private pumpT = -1;
  /** 打ったあと放り投げたバット */
  private tossBat: { g: THREE.Group; v: THREE.Vector3; spin: number; play: number } | null = null;
  /** スライディングの土ぼこりを出したプレー（同じ走者で何度も出さない） */
  private dusted = new Set<string>();
  private disposables: { dispose(): void }[] = [];
  /** 球の通り道の残像 */
  private trail: THREE.Mesh[] = [];
  private trailPos: THREE.Vector3[] = [];
  private ended = false;
  private stadium: Stadium;
  /** 大型ビジョンに「HOME RUN」を出しておく残り時間（秒） */
  /** 大型ビジョンに順に出す場面（sec 秒ずつ）。なくなったら通常の表示 */
  private boardQ: { sec: number; b: BoardScene }[] = [];
  private boardQT = 0;
  /** 大型ビジョンに場面を順に出す（今出ているものは消す） */
  private showBoard(...scenes: { sec: number; b: BoardScene }[]): void {
    this.boardQ = scenes;
    this.boardQT = 0;
  }
  private teamHex(t: number): string {
    return '#' + TEAM_COLORS[this.teamColor(t)].toString(16).padStart(6, '0');
  }
  /** 点が入ったときの、点数が切り替わる場面（to = 入ったあとの点） */
  private scoreScene(team: number, runs: number, sec = 2.4): { sec: number; b: BoardScene } {
    const to: [number, number] = [this.game.score[0], this.game.score[1]];
    const from: [number, number] = [to[0], to[1]];
    from[team] = Math.max(0, from[team] - runs);
    return { sec, b: { bigStyle: 'score', big: 'SCORE', from, to } };
  }

  constructor(setup: BBSetup, mySlot: number, hooks: BBHooks, uiRoot: HTMLElement, stadiumId = 'day') {
    this.game = new Baseball(setup);
    this.cpu = new BBCpu(setup.seed);
    this.mySlot = mySlot;
    this.hooks = hooks;
    // ---- 球場（空・街・芝・内野・フェンス・スタンドと観客・大型ビジョン・照明は stadium.ts）
    const s = this.scene;
    // 空の色・霧・光は球場ごと（ナイターは、空からの光を弱くして、照明塔からの白い光で照らす）
    const kind = ((STADIUM_IDS as readonly string[]).includes(stadiumId) ? stadiumId : 'day') as StadiumKind;
    stadiumLighting(s, kind);
    this.stadiumKind = kind;
    this.stadium = new Stadium(s, (deg) => this.game.fenceAt(deg), BB.foulDeg, kind);
    const add = <T extends THREE.Object3D>(o: T): T => {
      s.add(o);
      if (o instanceof THREE.Mesh) this.disposables.push(o.geometry, o.material as THREE.Material);
      return o;
    };
    // ボール（赤い縫い目つき。回転が見えるように）と影
    const seam = document.createElement('canvas');
    seam.width = 256;
    seam.height = 128;
    const sc = seam.getContext('2d')!;
    sc.fillStyle = '#ffffff';
    sc.fillRect(0, 0, 256, 128);
    sc.strokeStyle = '#d42b2b';
    sc.lineWidth = 9;
    for (const off of [0, 128]) {
      sc.beginPath();
      for (let i = 0; i <= 64; i++) {
        const u = (i / 64) * 128 + off;
        const v = 64 + Math.sin((i / 64) * Math.PI * 2) * 34 * (off ? -1 : 1);
        if (i === 0) sc.moveTo(u, v);
        else sc.lineTo(u, v);
      }
      sc.stroke();
    }
    const seamTex = new THREE.CanvasTexture(seam);
    seamTex.colorSpace = THREE.SRGBColorSpace;
    this.disposables.push(seamTex);
    this.ball = add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), new THREE.MeshBasicMaterial({ map: seamTex })));
    // 球の通り道（うすい残像）：曲がり方が分かるように
    const trailGeo = new THREE.SphereGeometry(0.07, 10, 8);
    this.disposables.push(trailGeo);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 * (1 - i / 14), depthWrite: false });
      this.disposables.push(mat);
      const m = new THREE.Mesh(trailGeo, mat);
      m.visible = false;
      s.add(m);
      this.trail.push(m);
    }
    this.ballShadow = add(new THREE.Mesh(new THREE.CircleGeometry(0.09, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3 })));
    this.ballShadow.rotation.x = -Math.PI / 2;
    // ストライクゾーンの枠
    const z = BB.zone;
    const pts = [
      [-z.x, z.y1], [z.x, z.y1], [z.x, z.y1], [z.x, z.y2], [z.x, z.y2], [-z.x, z.y2], [-z.x, z.y2], [-z.x, z.y1],
      [-z.x / 3, z.y1], [-z.x / 3, z.y2], [z.x / 3, z.y1], [z.x / 3, z.y2],
      [-z.x, z.y1 + (z.y2 - z.y1) / 3], [z.x, z.y1 + (z.y2 - z.y1) / 3], [-z.x, z.y1 + ((z.y2 - z.y1) * 2) / 3], [z.x, z.y1 + ((z.y2 - z.y1) * 2) / 3],
    ];
    const zg = new THREE.BufferGeometry().setFromPoints(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)));
    this.zoneFrame = add(new THREE.LineSegments(zg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthTest: false })));
    this.zoneFrame.renderOrder = 5;
    this.disposables.push(zg, this.zoneFrame.material as THREE.Material);
    // バットのカーソル（バッター）：横長のだ円（当たる範囲）と、まん中の芯の丸
    this.cursorRing = new THREE.Mesh();
    const batGroup = new THREE.Group();
    const batFill = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: 0xa47bff, transparent: true, opacity: 0.45, depthTest: false, side: THREE.DoubleSide }));
    const batEdge = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 48), new THREE.MeshBasicMaterial({ color: 0xd7c4ff, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }));
    const sweet = new THREE.Mesh(new THREE.RingGeometry(0.7, 1, 32), new THREE.MeshBasicMaterial({ color: 0x5dff8a, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide }));
    for (const m of [batFill, batEdge, sweet]) {
      m.renderOrder = 6;
      this.disposables.push(m.geometry, m.material as THREE.Material);
    }
    batGroup.add(batFill, batEdge);
    this.batShape = batGroup;
    this.batSweet = sweet;
    s.add(batGroup, sweet);
    // 狙いの印（ピッチャー）：十字と丸
    this.aimMark = new THREE.Group();
    const aimMat = new THREE.MeshBasicMaterial({ color: 0xff5a5a, depthTest: false, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    this.disposables.push(aimMat);
    const r1 = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.08, 24), aimMat);
    const h = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.015), aimMat);
    const v = new THREE.Mesh(new THREE.PlaneGeometry(0.015, 0.22), aimMat);
    for (const m of [r1, h, v]) {
      m.renderOrder = 6;
      this.aimMark.add(m);
      this.disposables.push(m.geometry);
    }
    s.add(this.aimMark);
    const dotGeo = new THREE.CircleGeometry(0.022, 12);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
    this.disposables.push(dotGeo, dotMat);
    for (let i = 0; i < 9; i++) {
      const d = new THREE.Mesh(dotGeo, dotMat);
      d.renderOrder = 6;
      d.visible = false;
      s.add(d);
      this.breakDots.push(d);
    }
    this.breakEnd = new THREE.Mesh(new THREE.CircleGeometry(0.06, 20), new THREE.MeshBasicMaterial({ map: seamTex, depthTest: false, side: THREE.DoubleSide }));
    this.breakEnd.renderOrder = 7;
    this.disposables.push(this.breakEnd.geometry, this.breakEnd.material as THREE.Material);
    s.add(this.breakEnd);
    this.arrive = new THREE.Group();
    const arMat = new THREE.MeshBasicMaterial({ color: 0xffe14d, depthTest: false, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
    const arRing = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.125, 32), arMat);
    // 丸の中には球の回転を映す（縫い目の向きと回り方で球種を読む）
    const arBall = new THREE.Mesh(new THREE.SphereGeometry(0.085, 18, 12), new THREE.MeshBasicMaterial({ map: seamTex, depthTest: false }));
    this.arriveBall = arBall;
    for (const m of [arRing, arBall]) {
      m.renderOrder = 8;
      this.arrive.add(m);
      this.disposables.push(m.geometry);
    }
    this.disposables.push(arBall.material as THREE.Material);
    this.disposables.push(arMat);
    this.arrive.visible = false;
    s.add(this.arrive);
    // 選手
    for (const p of setup.players) {
      const def = getCharacter(p.charId);
      void def;
      const model = uniformModel(p.charId, (p.color ?? p.team) % 2);
      model.showMarker = false;
      s.add(model.root);
      this.models.set(p.slot, { model, charId: p.charId });
    }
    // ---- 画面の上の表示（スコアボード・カウント・メッセージ・操作の案内）
    this.ui = document.createElement('div');
    this.ui.className = 'bb-ui';
    this.ui.innerHTML = `
      <div class="bb-board"><div class="bb-inn"></div><div class="bb-teams"></div></div>
      <div class="bb-count"><div class="bb-bso"></div><div class="bb-bases"><i class="b2"></i><i class="b3"></i><i class="b1"></i><i class="hm"></i><b class="rd"></b><b class="rd"></b><b class="rd"></b><b class="rd"></b></div></div>
      <div class="bb-matchup"></div>
      <div class="bb-speed"></div>
      <div class="bb-pick"><div class="bb-pick-ball"></div>${PITCH_KINDS.map((k) => `<i class="bb-ray" data-ray="${k}"></i><button type="button" data-pk="${k}"><b>${PITCH_NAMES[k]}</b><small></small></button>`).join('')}<button type="button" class="bb-pick-skill"><b></b><small></small></button></div>
      <div class="bb-pname"></div>
      <button type="button" class="bb-pskill"></button>
      <div class="bb-drag"></div>
      <button type="button" class="bb-bskill"></button>
      <div class="bb-rep"></div>
      <div class="bb-runlabel"></div>
      <div class="bb-auto"></div>
      <div class="bb-timing"></div>
      <div class="bb-flash"></div>
      <div class="bb-title"></div>
      <div class="bb-msg"></div>
      <div class="bb-intro"></div>
      <div class="bb-cutin"><i class="bar top"></i><i class="bar bot"></i><div class="face"></div><div class="glow"></div><div class="txt"><span class="lab"></span><b class="nm"></b><span class="ds"></span></div><div class="who"></div></div>
      <div class="bb-help"></div>`;
    uiRoot.appendChild(this.ui);
    window.addEventListener('pointerdown', this.onSkipTap);
    // 球種のボタン（投げる番のときだけ出す）
    this.ui.querySelectorAll<HTMLButtonElement>('[data-pk]').forEach((b) =>
      b.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.game.choosePitch(this.mySlot, b.dataset.pk as PitchKind);
        this.selecting = false;
        this.updateUi(true);
      }),
    );
    // 固有技のボタン（ピッチャー：次の球を固有球にする／バッター：この球で使う）
    // 球種選択の中の固有球（選ぶとほかの球種は外れる）
    this.ui.querySelector('.bb-pick-skill')!.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!this.game.choiceSkill) this.game.toggleSkill(this.mySlot);
      if (this.game.choiceSkill) this.selecting = false;
      this.updateUi(true);
    });
    this.ui.querySelector('.bb-pskill')!.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.game.toggleSkill(this.mySlot);
      this.updateUi(true);
    });
    this.ui.querySelector('.bb-bskill')!.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      // オンラインはサーバーに知らせる（使ったことは、サーバーから届く状態で分かる）
      if (this.hooks.send) {
        if (this.game.canBatSkill(this.mySlot)) this.hooks.send({ k: 'bskill' });
        return;
      }
      this.game.useBatSkill(this.mySlot);
      for (const e of this.game.events) if (e.k === 'skill') this.onEvent(e);
      this.game.events = [];
      this.updateUi(true);
    });
    // 打つ：画面を指でなぞるとバットが同じだけ動き、指を離すと振る
    const drag = this.ui.querySelector<HTMLElement>('.bb-drag')!;
    let pid = -1;
    let sx = 0;
    let sy = 0;
    let cx0 = 0;
    let cy0 = 0;
    drag.addEventListener('pointerdown', (ev) => {
      if (pid >= 0) return;
      pid = ev.pointerId;
      drag.setPointerCapture(ev.pointerId);
      sx = ev.clientX;
      sy = ev.clientY;
      cx0 = this.game.cursor.x;
      cy0 = this.game.cursor.y;
      ev.preventDefault();
    });
    let seen = this.cursorResets;
    drag.addEventListener('pointermove', (ev) => {
      if (ev.pointerId !== pid) return;
      // 次の球でバットがまん中に戻ったら、指を置いたままでもそこから動かす
      if (seen !== this.cursorResets) {
        seen = this.cursorResets;
        sx = ev.clientX;
        sy = ev.clientY;
        cx0 = this.game.cursor.x;
        cy0 = this.game.cursor.y;
      }
      const k = this.worldPerPx();
      // バッター視点では、画面の右が x のマイナス側
      this.game.setCursor(this.mySlot, cx0 - (ev.clientX - sx) * k, cy0 - (ev.clientY - sy) * k);
    });
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      pid = -1;
      this.swing();
    };
    drag.addEventListener('pointerup', up);
    drag.addEventListener('pointercancel', (ev) => {
      if (ev.pointerId === pid) pid = -1;
    });
    this.updateUi(true);
  }

  /** 打つ視点で、ホームベースの所の1ピクセルが何メートルか（指で動かした分だけバットが動くように） */
  private worldPerPx(): number {
    const d = Math.abs(this.camera.position.z);
    const h = 2 * d * Math.tan(((this.camera.fov / 2) * Math.PI) / 180);
    return h / Math.max(1, this.ui.clientHeight || window.innerHeight);
  }

  private player(slot: number): BBPlayer | undefined {
    return this.game.setup.players.find((p) => p.slot === slot);
  }

  /** 自分の役（打つ・投げる・見ている） */
  get role(): 'bat' | 'pitch' | 'none' {
    const g = this.game;
    if (g.finished) return 'none';
    if (g.batter.slot === this.mySlot) return 'bat';
    if (g.pitcher.slot === this.mySlot) return 'pitch';
    return 'none';
  }

  /** スティックの向き（右が +、上が +）にいちばん近い持ち球（球種選択の並びと同じ向き） */
  private stickPitch(dx: number, dy: number): PitchKind | null {
    const dirs: Record<PitchKind, [number, number]> = { straight: [0, 1], slider: [-1, 0], curve: [-0.815, -0.58], fork: [0, -1], shoot: [1, 0] };
    // 左投げは左右が逆の並び
    if (bbHand(this.game.pitcher.charId).thr === 'L') dx = -dx;
    let best: PitchKind | null = null;
    let bd = -2;
    for (const k of bbRep(this.game.pitcher.charId).pitches) {
      const d = dirs[k][0] * dx + dirs[k][1] * dy;
      if (d > bd) {
        bd = d;
        best = k;
      }
    }
    return best;
  }

  /** 自分のチーム（試合に出ていない＝観戦なら -1） */
  get myTeam(): number {
    const me = this.game.setup.players.find((p) => p.slot === this.mySlot);
    return me ? me.team % 2 : -1;
  }
  /** 打席もマウンドも自分ではないとき、打つ側から見るか（自分のチームが攻撃中・観戦） */
  get watchBat(): boolean {
    return this.role === 'none' && (this.myTeam < 0 || this.game.half === this.myTeam);
  }

  /** 振る（オンラインは端末で振った時を記録してサーバーに知らせる） */
  private swing(): void {
    const g = this.game;
    if (!this.hooks.send) {
      g.requestSwing(this.mySlot);
      return;
    }
    const at = g.localSwing(this.mySlot);
    if (at < 0) return;
    this.hooks.send({ k: 'swing', at, x: g.cursor.x, y: g.cursor.y });
    this.onEvent({ k: 'swing' });
  }

  /** オンライン：サーバーから届いた状態（届いた順に、次のフレームで使う） */
  private snaps: { s: Record<string, unknown>; ev: unknown[] }[] = [];
  pushSnap(s: Record<string, unknown>, ev: unknown[]): void {
    this.snaps.push({ s, ev });
  }
  private sentThrow = -1;
  private sentTake = -1;
  private prevBatA = false;

  /** 自分の操作を、球種選択（スティック・A・B）を済ませた形にする */
  private myInput(my: InputState): InputState {
    const g = this.game;
    // バッター視点（ホーム側から外野を見る）では、画面の右が x のマイナス側なので、左右を逆にする
    let mine = this.role === 'bat' ? { ...my, mx: -my.mx } : my;
    if (this.role !== 'pitch') return mine;
    // B は「球種選択」を開く。選んでいる間は投げない・狙いも動かない
    const b = (my.buttons & BTN_B) !== 0;
    const a = (my.buttons & BTN_A) !== 0;
    const before = g.phase === 'ready' || g.phase === 'aim';
    if (b && !this.prevB && before) this.selecting = !this.selecting;
    if (this.selecting && before) {
      // スティックを倒した向きの球種を選ぶ（球種は曲がる向きに並んでいる）。スティックを戻すか A で決定
      const mag = Math.hypot(my.mx, my.my);
      if (mag > 0.55) {
        const k = this.stickPitch(my.mx / mag, my.my / mag);
        if (k) {
          if (k !== g.choice) this.hooks.sound('tick');
          g.choosePitch(this.mySlot, k);
          this.stickPicked = true;
        }
      } else if (mag < 0.25 && this.stickPicked) {
        this.stickPicked = false;
        this.selecting = false;
        this.holdA = a;
      }
      if (a && !this.prevA) {
        this.selecting = false;
        this.stickPicked = false;
        this.holdA = true;
      }
    }
    if (!a) this.holdA = false;
    this.prevB = b;
    this.prevA = a;
    mine = this.selecting ? { mx: 0, my: 0, buttons: 0 } : { ...mine, buttons: mine.buttons & ~BTN_B & (this.holdA ? ~BTN_A : ~0) };
    return mine;
  }

  /** 1コマ進めて描く準備をする。my = 自分の操作 */
  frame(dt: number, my: InputState): void {
    this.time += dt;
    this.acc += dt;
    let steps = 0;
    const online = !!this.hooks.send;
    if (this.paused && !online) this.acc = 0;
    // オンライン：届いた状態を表示用コピーに重ね、出来事を出す（自分の振りは、もう出しているので出さない）
    if (online) {
      for (const sn of this.snaps) {
        const wasBatter = this.game.batter.slot === this.mySlot;
        this.game.applySnap(sn.s, this.mySlot);
        for (const e of sn.ev as Baseball['events']) if (!(e.k === 'swing' && wasBatter)) this.onEvent(e);
      }
      this.snaps = [];
    }
    while (this.acc >= 1 / 60 && steps < 4) {
      this.acc -= 1 / 60;
      steps++;
      const g = this.game;
      const mine = this.myInput(my);
      // CPU戦：空から見せている間は、Aかタップで飛ばせる（オンラインはみんなそろって進むので飛ばさない）
      if (!online && (this.skipFly || (my.buttons & BTN_A) !== 0) && this.flyU > 0.15) g.timer = BB.readyT + BB.openT - BB.flyT;
      this.skipFly = false;
      if (online) {
        g.stepMirror(this.mySlot, mine);
        const send = this.hooks.send!;
        // ピッチャー：A で投げる（狙い・球種・固有球をいっしょに送る）
        const a = (mine.buttons & BTN_A) !== 0;
        if (this.role === 'pitch' && g.phase === 'aim' && a && !this.prevBatA && this.sentThrow !== g.pitchNo) {
          this.sentThrow = g.pitchNo;
          send({ k: 'throw', x: g.aim.x, y: g.aim.y, kind: g.choice, skill: g.choiceSkill });
        }
        // バッター：A（キーボード・コントローラー）で振る。振らずに球が過ぎたら「見送った」と知らせる
        if (this.role === 'bat' && a && !this.prevBatA) this.swing();
        if (this.role === 'bat' && g.phase === 'pitch' && g.windup <= 0 && g.swingAt < 0 && g.pitchT >= g.pitchF + BB.timingWin - BB.swingDelay && this.sentTake !== g.pitchNo) {
          this.sentTake = g.pitchNo;
          send({ k: 'take' });
        }
        this.prevBatA = a;
        continue;
      }
      const inputs = new Map<number, InputState>();
      for (const p of g.setup.players) {
        if (p.slot === this.mySlot) inputs.set(p.slot, mine);
        else if (p.cpu) inputs.set(p.slot, this.cpu.think(g, p.slot));
      }
      g.step(inputs);
      for (const e of g.events) this.onEvent(e);
    }
    if (this.acc > 0.2) this.acc = 0;
    // 次の球になったら、バットのカーソルをまん中に戻す（オンラインでは端末のカーソルを使うので、ここでも戻す）
    const g0 = this.game;
    if (g0.phase === 'ready' && this.prevPhase !== 'ready') {
      if (g0.batter.slot === this.mySlot) g0.resetCursor();
      this.cursorResets++;
    }
    this.prevPhase = g0.phase;
    // 試合の始まり：プレイボールの合図（大きな文字・サイレン・歓声・大型ビジョン）
    // 試合の始まり：まず空から球場を見せて、球場の名前を出す（その間は上の表示などを隠す。CPU戦はAかタップで飛ばせる）
    const fu = this.flyU;
    this.ui.classList.toggle('flying', fu >= 0);
    document.body.classList.toggle('bb-flying', fu >= 0);
    const title = this.ui.querySelector<HTMLElement>('.bb-title')!;
    if (fu >= 0.12 && !this.titleShown) {
      this.titleShown = true;
      const st = STADIUMS.find((x) => x.id === this.stadiumKind) ?? STADIUMS[1];
      title.innerHTML = `<small>${esc(STADIUM_EN[this.stadiumKind])}</small><b>${esc(st.name)}</b><span>${esc(st.desc)}</span>${online ? '' : '<em>タップでとばす</em>'}`;
      title.classList.add('show');
      this.stadium.cheer(0.4);
      this.hooks.sound('cheer');
    }
    if (title.classList.contains('show') && (fu < 0 || fu > 0.94)) title.classList.remove('show');
    if (!this.playballShown && g0.phase === 'ready' && g0.inning === 1 && g0.half === 0 && g0.pa === 0 && g0.balls + g0.strikes === 0 && g0.log.length === 0 && g0.timer <= BB.readyT + BB.openT - BB.flyT) {
      this.playballShown = true;
      this.message('プレイボール！<small>PLAY BALL</small>', 'playball', 2);
      this.hooks.sound('playball');
      // クロックタワー：試合開始の鐘とハト
      if (this.stadiumKind === 'wall') {
        this.stadium.bell();
        window.setTimeout(() => this.hooks.sound('bell'), 900);
      }
      this.stadium.cheer(0.6);
      this.showBoard({ sec: 2.4, b: { big: 'PLAY BALL!', bigStyle: 'burst', sub: STADIUM_EN[this.stadiumKind], ribbon: '#1b8a4a' } });
    }
    // 打席に入るとき：打者と投手の、この試合の成績を出す（2.8秒）
    if (g0.phase === 'ready' && !g0.finished && g0.pa !== this.introPa && !this.opening) {
      this.introPa = g0.pa;
      this.showIntro();
    }
    if (this.introT > 0) {
      this.introT -= dt;
      if (this.introT <= 0) this.ui.querySelector('.bb-intro')!.classList.remove('show');
    }
    this.updateScene(dt);
    this.updateUi(false);
    this.stadium.update(dt, this.time);
    if (this.boardQ.length > 0) {
      this.boardQT += dt;
      if (this.boardQT >= this.boardQ[0].sec) {
        this.boardQ.shift();
        this.boardQT = 0;
      }
    }
    this.updateBoard();
    if (this.game.finished && !this.ended) {
      this.ended = true;
      window.setTimeout(() => this.hooks.onEnd(this.game, this.mySlot), 3200);
    }
  }

  private onEvent(e: Baseball['events'][number]): void {
    const say = (text: string, cls = '') => this.message(text, cls);
    switch (e.k) {
      case 'pitch':
        this.pitchAnimT = 0;
        this.pitchWrist = PITCH_WRIST[e.type] ?? 0;
        this.hooks.sound('pitch');
        break;
      case 'swing':
        this.swingT = 0;
        this.batAnim = 'swing';
        this.hooks.sound('swing');
        break;
      case 'contact': {
        this.hooks.sound(e.sweet ? 'hitSweet' : 'hit');
        // バット：芯なら光る、芯を外したら震える
        const bm = this.models.get(this.game.batter.slot)?.model;
        if (bm) {
          if (e.sweet) bm.batFlash = 1;
          else bm.batShake = 1;
        }
        this.showSpeed();
        this.showTiming();
        // ホームラン確定の演出：打った瞬間に分かる（金色の光・文字・軌跡）
        // 確定演出は、明らかに大きなホームラン（フェンスの上を高く越える）のときだけ。ぎりぎりのホームランはふつうどおり
        const pl0 = this.game.play;
        if (pl0?.kind === 'homer' && this.game.playBall(pl0.end).y >= BIG_HOMER_H) {
          this.homerFx = pl0.id;
          this.hooks.sound('homerSure');
          const fl = this.ui.querySelector<HTMLElement>('.bb-flash')!;
          fl.classList.remove('show');
          void fl.offsetWidth;
          fl.classList.add('show');
        }
        break;
      }
      case 'call':
        this.lastCall = e.c;
        this.callT = 0;
        // 空振りはよろける。振らなかったら見逃しの動き
        if (e.c === 'whiff') this.batAnim = 'whiff';
        else if ((e.c === 'strike' || e.c === 'ball') && this.swingT < 0) {
          this.batAnim = 'take';
          this.swingT = 0;
        }
        if (e.c === 'whiff' || e.c === 'foul') this.showTiming();
        if (e.c !== 'foul') this.showSpeed();
        if (e.c === 'strike') say('ストライク！', 'strike');
        else if (e.c === 'ball') say('ボール', 'ball');
        else if (e.c === 'foul') say('ファウル', 'ball');
        else say('空振り！', 'strike');
        this.hooks.sound(e.c === 'ball' || e.c === 'foul' ? 'ball' : 'strike');
        break;
      case 'result': {
        const name = BB_RESULT_NAMES[e.r];
        const hit = e.r === 'single' || e.r === 'double' || e.r === 'triple' || e.r === 'homer' || e.r === 'walk' || e.r === 'hbp';
        const note = e.note ? `<small>${e.note}！</small>` : '';
        if (e.walkoff) {
          // サヨナラ：金色の大きな文字・長いファンファーレ・花火・観客総立ち・大型ビジョン
          const wname = e.r === 'homer' ? 'ホームラン' : e.r === 'walk' ? '押し出し' : e.r === 'hbp' ? '押し出し死球' : hit ? 'ヒット' : '';
          this.message(`サヨナラ${wname ? `<br>${wname}` : ''}！！${e.runs > 0 ? `<small>${e.runs}点！</small>` : ''}`, 'walkoff', 3.2);
          this.hooks.sound('walkoff');
          this.fireworks();
          window.setTimeout(() => this.fireworks(), 700);
          window.setTimeout(() => this.fireworks(), 1400);
          this.stadium.cheer(1);
          // 大型ビジョン：金の放射の「サヨナラ」のあと、決めた人の紹介（喜んだ顔・決まり方・名前）
          // （間に点数が切り替わる場面）
          const bt = this.game.batter;
          const bc = this.teamColor(bt.team % 2);
          const tc = this.teamHex(bt.team % 2);
          this.showBoard(
            { sec: 2.2, b: { big: 'サヨナラ', bigStyle: 'burst', sub: 'WALK-OFF WIN!', ribbon: tc } },
            this.scoreScene(this.game.half, e.runs, 1.9),
            { sec: 4, b: { bigStyle: 'hero', hero: { face: this.facePortrait(bt.charId, bc, 'win'), label: `サヨナラ${wname || '勝ち'}`, name: bt.name, char: getCharacter(bt.charId).name, color: tc } } },
          );
          const fl = this.ui.querySelector<HTMLElement>('.bb-flash')!;
          fl.classList.remove('show');
          void fl.offsetWidth;
          fl.classList.add('show');
          break;
        }
        say(`${name}${e.r === 'homer' ? '！！' : hit ? '！' : ''}${note}${e.runs > 0 ? `<small>${e.runs}点！</small>` : ''}`, e.r === 'homer' ? 'homer' : hit ? 'hit' : 'out');
        // ホームランは大きなファンファーレと花火、点が入ったら明るいファンファーレ
        this.hooks.sound(e.r === 'homer' ? 'homer' : e.runs > 0 ? 'score' : hit ? 'cheer' : 'out');
        if (e.r === 'homer') this.fireworks();
        // 三振を取ったらピッチャーがガッツポーズ
        if (e.r === 'strikeout') this.pumpT = 0;
        // 観客が立ち上がって跳ねる・大型ビジョンに大きく出す
        if (e.r === 'homer' || e.runs > 0) {
          this.stadium.cheer(e.r === 'homer' ? 1 : 0.7);
          // 点が入ったら観客のウェーブ。クロックタワーはホームランで鐘とハト
          this.stadium.wave();
          if (e.r === 'homer' && this.stadiumKind === 'wall') {
            this.stadium.bell();
            this.hooks.sound('bell');
          }
          // 金の放射（下の帯に打った人と結果。帯はチームの色）のあと、点数が切り替わる場面
          const bt = this.game.batter;
          const tc = this.teamHex(bt.team % 2);
          if (e.r === 'homer') {
            const kind = e.runs >= 4 ? '満塁ホームラン' : e.runs >= 2 ? `${e.runs}ランホームラン` : 'ソロホームラン';
            this.showBoard({ sec: 3.2, b: { big: 'ホームラン', bigStyle: 'burst', sub: `${bt.name}　${kind}`, ribbon: tc } }, this.scoreScene(this.game.half, e.runs));
          } else if (e.runs > 0) {
            this.showBoard({ sec: 2.2, b: { big: `${e.runs}点！`, bigStyle: 'burst', sub: `${bt.name}　${name}`, ribbon: tc } }, this.scoreScene(this.game.half, e.runs));
          }
        } else if (hit) this.stadium.cheer(0.35);
        break;
      }
      case 'skill': {
        // 固有技のカットイン（映画のような上下の帯・キャラの顔・技の名前）
        this.showCutin(e.slot, e.bat, e.name, e.desc);
        this.hooks.sound('cheer');
        break;
      }
      case 'change': {
        const g = this.game;
        if (g.extraInning) {
          // 延長戦：はじめの表は大きく知らせる
          this.message(`延長${g.inning}回${g.half === 0 ? '表' : '裏'}<small>${g.half === 0 && g.inning === g.setup.innings + 1 ? '同点のため延長戦！' : 'EXTRA INNING'}</small>`, 'change extra', 2);
          if (g.half === 0) {
            this.stadium.cheer(0.6);
            this.showBoard({ sec: 2.6, b: { big: '延長戦', bigStyle: 'burst', sub: `延長${g.inning}回　EXTRA INNING`, ribbon: '#d9661a' } });
          }
        } else say(`${g.inning}回${g.half === 0 ? '表' : '裏'}`, 'change');
        // 最終回は観客がウェーブで盛り上げる
        if (g.inning >= g.setup.innings) this.stadium.wave();
        break;
      }
      case 'end': {
        const w = this.game.winner;
        if (this.game.walkoff) this.message('サヨナラ勝ち！', 'walkoff', 3);
        else say(w < 0 ? '引き分け' : 'ゲームセット', 'change');
        this.hooks.sound('end');
        break;
      }
    }
  }

  /** ホームラン確定の演出中のプレー（金色の軌跡） */
  private homerFx = -1;
  /** 花火の粒 */
  private sparks: { m: THREE.Mesh; v: THREE.Vector3; life: number }[] = [];
  private sparkGeo: THREE.SphereGeometry | null = null;
  /** ホームラン：球がスタンドに入った所で花火 */
  private fireworks(): void {
    if (!this.sparkGeo) {
      this.sparkGeo = new THREE.SphereGeometry(0.35, 6, 4);
      this.disposables.push(this.sparkGeo);
    }
    const cols = [0xffd23f, 0xff5a8a, 0x5ad8ff, 0x8aff5a, 0xffffff];
    const b = this.game.hitBall;
    for (let k = 0; k < 3; k++) {
      const c = new THREE.Vector3(b.x + (k - 1) * 8, 18 + k * 4, b.z + 6);
      for (let i = 0; i < 26; i++) {
        const mat = new THREE.MeshBasicMaterial({ color: cols[(i + k) % cols.length], transparent: true });
        const m = new THREE.Mesh(this.sparkGeo, mat);
        m.position.copy(c);
        const a = (i / 26) * Math.PI * 2;
        const e = (Math.random() - 0.5) * 1.6;
        const v = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).multiplyScalar(9 + Math.random() * 4);
        this.scene.add(m);
        this.sparks.push({ m, v, life: 1.6 + k * 0.25 });
      }
    }
  }
  /** 打った人が走り出すときにバットを放る（転がって止まる。次の打席で消える） */
  private updateTossBat(pl: BBPlay | null, dt: number): void {
    const g = this.game;
    if (!pl || pl.kind === 'foul') {
      if (this.tossBat) {
        this.scene.remove(this.tossBat.g);
        this.tossBat.g.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.geometry.dispose();
            (m.material as THREE.Material).dispose();
          }
        });
        this.tossBat = null;
      }
      return;
    }
    if (g.playT > BB.runStart && (!this.tossBat || this.tossBat.play !== pl.id)) {
      if (this.tossBat) this.updateTossBat(null, 0);
      const bs = bbHand(g.batter.charId).bat === 'L' ? -1 : 1;
      const st = batStyle(g.batter.charId);
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(batGeometry(), new THREE.MeshLambertMaterial({ color: st.wood })));
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0462, 0.0478, 0.045, 14, 1, true), new THREE.MeshLambertMaterial({ color: st.mark }));
      band.position.y = 0.62;
      grp.add(band);
      grp.scale.setScalar(getCharacter(g.batter.charId).scale);
      grp.position.set(0.95 * bs - bs * 0.3, 1.0, 0.4);
      grp.rotation.set(0, 0, bs * 1.2);
      this.scene.add(grp);
      this.tossBat = { g: grp, v: new THREE.Vector3(bs * 1.6, 2.6, -1.2), spin: 13 * bs, play: pl.id };
    }
    const tb = this.tossBat;
    if (!tb) return;
    if (tb.g.position.y > 0.05 || tb.v.y > 0) {
      tb.v.y -= 9.8 * dt;
      tb.g.position.addScaledVector(tb.v, dt);
      tb.g.rotation.z += tb.spin * dt;
      tb.g.rotation.x += tb.spin * 0.3 * dt;
      if (tb.g.position.y <= 0.05) {
        // 地面で止まる（横に寝かせる）
        tb.g.position.y = 0.05;
        tb.v.set(0, 0, 0);
        tb.g.rotation.set(Math.PI / 2, tb.g.rotation.z, 0.3);
      }
    }
  }

  /** 固有技のカットイン（約1.1秒。そのあいだ試合は待つ） */
  private cutinTimer = 0;
  private cutinQueue: [number, boolean, string, string][] = [];
  private cutinBusy = false;
  private showCutin(slot: number, bat: boolean, name: string, desc: string): void {
    // 投手と打者の固有技が同時のときは、順番に見せる（試合もそのぶん待つ）
    if (this.cutinBusy) {
      this.cutinQueue.push([slot, bat, name, desc]);
      return;
    }
    this.cutinBusy = true;
    const g = this.game;
    const p = g.setup.players.find((x) => x.slot === slot);
    if (!p) return;
    const team = this.teamColor(p.team % 2);
    const el = this.ui.querySelector<HTMLElement>('.bb-cutin')!;
    el.style.setProperty('--tc', '#' + TEAM_COLORS[team].toString(16).padStart(6, '0'));
    el.querySelector<HTMLElement>('.face')!.style.backgroundImage = `url(${this.portrait(p.charId, team, false, undefined, bat ? 'bat' : undefined)})`;
    el.querySelector('.lab')!.textContent = bat ? '固有技' : '固有球';
    el.querySelector('.nm')!.textContent = name;
    el.querySelector('.ds')!.textContent = desc;
    el.querySelector('.who')!.textContent = `${bat ? '打者' : '投手'} ${p.name}（${getCharacter(p.charId).name}）`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    window.clearTimeout(this.cutinTimer);
    this.cutinTimer = window.setTimeout(() => {
      el.classList.remove('show');
      this.cutinBusy = false;
      const next = this.cutinQueue.shift();
      if (next) this.showCutin(...next);
    }, (BB.cutinT / 60) * 1000);
  }
  /** カットイン用の顔の絵（キャラとチームごとに1回だけ作る。小さな別の描画で作って、画像にしておく） */
  private portraits = new Map<string, string>();
  private portraitR: THREE.WebGLRenderer | null = null;
  /** 戦績のカード用の、顔が真ん中に来る正方形の絵 */
  /** mood：win = 勝って喜ぶ顔、lose = 負けて悔しい顔（なし = ふつうの顔） */
  /** role：bat = 打者の姿（3B はバンドマン）、なし = 投手・守備の姿（3B は美容師） */
  facePortrait(charId: string, team: number, mood?: 'win' | 'lose', role?: 'bat'): string {
    return this.portrait(charId, team, true, mood, role);
  }
  private portrait(charId: string, team: number, face = false, mood?: 'win' | 'lose', role?: 'bat'): string {
    const key = `${charId}:${team}:${face ? 'f' : 'c'}:${mood ?? ''}:${role ?? ''}`;
    const hit = this.portraits.get(key);
    if (hit) return hit;
    let url = '';
    try {
      if (!this.portraitR) {
        this.portraitR = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
        this.portraitR.setPixelRatio(1);
        this.portraitR.outputColorSpace = THREE.SRGBColorSpace;
      }
      const W = face ? 256 : 360;
      const H = face ? 256 : 300;
      this.portraitR.setSize(W, H, false);
      const sc = new THREE.Scene();
      sc.add(new THREE.HemisphereLight(0xffffff, 0x556070, 1.7));
      const l = new THREE.DirectionalLight(0xffffff, 1.6);
      l.position.set(2, 4, 5);
      sc.add(l);
      const m = uniformModel(charId, team);
      m.showMarker = false;
      m.previewTurn = face ? 0 : 0.3;
      if (mood) m.forceFace = mood === 'win' ? ['happy', 'smile'] : ['hurt', 'line'];
      // 3B は役目の姿で（打者はバンドマン、投手は美容師）。ヘルメットはかぶせない
      m.bb = { kind: 'stand', t: 0, lefty: false, gear: 'field', job: role === 'bat' ? 1 : 0 };
      const v: ViewFighter = {
        slot: 0, x: 0, y: 0, facing: 1, state: 'idle', stateTime: 0, move: null, moveFrame: 0,
        damage: 0, stocks: 1, invuln: false, shield: 1, charge: 0, kos: 0, falls: 0, out: false, poison: false, fx: 0,
      };
      for (let i = 0; i < 40; i++) m.update(v, getCharacter(charId), i / 60, 1 / 60);
      m.root.position.set(0, 0, 0);
      sc.add(m.root);
      const s = getCharacter(charId).scale;
      const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 50);
      if (face) {
        // 顔（頭の中心）を真ん中に、正面から
        const hc = new THREE.Vector3();
        m.head.updateWorldMatrix(true, false);
        m.head.localToWorld(hc.set(0, 0.3, 0));
        cam.position.set(hc.x, hc.y + 0.02 * s, hc.z + 1.7 * s);
        cam.lookAt(hc.x, hc.y + 0.02 * s, hc.z);
      } else {
        cam.position.set(0.25 * s, 1.55 * s, 2.6 * s);
        cam.lookAt(0, 1.4 * s, 0);
      }
      this.portraitR.render(sc, cam);
      url = this.portraitR.domElement.toDataURL('image/png');
      sc.remove(m.root);
      m.dispose();
    } catch {
      url = '';
    }
    this.portraits.set(key, url);
    return url;
  }

  /** 試合終了のときの MVP（大型ビジョンに出す） */
  /** 今、大型ビジョンに大きく出す場面（なければ通常の表示）。試合が終わったら「GAME SET」と MVP の紹介を交互に */
  private boardNow(): BoardScene {
    const cur = this.boardQ[0];
    if (cur) return cur.b.bigStyle === 'score' ? { ...cur.b, p: Math.min(1, Math.round((this.boardQT / 0.6) * 15) / 15) } : cur.b;
    const g = this.game;
    if (!g.finished) return {};
    const w = g.winner;
    const slot = bbMvp(g);
    const mvp = g.setup.players.find((x) => x.slot === slot);
    if (mvp && this.time % 6 >= 3) {
      const c = this.teamColor(mvp.team % 2);
      return { bigStyle: 'hero', hero: { face: this.facePortrait(mvp.charId, c, 'win'), label: 'MVP', name: mvp.name, char: getCharacter(mvp.charId).name, color: this.teamHex(mvp.team % 2) } };
    }
    const names = [0, 1].map((t) => {
      const ps = g.teamPlayers(t);
      return ps.length <= 1 ? (ps[0]?.name ?? '') : `${t === 0 ? '先攻' : '後攻'}チーム`;
    });
    return { big: 'GAME SET', bigStyle: 'burst', sub: w < 0 ? '引き分け' : `${names[w]}の${g.walkoff ? 'サヨナラ' : ''}勝ち`, ribbon: w < 0 ? '#59627a' : this.teamHex(w) };
  }

  /** 打席の登場：打者・投手の名前とキャラ、この試合の成績（チーム戦でも1人ずつ） */
  private showIntro(): void {
    const g = this.game;
    const col = (t: number) => '#' + TEAM_COLORS[this.teamColor(t)].toString(16).padStart(6, '0');
    const bat = g.batter;
    const pit = g.pitcher;
    const b = bbLine(g.log, bat.slot);
    const p = bbLine(g.log, pit.slot);
    const chips = (list: string[]) => list.map((t) => `<span>${t}</span>`).join('');
    const batChips = b.ab + b.bb === 0 ? ['この試合はじめての打席'] : [`${b.ab}打数${b.h}安打`, ...(b.hr ? [`本塁打${b.hr}`] : []), ...(b.bb ? [`四死球${b.bb}`] : [])];
    const pitChips = p.bf === 0 ? ['この試合はじめての登板'] : [`打者${p.bf}`, `奪三振${p.k}`, `被安打${p.ha}`];
    const card = (pl: typeof bat, lab: string, list: string[]) => {
      const t = this.teamColor(pl.team % 2);
      return `<div class="card" style="--tc:${col(pl.team % 2)}"><div class="face" style="background-image:url(${this.facePortrait(pl.charId, t, undefined, lab === '打者' ? 'bat' : undefined)})"></div><div class="info"><span class="lab">${lab}</span><b>${esc(pl.name)}</b><div class="chips">${chips(list)}</div></div></div>`;
    };
    const el = this.ui.querySelector<HTMLElement>('.bb-intro')!;
    el.innerHTML = card(bat, '打者', batChips) + card(pit, '投手', pitChips);
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    this.introT = 2.8;
  }

  /** スライディングの土ぼこり */
  private dust(x: number, z: number): void {
    if (!this.sparkGeo) {
      this.sparkGeo = new THREE.SphereGeometry(0.35, 6, 4);
      this.disposables.push(this.sparkGeo);
    }
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: i % 2 ? 0xd9b07a : 0xc6925c, transparent: true, opacity: 0.8, depthWrite: false });
      const m = new THREE.Mesh(this.sparkGeo, mat);
      m.scale.setScalar(0.5 + (i % 3) * 0.2);
      m.position.set(x, 0.3, z);
      this.scene.add(m);
      const a = (i / 12) * Math.PI * 2;
      this.sparks.push({ m, v: new THREE.Vector3(Math.cos(a) * 2.2, 2.4 + (i % 4) * 0.5, Math.sin(a) * 2.2), life: 0.75 });
    }
  }

  private updateSparks(dt: number): void {
    for (const sp of this.sparks) {
      sp.life -= dt;
      sp.v.y -= 6 * dt;
      sp.m.position.addScaledVector(sp.v, dt);
      (sp.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, Math.min(1, sp.life));
    }
    for (const sp of this.sparks.filter((x) => x.life <= 0)) {
      this.scene.remove(sp.m);
      (sp.m.material as THREE.Material).dispose();
    }
    this.sparks = this.sparks.filter((x) => x.life > 0);
  }

  /** 振ったタイミングの目安（打つ人だけ）：早い・やや早い・ジャスト・やや遅い・遅い */
  private showTiming(): void {
    const g = this.game;
    const d = g.lastDiff;
    if (d === null || g.batter.slot !== this.mySlot) return;
    const [text, cls] = Math.abs(d) <= 1 ? ['ジャスト！', 'just'] : d < -4 ? ['早い', 'off'] : d < 0 ? ['やや早い', 'near'] : d > 4 ? ['遅い', 'off'] : ['やや遅い', 'near'];
    const el = this.ui.querySelector<HTMLElement>('.bb-timing')!;
    el.textContent = text;
    el.className = `bb-timing show ${cls}`;
    window.clearTimeout(this.timingTimer);
    this.timingTimer = window.setTimeout(() => el.classList.remove('show'), 1400);
  }
  private timingTimer = 0;

  /** 球速と球種（投げた球がホームベースに来たあとに出す） */
  private showSpeed(): void {
    const g = this.game;
    const name = g.pitchSkill === 'gacha' ? `ガチャ球（${g.gachaWin ? `当たり！${PITCH_NAMES[g.pitchType]}` : 'はずれ'}）` : g.pitchSkill ? `${PITCH_SKILLS[g.pitchSkill].name}` : PITCH_NAMES[g.pitchType];
    const el = this.ui.querySelector<HTMLElement>('.bb-speed')!;
    el.innerHTML = `<b>${pitchKmh(g.pitchSpeed)}</b><small>km/h</small><span>${name}</span>`;
    el.classList.add('show');
    this.speedT = 2.2;
  }
  private speedT = 0;

  private message(html: string, cls: string, sec = 1.4): void {
    const el = this.ui.querySelector<HTMLElement>('.bb-msg')!;
    el.innerHTML = html;
    el.className = `bb-msg show ${cls}`;
    this.msgT = sec;
  }

  /** 打つ側から見た球の進み方（はじめは少し速く、手元で少しゆっくり。0 と ホームベースに着く時は同じ） */
  private visT(t: number): number {
    const F = this.game.pitchF;
    if (t <= 0 || t >= F) return t;
    const u = t / F;
    return F * (u + BB_VIS_EASE * u * (1 - u));
  }

  /** チームの表示色の番号（オンラインで先攻・後攻を入れかえたときもロビーの色） */
  private teamColor(t: number): number {
    return (this.game.teamPlayers(t)[0]?.color ?? t) % 2;
  }

  /** 守備位置につくキャラ：守るチームのピッチャー以外の人から順に、足りなければ試合に出ていないキャラ */
  private fieldChars(): { charId: string; costume?: string; team: number }[] {
    const g = this.game;
    const team = 1 - g.half;
    const mates = g.teamPlayers(team).filter((p) => p.slot !== g.pitcher.slot);
    const used = new Set(g.setup.players.map((p) => p.charId));
    const pool = CHARACTERS.map((c) => c.id).filter((id) => !used.has(id));
    const all = pool.length ? pool : CHARACTERS.map((c) => c.id);
    // 守備番号の順：ショート・センター・セカンド・サード・ファースト・レフト・ライト・キャッチャー
    const order = [4, 7, 3, 5, 2, 6, 8, 1];
    const out: { charId: string; costume?: string; team: number }[] = [];
    let k = (g.setup.seed >>> 0) % all.length;
    order.forEach((pos, i) => {
      const m = mates[i];
      out[pos] = m ? { charId: m.charId, costume: m.costume, team } : { charId: all[k++ % all.length], team };
    });
    return out;
  }

  /** 守備・走者のキャラ（なければ作る。キャラが変わったら作り直す） */
  private extra(key: string, charId: string, costume: string | undefined, team: number): FighterModel {
    const cur = this.extras.get(key);
    if (cur && cur.charId === charId && cur.team === team) return cur.model;
    if (cur) {
      this.scene.remove(cur.model.root);
      cur.model.dispose();
    }
    void costume;
    const model = uniformModel(charId, this.teamColor(team));
    model.showMarker = false;
    this.scene.add(model.root);
    this.extras.set(key, { model, charId, team });
    return model;
  }

  /** キャラを置いて動かす（走る・投げる・構える） */
  private place(model: FighterModel, charId: string, x: number, z: number, turn: number, state: 'idle' | 'run', move: ViewFighter['move'], frame: number, dt: number, bb: BBAnim | null = null, y = 0): void {
    model.previewTurn = turn;
    model.bb = bb;
    const v: ViewFighter = {
      slot: 0, x: 0, y: 0, facing: 1, state: move ? 'attack' : state, stateTime: Math.floor(this.time * 60), move, moveFrame: frame,
      damage: 0, stocks: 1, invuln: false, shield: 1, charge: 0, kos: 0, falls: 0, out: false, poison: false, fx: 0,
    };
    model.update(v, getCharacter(charId), this.time, dt);
    model.root.visible = true;
    model.root.position.set(x, y, z);
  }

  /** 試合終了：勝ったチームは両手を上げて跳びはね、負けたチームはうなだれる（引き分けはそのまま立つ） */
  private ceremony(pose: (slot: number, x: number, z: number, turn: number, move: ViewFighter['move'], frame: number, bb?: BBAnim | null) => void): void {
    const g = this.game;
    const w = g.winner;
    for (let t = 0; t < 2; t++) {
      const side = t === w || (w < 0 && t === 0) ? 1 : -1;
      g.teamPlayers(t).forEach((p, i) => {
        const lefty = bbHand(p.charId).thr === 'L';
        const bb: BBAnim = w < 0 ? { kind: 'stand', t: this.time, lefty, gear: 'field' } : t === w ? { kind: 'cheer', t: this.time, lefty, v: i * 1.7, gear: 'field' } : { kind: 'sad', t: this.time, lefty, v: 2, gear: 'field' };
        // 勝ったチームは画面の左・手前、負けたチームは右・少し奥。カメラの方を向く
        pose(p.slot, side * (1.6 + i * 1.5), t === w ? 9.5 : 11, Math.PI + side * 0.25, null, 0, bb);
      });
    }
  }

  /** 送球を受けに塁に入る守備の番号（いなければ -1） */
  private coverOf(pl: BBPlay, b: number): number {
    if (b < 0 || pl.selfTag) return -1;
    return b === 0 ? (pl.f === 2 ? 0 : 2) : b === 1 ? (pl.f === 4 ? 3 : 4) : b === 2 ? (pl.f === 5 ? 4 : 5) : 1;
  }

  /** 守備の動き：構え・走る・捕る（ゴロ・フライ・ライナー）・送球・塁で受ける */
  private fielderAnim(pl: BBPlay | null, i: number, t: number, run: boolean, charId: string): { bb: BBAnim; face?: [number, number] } {
    const lefty = bbHand(charId).thr === 'L';
    const g = this.game;
    const a = (kind: BBAnim['kind'], tt = this.time): { bb: BBAnim } => ({ bb: { kind, t: tt, lefty, gear: 'field' } });
    if (!pl && i === 1) return { bb: this.catcherAnim(lefty) };
    if (!pl) return a(g.phase === 'pitch' ? 'ready' : 'stand');
    // 投げる（捕った人の送球・ダブルプレーの転送）
    const throwWin = (at: number, to: number) => t >= at - 10 && t < at + 20 ? { bb: { kind: 'fthrow', t: t - (at - 10), lefty, gear: 'field' } as BBAnim, face: BASES[to] as [number, number] } : null;
    if (i === pl.f && pl.throwTo >= 0 && !pl.selfTag && t >= pl.tf) {
      const w = throwWin(pl.throwAt, pl.throwTo);
      if (w) return w;
    }
    if (pl.relayTo !== undefined && pl.relayAt !== undefined && i === this.coverOf(pl, pl.throwTo) && t >= pl.throwArrive) {
      const w = throwWin(pl.relayAt, pl.relayTo);
      if (w) return w;
    }
    // 捕る
    if (i === pl.f && (pl.kind === 'catch' || pl.kind === 'field') && t >= pl.tf - 14 && t <= pl.tf + 8) {
      if (pl.kind === 'field') return a('catchGround');
      return a(g.playBall(pl.tf).y > 2.1 ? 'catchFly' : 'catchLine');
    }
    // 塁で送球を受ける（足を伸ばしてグラブを出す）
    const recv = (who: number, arrive: number | undefined) => who === i && arrive !== undefined && t >= arrive - 10 && t <= arrive + 8;
    if (recv(this.coverOf(pl, pl.throwTo), pl.throwArrive) || (pl.relayTo === 0 && recv(pl.f === 2 ? 0 : 2, pl.relayArrive))) return a('catchLine');
    if (run) return a('run');
    if (i === 1 && t < 30) return a('catcher');
    return a(t < BB.fieldReact + 15 ? 'ready' : 'stand');
  }

  /** キャッチャー：球が来る所へミットを動かして、捕ったらミットがぐっと押される */
  private catcherAnim(lefty: boolean): BBAnim {
    const g = this.game;
    const home: [number, number] = [0, 0.75];
    if (g.phase === 'pitch' && g.windup <= 0) {
      const info = g.pitchInfo();
      this.catchAim = [info.x, info.y];
      // 投げてすぐはまん中で待ち、球が近づくにつれて来る所へミットを寄せる
      const prog = Math.max(0, Math.min(1, (g.pitchT / Math.max(1, g.pitchF) - 0.25) / 0.6));
      const k = prog * prog * (3 - 2 * prog);
      return { kind: 'catcher', t: -1, lefty, gear: 'field', aim: [home[0] + (info.x - home[0]) * k, home[1] + (info.y - home[1]) * k] };
    }
    if (g.phase === 'call' && this.caught()) return { kind: 'catcher', t: this.callT, lefty, gear: 'field', aim: this.catchAim };
    return { kind: 'catcher', t: -1, lefty, gear: 'field', aim: home };
  }
  /** 今の球をキャッチャーが捕った（見逃し・空振り。ファウルは捕らない） */
  private caught(): boolean {
    return this.lastCall === 'strike' || this.lastCall === 'ball' || this.lastCall === 'whiff';
  }

  /** 走者が塁に着くフレーム */
  private arriveAt(from: number, to: number, start = BB.runStart, v = BB.runV): number {
    const pts: [number, number][] = [[0, 0], BASES[0], BASES[1], BASES[2], [0, 0]];
    let d = 0;
    for (let i = from + 1; i < to + 1; i++) d += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    return start + (d / v) * 60;
  }

  /** アウトが決まるフレーム（フライを捕った・送球が届いた） */
  private outAt(pl: BBPlay, r: BBPlay['runners'][number]): number {
    return pl.kind === 'catch' && r.from < 0 ? pl.tf : pl.relayTo === r.to && r.from < 0 && pl.relayArrive !== undefined ? pl.relayArrive : pl.throwArrive;
  }

  /** プレー中の守備の位置（打球へ走る・塁に入る）。t = プレーが始まってからのフレーム */
  private fielderAt(pl: BBPlay | null, i: number, t: number): { x: number; z: number; run: boolean } {
    const home = fieldPos(this.game.park)[i];
    if (!pl || pl.kind === 'homer' || pl.kind === 'foul') return { x: home.x, z: home.z, run: false };
    const toward = (tx: number, tz: number, t0: number, t1: number) => {
      const k = t1 <= t0 ? 1 : Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
      return { x: home.x + (tx - home.x) * k, z: home.z + (tz - home.z) * k, run: k > 0 && k < 1 };
    };
    if (i === pl.f) {
      // 自分で塁を踏むときは、捕ったあと塁まで走る
      if (pl.selfTag && t > pl.tf && pl.throwTo >= 0) {
        const [bx, bz] = BASES[pl.throwTo];
        const k = Math.max(0, Math.min(1, (t - pl.tf) / Math.max(1, pl.throwArrive - pl.tf)));
        return { x: pl.fx + (bx - pl.fx) * k, z: pl.fz + (bz - pl.fz) * k, run: k < 1 };
      }
      return toward(pl.fx, pl.fz, i === 0 ? BB.fieldReact + 10 : BB.fieldReact, pl.tf);
    }
    // 送球を受ける人が塁に入る：1塁＝ファースト（捕ったのがファーストならピッチャー）、2塁＝ショートかセカンド、3塁＝サード、ホーム＝キャッチャー
    const b = pl.throwTo;
    if (b >= 0 && !pl.selfTag) {
      const cover = b === 0 ? (pl.f === 2 ? 0 : 2) : b === 1 ? (pl.f === 4 ? 3 : 4) : b === 2 ? (pl.f === 5 ? 4 : 5) : 1;
      if (i === cover) return toward(BASES[b][0] + (b === 0 ? 0.6 : 0), BASES[b][1] - 0.6, BB.fieldReact, Math.min(pl.throwArrive, pl.tf + 30));
    }
    // ダブルプレーの転送はファーストが1塁で受ける（捕ったのがファーストならピッチャー）
    if (pl.relayTo === 0 && i === (pl.f === 2 ? 0 : 2)) return toward(BASES[0][0] + 0.6, BASES[0][1] - 0.6, BB.fieldReact, pl.tf + 30);
    return { x: home.x, z: home.z, run: false };
  }

  /** プレー中のボールの位置：捕るまでは打球、そのあとは手の中から塁へ送球 */
  private playBallPos(pl: BBPlay, t: number): { x: number; y: number; z: number } {
    const g = this.game;
    if ((pl.kind !== 'catch' && pl.kind !== 'field') || t < pl.tf) return g.playBall(t);
    // ダブルプレー：塁で受けてから1塁へ転送
    if (pl.relayTo !== undefined && pl.relayAt !== undefined && pl.relayArrive !== undefined && t >= pl.throwArrive) {
      const a = BASES[pl.throwTo];
      const r = BASES[pl.relayTo];
      if (t < pl.relayAt) return { x: a[0], y: 1.1, z: a[1] };
      const k2 = Math.min(1, (t - pl.relayAt) / Math.max(1, pl.relayArrive - pl.relayAt));
      return { x: a[0] + (r[0] - a[0]) * k2, y: 1.1 + Math.sin(k2 * Math.PI) * 1.2, z: a[1] + (r[1] - a[1]) * k2 };
    }
    // 自分で塁を踏むときは、球は捕った人の手の中
    if (pl.selfTag && pl.f >= 0) {
      const at = this.fielderAt(pl, pl.f, t);
      return { x: at.x, y: 1.1, z: at.z };
    }
    if (pl.throwTo < 0 || t < pl.throwAt) return { x: pl.fx, y: 1.1, z: pl.fz };
    const to = BASES[pl.throwTo];
    const k = Math.min(1, (t - pl.throwAt) / Math.max(1, pl.throwArrive - pl.throwAt));
    const d = Math.hypot(to[0] - pl.fx, to[1] - pl.fz);
    return { x: pl.fx + (to[0] - pl.fx) * k, y: 1.1 + Math.sin(k * Math.PI) * Math.min(6, d * 0.08), z: pl.fz + (to[1] - pl.fz) * k };
  }

  /** 走者の位置：from（-1 = ホーム）から to（3 = ホーム）まで塁をまわる */
  private runnerAt(from: number, to: number, t: number, start = BB.runStart, v = BB.runV): { x: number; z: number; turn: number; run: boolean; done: boolean } {
    const pts: [number, number][] = [[0, 0], BASES[0], BASES[1], BASES[2], [0, 0]];
    const a = from + 1;
    const b = to + 1;
    let d = (v * Math.max(0, t - start)) / 60;
    for (let i = a; i < b; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const seg = Math.hypot(x1 - x0, z1 - z0);
      const turn = Math.atan2(x1 - x0, z1 - z0);
      if (d <= seg) return { x: x0 + ((x1 - x0) * d) / seg, z: z0 + ((z1 - z0) * d) / seg, turn, run: t > start, done: false };
      d -= seg;
    }
    const [x, z] = pts[b];
    return { x, z, turn: 0, run: false, done: true };
  }

  /** 守備（ピッチャー以外の8人）と走者を置く。pose = ピッチャー・バッターを置く関数 */
  private updateFieldAndRunners(pl: BBPlay | null, t: number, dt: number, pose: (slot: number, x: number, z: number, turn: number, move: ViewFighter['move'], frame: number, bb?: BBAnim | null) => void): void {
    const g = this.game;
    const chars = this.fieldChars();
    const team = 1 - g.half;
    const ball = pl ? this.playBallPos(pl, t) : null;
    // キャッチャーは、打つ視点（カメラのすぐ前に来る）以外では、いつもホームの後ろにいる
    for (let i = 1; i < FIELD_POS.length; i++) {
      // キャッチャー：投球の間もホームの後ろでしゃがんで構える（打つ視点ではカメラのすぐ前に来るので出さない）
      if (i === 1 && !pl && (this.role === 'bat' || this.watchBat)) continue;
      const c = chars[i];
      const m = this.extra(`f${i}`, c.charId, c.costume, team);
      const at = this.fielderAt(pl, i, t);
      const an = this.fielderAnim(pl, i, t, at.run, c.charId);
      // 投げるときは投げる先、プレー中はボール、ふだんはホームの方を向く
      const turn = an.face ? Math.atan2(an.face[0] - at.x, an.face[1] - at.z) : ball && Math.hypot(ball.x - at.x, ball.z - at.z) > 0.3 ? Math.atan2(ball.x - at.x, ball.z - at.z) : Math.atan2(-at.x, -at.z);
      this.place(m, c.charId, at.x, at.z, turn, at.run ? 'run' : 'idle', null, 0, dt, an.bb);
    }
    // ピッチャーが打球を捕りに行く
    // ピッチャーが打球を捕りに行く・ファーストが捕ったときは1塁に入る
    const pitcherCover = !!pl && pl.f === 2 && !pl.selfTag && (pl.throwTo === 0 || pl.relayTo === 0);
    if (pl && (pl.f === 0 || pitcherCover)) {
      const at = this.fielderAt(pl, 0, t);
      const an = this.fielderAnim(pl, 0, t, at.run, g.pitcher.charId);
      const turn = an.face ? Math.atan2(an.face[0] - at.x, an.face[1] - at.z) : ball && Math.hypot(ball.x - at.x, ball.z - at.z) > 0.3 ? Math.atan2(ball.x - at.x, ball.z - at.z) : Math.PI;
      pose(g.pitcher.slot, at.x, at.z, turn, null, 0, an.bb);
    }
    // 走者：プレー中は走る。それ以外は塁に立つ
    const bat = g.teamPlayers(g.half);
    const who = (slot: number) => g.setup.players.find((p) => p.slot === slot) ?? bat[0];
    if (pl) {
      // 打った人はバッターボックスを出て走る
      if (t > BB.runStart) this.models.get(g.batter.slot)!.model.root.visible = false;
      const lefty = (slot: number) => bbHand(who(slot)?.charId ?? '').bat === 'L';
      for (const r of pl.runners) {
        const p = who(r.slot);
        if (!p) continue;
        const m = this.extra(`r${r.from}`, p.charId, p.costume, p.team);
        // アウトになった人：少しして、肩を落としてベンチへ歩いて戻る
        if (r.out) {
          const t0 = this.outAt(pl, r) + 24;
          if (t > t0) {
            const s0 = this.runnerAt(r.from, r.to, t0, r.start, r.v);
            const [dx, dz] = dugoutAt(this.teamColor(g.half));
            const len = Math.hypot(dx - s0.x, dz - s0.z);
            const d = (2.2 * (t - t0)) / 60;
            if (d >= len) continue;
            const k = d / len;
            this.place(m, p.charId, s0.x + (dx - s0.x) * k, s0.z + (dz - s0.z) * k, Math.atan2(dx - s0.x, dz - s0.z), 'run', null, 0, dt, { kind: 'sad', t: this.time, lefty: lefty(r.slot), gear: 'run' });
            continue;
          }
        }
        const at = this.runnerAt(r.from, r.to, t, r.start, r.v);
        // ホームにかえった人は、少しして消える
        if (at.done && (r.out || r.to === 3) && t > pl.end + 30) continue;
        // ぎりぎりの勝負になる塁にはスライディング（送球が届くのと着くのが近いとき）
        const arrive = this.arriveAt(r.from, r.to, r.start, r.v);
        const tight = pl.kind !== 'homer' && r.to <= 3 && ((pl.throwTo === r.to && Math.abs(arrive - pl.throwArrive) < 14) || (pl.relayTo === r.to && pl.relayArrive !== undefined && Math.abs(arrive - pl.relayArrive) < 14));
        let bb: BBAnim;
        if (tight && t >= arrive - 8 && t < arrive + 28) {
          bb = { kind: 'slide', t: t - (arrive - 8), lefty: false, gear: 'run' };
          const key = `${pl.id}:${r.from}`;
          if (t >= arrive - 2 && !this.dusted.has(key)) {
            this.dusted.add(key);
            this.dust(at.x, at.z);
          }
        } else if (at.run) bb = { kind: pl.kind === 'homer' ? 'trot' : 'run', t: this.time, lefty: false, gear: 'run' };
        else bb = { kind: 'stand', t: this.time, lefty: false, gear: 'run' };
        this.place(m, p.charId, at.x - (at.done && !tight ? 0.8 : 0), at.z, at.turn, at.run ? 'run' : 'idle', null, 0, dt, bb);
      }
      return;
    }
    for (let i = 0; i < 3; i++) {
      if (!g.bases[i]) continue;
      const p = who(g.runners[i]);
      if (!p) continue;
      // 次の塁の方へ少しリードして、ピッチャーの方を向いて構える
      const [bx, bz] = BASES[i];
      const [nx, nz] = i < 2 ? BASES[i + 1] : [0, 0];
      const len = Math.hypot(nx - bx, nz - bz);
      const lead = g.phase === 'pitch' ? 2.2 : 1.4;
      const x = bx + ((nx - bx) / len) * lead;
      const z = bz + ((nz - bz) / len) * lead;
      // 3塁はファウルグラウンドへ外す（打球の通り道をあける）
      const off = i === 2 ? 0.9 : 0;
      this.place(this.extra(`r${i}`, p.charId, p.costume, p.team), p.charId, x + off, z - off * 0.3, Math.atan2(-x, BB.releaseZ - z), 'idle', null, 0, dt, { kind: 'ready', t: this.time, lefty: false, gear: 'run' });
    }
  }

  /** ハーバー：海まで飛んだホームランの、海に落ちるフレームと場所（プレーごとに1回だけ） */
  private splashAt: { id: number; t: number; x: number; z: number } | null = null;
  private checkSplash(): void {
    const g = this.game;
    const pl = g.play;
    if (this.stadiumKind !== 'bay' || !pl || pl.kind !== 'homer') return;
    if (!this.splashAt || this.splashAt.id !== pl.id) {
      this.splashAt = { id: pl.id, t: -1, x: 0, z: 0 };
      const p = g.path;
      for (let t = Math.max(1, pl.end); t < p.length / 3; t++) {
        if (p[t * 3 + 1] <= 0.05) {
          const x = p[t * 3];
          const z = p[t * 3 + 2];
          // 外野スタンドと遊歩道の先（海）に落ちたときだけ
          const spray = (Math.atan2(x, z) * 180) / Math.PI;
          if (Math.hypot(x, z) >= g.fenceAt(spray) + 2.5 + 2 * 5.5 + 4.5) this.splashAt = { id: pl.id, t, x, z };
          break;
        }
      }
    }
    if (this.splashAt.t > 0 && g.playT >= this.splashAt.t) {
      this.stadium.splash(this.splashAt.x, this.splashAt.z);
      this.hooks.sound('splash');
      this.splashAt.t = -1;
    }
  }

  private updateScene(dt: number): void {
    this.checkSplash();
    const g = this.game;
    // 選手の位置と動き
    const pose = (slot: number, x: number, z: number, turn: number, move: ViewFighter['move'], frame: number, bb: BBAnim | null = null) => {
      const m = this.models.get(slot);
      if (!m) return;
      m.model.bb = bb;
      const def = getCharacter(m.charId);
      m.model.previewTurn = turn;
      const v: ViewFighter = {
        slot, x: 0, y: 0, facing: 1, state: move ? 'attack' : 'idle', stateTime: Math.floor(this.time * 60), move, moveFrame: frame,
        damage: 0, stocks: 1, invuln: false, shield: 1, charge: 0, kos: 0, falls: 0, out: false, poison: false, fx: 0,
      };
      m.model.update(v, def, this.time, dt);
      // 位置は動きを計算したあとに置く（update が横スクロール用の位置に置き直すため）
      m.model.root.visible = true;
      m.model.root.position.set(x, 0, z);
    };
    for (const p of g.setup.players) {
      const m = this.models.get(p.slot);
      if (m) m.model.root.visible = false;
    }
    if (this.swingT >= 0) this.swingT += dt * 60;
    if (this.callT >= 0) this.callT += dt * 60;
    if (g.phase === 'pitch') this.lastCall = '';
    if (this.pitchAnimT >= 0) this.pitchAnimT += dt * 60;
    if (g.finished) this.ceremony(pose);
    else {
      // バッター（右打ち：バッター視点で画面の左のボックス = x のプラス側）。ホームベースの方を向いて構える
      const bs = bbHand(g.batter.charId).bat === 'L' ? -1 : 1;
      const bLefty = bs < 0;
      const animLen = this.batAnim === 'swing' ? 30 : this.batAnim === 'whiff' ? 36 : 42;
      let bbb: BBAnim;
      if (g.phase === 'result' && g.lastResult === 'strikeout' && !g.play) bbb = { kind: 'sad', t: 0, lefty: bLefty, v: 1 };
      else if (this.swingT >= 0 && this.swingT < animLen) bbb = { kind: this.batAnim, t: this.swingT, lefty: bLefty };
      // 投手が足を上げたら、こちらも足を上げてタイミングを取る。投げたら踏み出して待つ
      else if (g.phase === 'pitch') bbb = { kind: 'load', t: g.windup > 0 ? 1 - g.windup / BB.windup : 1, lefty: bLefty };
      else bbb = { kind: 'stance', t: this.time, lefty: bLefty };
      pose(g.batter.slot, 0.95 * bs, 0.15, (-Math.PI / 2) * bs, null, 0, bbb);
      // ピッチャー：サインにうなずく → 足を上げて振りかぶる → 投げて倒れ込む → 守る構え。三振を取ったらガッツポーズ
      const winding = g.phase === 'pitch' && g.windup > 0;
      const lefty = bbHand(g.pitcher.charId).thr === 'L';
      if (g.phase === 'ready' || g.phase === 'aim') this.setT += dt;
      else this.setT = 0;
      if (this.pumpT >= 0) this.pumpT += dt * 60;
      if (this.pumpT > 70) this.pumpT = -1;
      const pbb: BBAnim = winding
        ? { kind: 'windup', t: 1 - g.windup / BB.windup, lefty }
        : this.pitchAnimT >= 0
          ? { kind: 'throw', t: this.pitchAnimT, lefty, v: this.pitchWrist }
          : this.pumpT >= 0
            ? { kind: 'pump', t: this.pumpT, lefty }
            : { kind: 'set', t: g.phase === 'ready' || g.phase === 'aim' ? this.setT : 9, lefty };
      pose(g.pitcher.slot, 0.05 * (lefty ? -1 : 1), BB.releaseZ + 0.6, Math.PI, null, 0, pbb);
    }
    if (this.swingT > 44) this.swingT = -1;
    if (this.pitchAnimT > 52) this.pitchAnimT = -1;
    // 守備と走者
    for (const e of this.extras.values()) e.model.root.visible = false;
    const pl = g.play && (g.phase === 'hit' || g.phase === 'result') ? g.play : null;
    if (!g.finished) this.updateFieldAndRunners(pl, g.playT, dt, pose);
    this.updateTossBat(pl, dt);
    // ボール
    // 打つ側から見ると、近づく球は遠近で手元ほど速く見えるので、見た目だけ手元で少しゆっくりにする（ホームベースに着く時は同じ）
    const batView = this.role === 'bat' || this.watchBat;
    const bp = pl ? this.playBallPos(pl, g.playT) : batView && g.phase === 'pitch' && g.windup <= 0 && g.pitchT <= g.pitchF ? g.pitchPos(this.visT(g.pitchT)) : g.ballPos;
    const showBall = g.phase === 'pitch' || g.phase === 'call' || g.phase === 'hit' || (g.phase === 'result' && !!g.hitBall.speed && g.lastResult !== 'walk' && g.lastResult !== 'hbp' && g.lastResult !== 'strikeout');
    this.ball.visible = showBall && !g.ballHidden;
    this.ballShadow.visible = showBall && !g.ballHidden;
    this.ball.position.set(bp.x, Math.max(0.07, bp.y), bp.z);
    this.ballShadow.position.set(bp.x, 0.02, bp.z);
    // 捕った球は、キャッチャーのミットの中
    const catcher = this.extras.get('f1')?.model;
    if (g.phase === 'call' && this.caught() && catcher?.root.visible && catcher.gloveWorld(this.tmpV)) {
      this.ball.position.copy(this.tmpV);
      this.ballShadow.position.set(this.tmpV.x, 0.02, this.tmpV.z);
    }
    // 回転：ストレートは縦の強い逆回転、横に曲がる球は横回転、落ちる球はほとんど回らない（ゆらゆら）
    if (g.phase === 'pitch' && g.windup <= 0) {
      const step = dt * 60;
      const k = g.pitchType;
      if (k === 'fork') {
        // ほとんど回らない（ゆらゆら）
        this.ball.rotateX(0.04 * step);
        this.ball.rotateZ(Math.sin(this.time * 9) * 0.03);
      } else {
        // 曲がる向きに回す（球はホームへ向かって進むので、曲がる向き (dx, dy) に対して回転の軸は (dy, -dx, 0)）。ストレートは上へ伸びる逆回転
        const sh = k === 'straight' ? { x: 0, y: 1 } : g.shiftOf(g.pitcher.charId, k);
        const len = Math.hypot(sh.x, sh.y) || 1;
        const axis = new THREE.Vector3(sh.y / len, -sh.x / len, 0);
        this.ball.rotateOnWorldAxis(axis, (k === 'straight' ? 0.55 : 0.45) * step);
      }
    } else if (g.phase === 'hit') this.ball.rotateX(0.4 * dt * 60);
    // 残像：投げた球の通り道
    const goldTrail = (g.phase === 'hit' || g.phase === 'result') && this.homerFx >= 0 && g.play?.id === this.homerFx;
    if ((g.phase === 'pitch' && g.windup <= 0) || goldTrail) {
      this.trailPos.unshift(this.ball.position.clone());
      if (this.trailPos.length > this.trail.length * 2) this.trailPos.length = this.trail.length * 2;
    } else if (g.phase !== 'call') this.trailPos = [];
    for (const m of this.trail) {
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.setHex(goldTrail ? 0xffd23f : 0xffffff);
      m.scale.setScalar(goldTrail ? 5 : 1);
    }
    this.updateSparks(dt);
    this.trail.forEach((m, i) => {
      const p = this.trailPos[(i + 1) * 2];
      m.visible = !!p && (g.phase === 'pitch' || g.phase === 'call' || goldTrail) && !g.ballHidden;
      if (p) m.position.copy(p);
    });
    if (this.speedT > 0) {
      this.speedT -= dt;
      if (this.speedT <= 0) this.ui.querySelector('.bb-speed')!.classList.remove('show');
    }
    // ミートの丸・狙いの印・ゾーンの枠
    const role = this.role;
    const meetR = BB.meetR + (bbStats(g.batter.charId).meet - 3) * BB.perMeet;
    const atBat = g.phase === 'ready' || g.phase === 'aim' || g.phase === 'pitch';
    // バット（横長のだ円）と芯
    const showBat = role === 'bat' && (atBat || g.phase === 'call');
    this.batShape.visible = showBat;
    this.batSweet.visible = showBat;
    this.batShape.scale.set(meetR * BB.batW, meetR * BB.batH, 1);
    this.batShape.position.set(g.cursor.x, g.cursor.y, 0);
    this.batShape.rotation.y = Math.PI;
    const sw = meetR * BB.batH * 0.42;
    this.batSweet.scale.set(sw, sw, 1);
    this.batSweet.position.set(g.cursor.x, g.cursor.y, -0.001);
    this.batSweet.rotation.y = Math.PI;
    // 狙いの印（投げ出す向き）と、曲がって来る所までの点線
    const aiming = role === 'pitch' && g.phase === 'aim' && !this.selecting;
    // 投げたあとも、球が来るまでは狙いの印と点線を残す（曲がり方を見比べられるように。固有球のときは出さない）
    const flight = role === 'pitch' && g.phase === 'pitch' && g.windup <= 0 && !g.pitchSkill && g.pitchType !== 'straight';
    this.aimMark.visible = aiming || flight;
    this.aimMark.position.set(g.aim.x, g.aim.y, 0);
    this.aimMark.scale.setScalar(1.5);
    this.aimMark.rotation.y = 0;
    const ps = g.choiceSkill ? bbRep(g.pitcher.charId).ps : null;
    const sh = flight ? g.shiftOf(g.pitcher.charId, g.pitchType) : ps === 'swap' ? { x: 0, y: pitchShift('fork', bbStats(g.pitcher.charId).brk).y * 1.4 } : g.shiftOf(g.pitcher.charId, ps ? skillBase(g.pitcher.charId) : g.choice);
    // ロックオン・学習球・ガチャ球は、狙いと関係なく決まるので点線は出さない
    const bend = (flight || (aiming && ps !== 'lockon' && ps !== 'learn' && ps !== 'gacha')) && (sh.x !== 0 || sh.y !== 0);
    this.breakDots.forEach((d, i) => {
      const t = (i + 1) / (this.breakDots.length + 1);
      d.visible = bend;
      d.position.set(g.aim.x + sh.x * t * t, g.aim.y + sh.y * t * t, 0);
    });
    this.breakEnd.visible = bend;
    this.breakEnd.position.set(g.aim.x + sh.x, g.aim.y + sh.y, 0);
    // 球が来る所の予告（打つとき。半分くらい来たところで出て、来るにつれて小さくなる）
    // 速達便はぎりぎりまで出ない。打者の「予測」なら投球モーション中から出る
    const predict = g.batSkill === 'predict';
    const showAt = g.pitchSkill === 'express' && !predict ? g.pitchF - 15 : Math.max(0, Math.round(g.pitchF * BB.arriveShow) - BB.arriveEarly);
    const showArrive = role === 'bat' && g.phase === 'pitch' && (predict ? g.pitchT <= g.pitchF : g.windup <= 0 && g.pitchT >= showAt && g.pitchT <= g.pitchF);
    this.arrive.visible = showArrive;
    if (showArrive) {
      const t = g.windup > 0 ? 0 : Math.min(1, Math.max(0, g.pitchT - (predict ? 0 : showAt)) / Math.max(1, g.pitchF - (predict ? 0 : showAt)));
      // 黄色い丸は、今の球の高さ・左右に合わせて動く（変化球は途中から丸も曲がる）。「予測」のときだけ来る所を先に出す
      const now = predict ? g.pitchInfo() : g.pitchPos(this.visT(Math.min(g.pitchT, g.pitchF)));
      // バグ球：丸もずれる
      const off = g.pitchSkill === 'bug' ? g.fakeOff : { x: 0, y: 0 };
      this.arrive.position.set(now.x + off.x, now.y + off.y, 0);
      // 丸の中の球は、本物の球と同じように回る
      this.arriveBall.quaternion.copy(this.ball.quaternion);
      this.arriveBall.visible = !g.ballHidden;
      // 大きさはいつも同じ（ホームベースに来たときの大きさ）
      this.arrive.scale.setScalar(1);
      (this.arrive.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.opacity = 0.55 + 0.4 * t;
    }
    // 打つとき：黄色い丸が出る少し前から、ストライクゾーンの枠を消す（際どい球はストライクかボールか分かりにくく）。判定が出たらまた出す
    const zoneOff = role === 'bat' && g.phase === 'pitch' && (showArrive || (g.windup <= 0 && g.pitchT >= showAt - BB.zoneHideLead));
    this.zoneFrame.visible = (atBat || g.phase === 'call') && !zoneOff;
    // カメラ：打つときはバッターの後ろ、投げるときはピッチャーの後ろ、打球は追いかける
    const cp = new THREE.Vector3();
    const look = new THREE.Vector3();
    let fov = 45;
    let pitcherCam = false;
    // 球を捕ったあと（ホームランはダイヤモンドを回るころ）は、内野全体を上から見て、走者がどこまで行くか分かるようにする
    // ホームランは花火を見せてから
    const diamond = !!pl && pl.kind !== 'foul' && g.playT >= (pl.kind === 'homer' ? pl.end + 130 : pl.tf + 8);
    const fly = this.flyU;
    if (fly >= 0) {
      // 試合の始まり：空撮のように、3塁側の上空からホームの後ろへ回りながら下りてくる（外野の向こうの景色が見えるように）
      const e = fly * fly * (3 - 2 * fly);
      const ang = ((115 + e * 65) * Math.PI) / 180;
      // 照明塔（高さ約45m）より上を通る
      const r = 185 - e * 80;
      cp.set(Math.sin(ang) * r, 118 - e * 56, 45 + Math.cos(ang) * r);
      look.set(0, 6, 62 + e * 8);
      fov = 52;
    } else if (g.finished) {
      // 試合終了：選手たちを正面から
      cp.set(0, 2.4, 2.5);
      look.set(0, 1.0, 10.5);
      fov = 46;
    } else if (diamond) {
      cp.set(0, 30, -20);
      look.set(0, 0, 17);
      fov = 46;
    } else if (pl && this.homerFx === pl.id && g.playT < 80) {
      // 大きなホームラン：ホームベースのそばの低い所から、高く上がっていく打球を見上げる
      const b = g.hitBall;
      cp.set(-2.6, 0.7, -4.5);
      look.set(b.x, b.y, b.z);
      fov = 58 - Math.min(20, g.playT * 0.3);
    } else if (g.phase === 'hit' || (g.phase === 'result' && g.hitBall.speed > 0 && g.lastResult !== 'walk' && g.lastResult !== 'hbp' && g.lastResult !== 'strikeout')) {
      const b = g.hitBall;
      cp.set(b.x * 0.4, 7 + b.y * 0.3, -9 + b.z * 0.35);
      look.set(b.x, Math.max(1, b.y * 0.8), b.z);
      fov = 50;
    } else if (role === 'pitch' || (role === 'none' && !this.watchBat)) {
      // ピッチャーの右肩の後ろ・少し上から、ホームベースを大きく見る
      cp.set(0.75, 2.35, BB.releaseZ + 2.6);
      look.set(0, 0.85, 0);
      fov = 12;
      pitcherCam = true;
    } else {
      // キャッチャーの少し後ろ・バッターの肩ごしに、ピッチャーを見る
      // 右打ちも左打ちも、ホームベースとストライクゾーンが画面のまん中に来るように、真後ろから見る
      cp.set(0, 1.45, -3.2);
      look.set(0, 1.0, 8);
      fov = 42;
    }
    // 空撮の間は、手前を描く範囲を広げて、遠くの地面がちらつかないようにする（打席の近くを見るときは手前まで描く）
    const near = fly >= 0 ? 2 : 0.1;
    if (this.camera.fov !== fov || this.camera.near !== near) {
      this.camera.fov = fov;
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    const snap = this.camPos.lengthSq() === 0 || g.phase === 'ready' || g.phase === 'change';
    const k = snap ? 1 : Math.min(1, dt * 5);
    this.camPos.lerp(cp, k);
    this.camLook.lerp(look, k);
    if (snap) {
      this.camPos.copy(cp);
      this.camLook.copy(look);
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    // ピッチャー視点：ストライクゾーンを大きく見るため遠くを拡大しているので、ピッチャー本人は画面の左下に、全身が入る大きさで置く。
    // 投げた球は、その手元から出てくるように見せる
    const pm = this.models.get(g.pitcher.slot)?.model;
    if (pm && pitcherCam && pm.root.visible && g.phase !== 'hit' && g.phase !== 'result') {
      const cam = this.camera;
      cam.updateMatrixWorld();
      const fwd = new THREE.Vector3();
      cam.getWorldDirection(fwd);
      const right = new THREE.Vector3().crossVectors(fwd, cam.up).normalize();
      const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
      const d = 5;
      const halfH = d * Math.tan(((cam.fov / 2) * Math.PI) / 180);
      const halfW = halfH * cam.aspect;
      const sc = (halfH * 1.05) / 1.7;
      const pos = cam.position.clone().addScaledVector(fwd, d).addScaledVector(right, -halfW * 0.6).addScaledVector(up, -halfH * 0.98);
      pm.root.position.copy(pos);
      pm.root.scale.setScalar(sc);
      // 本当の球の位置はカメラのすぐ前（ピッチャーの本当の位置）から始まるので、少し離れるまでは手元から寄せていく。
      // 寄せるのは変化が始まる前（投げてすぐ）だけにして、そのあとの曲がりは本当の道のまま見せる
      const NEAR = 6.5;
      const real = this.ball.position.clone();
      const dr = cam.position.distanceTo(real);
      if (g.phase === 'pitch' && g.windup <= 0 && dr < NEAR) {
        const hand = pos.clone().addScaledVector(up, 1.35 * sc).addScaledVector(right, 0.25 * sc);
        const k = Math.max(0, Math.min(1, (dr - 2.6) / (NEAR - 2.6)));
        const e = k * k * (3 - 2 * k);
        this.ball.position.lerpVectors(hand, real, e);
        // 見かけの大きさは NEAR 先の球と同じくらいにする
        this.ball.scale.setScalar(cam.position.distanceTo(this.ball.position) / NEAR);
        for (const m of this.trail) m.visible = false;
      } else this.ball.scale.setScalar(1);
      // 残像はカメラのすぐ前（寄せている間）の分は出さない
      for (const m of this.trail) if (m.visible && m.position.distanceTo(cam.position) < 7) m.visible = false;
    } else this.ball.scale.setScalar(1);
    this.ui.querySelector<HTMLElement>('.bb-help')!.classList.toggle('gone', this.time - this.helpAt > 5);
    // 投げる番：時間が来ると自動で投げるので、残り10秒からカウントダウンを出す
    const auto = this.ui.querySelector<HTMLElement>('.bb-auto')!;
    const autoSec = Math.ceil(g.timer / 60);
    const showAuto = role === 'pitch' && g.phase === 'aim' && autoSec <= 10;
    if (showAuto) {
      const html = `<b>${autoSec}</b>秒後に自動で投げます`;
      if (auto.innerHTML !== html) auto.innerHTML = html;
    }
    auto.classList.toggle('show', showAuto);
    auto.classList.toggle('hurry', showAuto && autoSec <= 3);
    // 打った人の頭の上に、何塁まで走るか。上の塁の表示も、走者が着いた塁から光る
    const lab = this.ui.querySelector<HTMLElement>('.bb-runlabel')!;
    const batR = pl?.runners.find((r) => r.from === -1);
    let showLab = false;
    if (pl && batR && pl.kind !== 'foul') {
      const at = this.runnerAt(batR.from, batR.to, g.playT, batR.start, batR.v);
      const v = new THREE.Vector3(at.x, 2.2, at.z).project(this.camera);
      // アウトになる人は、アウトが決まった瞬間（フライを捕った・送球が届いた）から「アウト」。それまでは「○塁へ！」（セーフとは出さない）
      const outAt = (r: (typeof pl.runners)[number]) => (pl.kind === 'catch' && r.from < 0 ? pl.tf : pl.relayTo === r.to && r.from < 0 && pl.relayArrive !== undefined ? pl.relayArrive : pl.throwArrive);
      const out = !!batR.out && g.playT >= outAt(batR);
      if (v.z < 1 && g.playT > BB.runStart && !(at.done && g.playT > pl.end + 30)) {
        const name = ['1塁', '2塁', '3塁', 'ホーム'][batR.to];
        const text = out ? 'アウト' : at.done && !batR.out ? `${name}セーフ` : `${name}へ！`;
        if (lab.textContent !== text) lab.textContent = text;
        lab.classList.toggle('out', out);
        lab.style.left = `${((v.x + 1) / 2) * (this.ui.clientWidth || window.innerWidth)}px`;
        lab.style.top = `${((1 - v.y) / 2) * (this.ui.clientHeight || window.innerHeight)}px`;
        showLab = true;
      }
      // 上の塁の表示：走っている人は光る点で今いる所を出し（リアルタイム）、塁に着いている（止まっている）人の塁を光らせる
      const lit = [false, false, false];
      const dots = this.ui.querySelectorAll<HTMLElement>('.bb-bases .rd');
      let di = 0;
      for (const r of pl.runners) {
        // アウトになった人は消す
        if (r.out && g.playT >= outAt(r)) continue;
        const a = this.runnerAt(r.from, r.to, g.playT, r.start, r.v);
        if (a.done) {
          if (r.to < 3 && !r.out) lit[r.to] = true;
          continue;
        }
        if (!a.run && r.from >= 0) {
          lit[r.from] = true;
          continue;
        }
        if (!a.run) continue;
        // 球場の位置 → 右上の小さなダイヤモンドの位置（ホーム・1塁・3塁を基準に）
        const u = (a.z - a.x) / (2 * BASES[2][0]);
        const w = (a.z + a.x) / (2 * BASES[2][0]);
        const el = dots[di++];
        if (!el) continue;
        el.style.left = `${21 + u * 12 - w * 12}px`;
        el.style.top = `${34 - u * 13 - w * 13}px`;
        el.classList.add('show');
      }
      for (; di < dots.length; di++) dots[di].classList.remove('show');
      this.ui.querySelectorAll<HTMLElement>('.bb-bases i:not(.hm)').forEach((el) => {
        const i = el.classList.contains('b1') ? 0 : el.classList.contains('b2') ? 1 : 2;
        el.classList.toggle('on', lit[i]);
      });
    }
    lab.classList.toggle('show', showLab);
    // ピッチャーの頭の上：持ち球と曲がる量（打つときだけ）
    const rep = this.ui.querySelector<HTMLElement>('.bb-rep')!;
    const showRep = (role === 'bat' || this.watchBat) && (g.phase === 'ready' || g.phase === 'aim' || (g.phase === 'pitch' && g.windup > 0));
    rep.classList.toggle('show', showRep);
    // 頭の上の表と重なるので、そのあいだ上の対戦表示は隠す（固有の残りは表とボタンで見える）
    this.ui.querySelector<HTMLElement>('.bb-matchup')!.style.visibility = showRep ? 'hidden' : '';
    if (showRep) {
      this.camera.updateMatrixWorld();
      const v = new THREE.Vector3(0.15, 2.45, BB.releaseZ + 0.6).project(this.camera);
      const w = this.ui.clientWidth || window.innerWidth;
      const h = this.ui.clientHeight || window.innerHeight;
      rep.style.left = `${((v.x + 1) / 2) * w}px`;
      rep.style.top = `${((1 - v.y) / 2) * h}px`;
    }
  }

  /** ピッチャーの頭の上に出す表：持ち球を曲がる向きの矢印で（長いほどよく曲がる）、ストレートの球速、固有球と残り回数 */
  private repHtml(): string {
    const g = this.game;
    const id = g.pitcher.charId;
    const r = bbRep(id);
    // 変化球を1行ずつ：曲がる向きの矢印（バッターから見た向き）と、曲がる大きさ（●の数）。重ならないように並べる
    const maxShift = 0.26;
    let rows = '';
    for (const kind of r.pitches) {
      if (kind === 'straight') continue;
      const sh = g.shiftOf(id, kind);
      // バッター視点では、画面の右が x のマイナス側。画面の角度（右が0度、下がプラス）
      const ang = (Math.atan2(-sh.y, -sh.x) * 180) / Math.PI;
      const lv = Math.max(1, Math.min(5, Math.round((Math.hypot(sh.x, sh.y) / maxShift) * 5)));
      const fav = r.fav === kind;
      rows += `<div class="bb-rep-row${fav ? ' fav' : ''}"><i class="bb-rep-arrow" style="transform:rotate(${ang.toFixed(0)}deg)">➜</i><b>${fav ? '★' : ''}${PITCH_NAMES[kind]}</b><span class="bb-rep-lv">${'●'.repeat(lv)}${'○'.repeat(5 - lv)}</span></div>`;
    }
    const st = pitchKmh(g.speedOf(id, 'straight'));
    const left = g.skillsLeft(g.pitcher.slot, 'pitch');
    const dots = Array.from({ length: BB.skillUses }, (_, i) => `<i class="${i < left ? 'on' : ''}"></i>`).join('');
    return `<div class="bb-rep-st">${handText(id).slice(0, 3)} ／ ${r.fav === 'straight' ? '★' : ''}ストレート ${st}km/h</div>
      <div class="bb-rep-rows">${rows}</div>
      <div class="bb-rep-sk">固有球「${PITCH_SKILLS[r.ps].name}」<span class="bb-dots">${dots}</span></div>`;
  }

  private lastKey = '';
  /** 左上の点数表示：描き直すかどうかの目印と、前に出していた点数 */
  private teamsKey = '';
  private hudScore: [number, number] | null = null;
  private helpHtml = '';
  private helpAt = 0;
  private helpCount = new Map<string, number>();
  private updateUi(force: boolean): void {
    const g = this.game;
    if (this.msgT > 0) {
      this.msgT -= 1 / 60;
      if (this.msgT <= 0) this.ui.querySelector('.bb-msg')!.classList.remove('show');
    }
    const role = this.role;
    // 投げる番が来たら、まず球種選択を開く
    const paKey = `${g.inning}-${g.half}-${g.pa}-${g.balls}-${g.strikes}-${g.frame > 0 ? 1 : 0}`;
    if (role === 'pitch' && g.phase === 'ready' && paKey !== this.lastAimPa) {
      this.lastAimPa = paKey;
      this.selecting = true;
    }
    // 試合の始まりの合図の間は、球種選びを出さない（合図の文字と重ならないように）
    const picking = role === 'pitch' && (g.phase === 'ready' || g.phase === 'aim') && this.selecting && !this.opening;
    const key = [this.opening, g.inning, g.half, g.pa, g.balls, g.strikes, g.outs, g.bases.join(), g.score.join(), role, g.phase, g.finished, picking, g.choice, g.choiceSkill, g.batSkill, g.setup.players.map((p) => `${g.skillsLeft(p.slot, 'pitch')}${g.skillsLeft(p.slot, 'bat')}`).join()].join('|');
    if (key === this.lastKey && !force) return;
    this.lastKey = key;
    // チームが2人以上なら「あなたのチーム」「相手チーム」（観戦なら先攻・後攻）
    const names = [0, 1].map((t) => {
      const ps = g.teamPlayers(t);
      if (ps.length <= 1) return ps[0]?.name ?? (t === 0 ? '先攻' : '後攻');
      return this.myTeam < 0 ? (t === 0 ? '先攻' : '後攻') : t === this.myTeam ? 'あなたのチーム' : '相手チーム';
    });
    const inn = this.ui.querySelector<HTMLElement>('.bb-inn')!;
    inn.textContent = `${g.inning}回${g.half === 0 ? '表' : '裏'}`;
    const col = (t: number) => '#' + TEAM_COLORS[this.teamColor(t)].toString(16).padStart(6, '0');
    // 点数：入ったほうは、前の数字が上へ抜けて新しい数字が下からせり上がる（大型ビジョンと同じ）。
    // ほかの表示が変わっても動きが最初からにならないよう、名前・点数・攻撃中が変わったときだけ描き直す
    const teamsKey = `${names.join()}|${g.score.join()}|${g.half}|${g.finished}`;
    if (teamsKey !== this.teamsKey) {
      this.teamsKey = teamsKey;
      const prev = this.hudScore;
      this.hudScore = [g.score[0], g.score[1]];
      this.ui.querySelector<HTMLElement>('.bb-teams')!.innerHTML = [0, 1]
        .map((t) => {
          const up = prev && g.score[t] > prev[t];
          const b = up ? `<b class="roll"><i class="old">${prev[t]}</i><i class="new">${g.score[t]}</i></b>` : `<b>${g.score[t]}</b>`;
          return `<div class="${g.half === t && !g.finished ? 'atbat' : ''}" style="--tc:${col(t)}"><span>${esc(names[t])}</span>${b}</div>`;
        })
        .join('');
    }
    const dots = (n: number, max: number, cls: string) => Array.from({ length: max }, (_, i) => `<i class="${i < n ? cls : ''}"></i>`).join('');
    this.ui.querySelector<HTMLElement>('.bb-bso')!.innerHTML = `<div><span>B</span>${dots(g.balls, 3, 'b')}</div><div><span>S</span>${dots(g.strikes, 2, 's')}</div><div><span>O</span>${dots(g.outs, 2, 'o')}</div>`;
    this.ui.querySelectorAll<HTMLElement>('.bb-bases .rd').forEach((el) => el.classList.remove('show'));
    const bases = this.ui.querySelectorAll<HTMLElement>('.bb-bases i:not(.hm)');
    bases.forEach((el) => {
      const i = el.classList.contains('b1') ? 0 : el.classList.contains('b2') ? 1 : 2;
      el.classList.toggle('on', g.bases[i]);
    });
    // 固有技の残り回数（お互いに見える）
    // 打者の固有技は、投げるまで相手チームには減って見えない
    const sk = (slot: number, kind: 'pitch' | 'bat') => {
      const left = kind === 'bat' ? g.shownBatLeft(slot, this.myTeam) : g.skillsLeft(slot, kind);
      return `<span class="bb-dots">${Array.from({ length: BB.skillUses }, (_, i) => `<i class="${i < left ? 'on' : ''}"></i>`).join('')}</span>`;
    };
    this.ui.querySelector<HTMLElement>('.bb-matchup')!.innerHTML = g.finished
      ? ''
      : `<span>投 ${esc(g.pitcher.name)}（${esc(getCharacter(g.pitcher.charId).name)}）固有球${sk(g.pitcher.slot, 'pitch')}</span><span>打 ${esc(g.batter.name)}（${esc(getCharacter(g.batter.charId).name)}）固有${sk(g.batter.slot, 'bat')}</span>`;
    this.ui.querySelector<HTMLElement>('.bb-rep')!.innerHTML = g.finished ? '' : this.repHtml();
    const help = this.ui.querySelector<HTMLElement>('.bb-help')!;
    const helpHtml =
      role === 'bat'
        ? 'あなたが打つ番：画面を<b>指でなぞってバット</b>を球に合わせ、<b>指を離すと振る</b>（紫が当たる所・緑の丸が芯。黄色の丸は球の位置で、中の球の回転で球種が分かる）'
        : role === 'pitch'
          ? this.selecting
            ? '<b>球種</b>をタップ、またはスティックを倒して選ぶ（曲がる向きに並んでいます）'
            : 'スティックで<b>狙い</b>（投げ出す向き）を決めて <b>A</b> で投げる。点線の先に曲がって来る（<b>B</b> で球種を選び直す）'
          : this.myTeam < 0 || g.finished
            ? ''
            : this.watchBat
              ? `味方の<b>${esc(g.batter.name)}</b>が打っています（あなたの打席を待っています）`
              : `味方の<b>${esc(g.pitcher.name)}</b>が投げています（ピッチャーはイニングごとに交代）`;
    // 説明は出るたびに5秒だけ。同じ説明は1試合に2回まで（慣れたら邪魔にならないように）
    if (helpHtml !== this.helpHtml) {
      this.helpHtml = helpHtml;
      const n = (this.helpCount.get(helpHtml) ?? 0) + 1;
      this.helpCount.set(helpHtml, n);
      help.innerHTML = n <= 2 ? helpHtml : '';
      this.helpAt = this.time;
    }
    const pick = this.ui.querySelector<HTMLElement>('.bb-pick')!;
    pick.classList.toggle('show', picking);
    // 持ち球だけ出す。得意球には★
    const own = bbRep(g.pitcher.charId);
    pick.querySelectorAll<HTMLElement>('[data-pk]').forEach((b) => {
      const kind = b.dataset.pk as PitchKind;
      const has = own.pitches.includes(kind);
      b.style.display = has ? '' : 'none';
      b.classList.toggle('on', kind === g.choice && !g.choiceSkill);
      b.classList.toggle('fav', own.fav === kind);
      b.querySelector('b')!.textContent = `${own.fav === kind ? '★' : ''}${PITCH_NAMES[kind]}`;
      const sm = b.querySelector('small')!;
      const kmh = `${pitchKmh(g.speedOf(g.pitcher.charId, kind))} km/h`;
      if (sm.textContent !== kmh) sm.textContent = kmh;
    });
    pick.classList.toggle('lefty', bbHand(g.pitcher.charId).thr === 'L');
    {
      const sb = pick.querySelector<HTMLElement>('.bb-pick-skill')!;
      const left = g.skillsLeft(g.pitcher.slot, 'pitch');
      sb.querySelector('b')!.textContent = `固有球「${PITCH_SKILLS[own.ps].name}」`;
      sb.querySelector('small')!.textContent = left > 0 ? `残り${left}回` : '残り0回';
      sb.classList.toggle('on', g.choiceSkill);
      sb.classList.toggle('off', left <= 0 && !g.choiceSkill);
    }
    pick.querySelectorAll<HTMLElement>('[data-ray]').forEach((r) => {
      r.style.display = own.pitches.includes(r.dataset.ray as PitchKind) ? '' : 'none';
    });
    const aimingNow = role === 'pitch' && g.phase === 'aim' && !this.selecting;
    const pn = this.ui.querySelector<HTMLElement>('.bb-pname')!;
    pn.textContent = aimingNow ? (g.choiceSkill ? `固有球「${PITCH_SKILLS[own.ps].name}」` : PITCH_NAMES[g.choice]) : '';
    pn.classList.toggle('show', aimingNow);
    // 固有技のボタン
    const before = g.phase === 'ready' || g.phase === 'aim';
    const pBtn = this.ui.querySelector<HTMLElement>('.bb-pskill')!;
    const pLeft = g.skillsLeft(this.mySlot, 'pitch');
    pBtn.classList.toggle('show', role === 'pitch' && before);
    pBtn.classList.toggle('on', g.choiceSkill);
    pBtn.classList.toggle('off', !g.choiceSkill && pLeft <= 0);
    pBtn.innerHTML = `固有球「${PITCH_SKILLS[own.ps].name}」<em>${PITCH_SKILLS[own.ps].desc}</em><small>${g.choiceSkill ? '次の球で使う ✓' : pLeft > 0 ? `残り${pLeft}回・タップで使う` : '残り0回'}</small>`;
    pBtn.title = PITCH_SKILLS[own.ps].desc;
    const bBtn = this.ui.querySelector<HTMLElement>('.bb-bskill')!;
    const bsk = bbRep(g.batter.charId).bs;
    bBtn.classList.toggle('show', role === 'bat' && (before || (g.phase === 'pitch' && g.batSkill !== null)));
    bBtn.classList.toggle('on', g.batSkill !== null);
    bBtn.classList.toggle('off', g.batSkill === null && !g.canBatSkill(this.mySlot));
    bBtn.innerHTML = `固有「${BAT_SKILLS[bsk].name}」<em>${BAT_SKILLS[bsk].desc}</em><small>${g.batSkill ? '発動中 ✓' : g.skillsLeft(this.mySlot, 'bat') <= 0 ? '残り0回' : bsk === 'steal' && !g.canSteal ? '進める走者がいると使える' : `残り${g.skillsLeft(this.mySlot, 'bat')}回・タップで使う`}</small>`;
    // 打つ番：画面をなぞってバットを動かす（スティックとボタンは隠す）
    this.ui.querySelector<HTMLElement>('.bb-drag')!.classList.toggle('on', role === 'bat');
    this.hooks.setPad(role === 'pitch' && before ? (this.selecting ? 'select' : 'aim') : role === 'bat' ? 'bat' : 'wait');
  }

  /** 大型ビジョン：スコア・イニング・打者・カウント（ホームラン・得点のときは大きな文字） */
  private updateBoard(): void {
    const g = this.game;
    const col = (t: number) => '#' + TEAM_COLORS[this.teamColor(t)].toString(16).padStart(6, '0');
    const name = (t: number) => {
      const ps = g.teamPlayers(t);
      return ps.length <= 1 ? (ps[0]?.name ?? (t === 0 ? '先攻' : '後攻')) : t === 0 ? '先攻' : '後攻';
    };
    this.stadium.setBoard({
      inning: g.inning,
      half: g.half,
      teams: [name(0), name(1)],
      score: [g.score[0], g.score[1]],
      lines: [g.lines[0].slice(), g.lines[1].slice()],
      innings: g.setup.innings,
      batter: g.finished ? '' : `${g.batter.name}（${getCharacter(g.batter.charId).name}）`,
      pitcher: g.finished ? '' : `${g.pitcher.name}（${getCharacter(g.pitcher.charId).name}）`,
      balls: g.balls,
      strikes: g.strikes,
      outs: g.outs,
      ...this.boardNow(),
      colors: [col(0), col(1)],
    });
  }

  dispose(): void {
    window.removeEventListener('pointerdown', this.onSkipTap);
    document.body.classList.remove('bb-flying');
    window.clearTimeout(this.cutinTimer);
    this.portraitR?.dispose();
    this.portraitR?.forceContextLoss();
    this.portraitR = null;
    this.updateTossBat(null, 0);
    this.stadium.dispose();
    for (const m of this.models.values()) {
      this.scene.remove(m.model.root);
      m.model.dispose();
    }
    this.models.clear();
    for (const e of this.extras.values()) {
      this.scene.remove(e.model.root);
      e.model.dispose();
    }
    this.extras.clear();
    for (const sp of this.sparks) {
      this.scene.remove(sp.m);
      (sp.m.material as THREE.Material).dispose();
    }
    this.sparks = [];
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.ui.remove();
  }
}


function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
