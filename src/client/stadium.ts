// 野球の球場：空・街並み・芝（刈り模様）・内野の土・ベース・ファウルポール・フェンス（看板・距離・ホームランライン）・
// 段々のスタンドと観客（まとめて描く）・屋根・大型ビジョン・照明塔・ベンチ・バックネット。
// すべてこのゲームのオリジナルのデザイン（看板もゲームの中のお店・名前）。

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BASES } from '../shared/baseball';

/** 大型ビジョンに出す内容 */
export interface StadiumBoard {
  inning: number;
  half: number;
  teams: [string, string];
  score: [number, number];
  lines: [number[], number[]];
  innings: number;
  batter: string;
  pitcher: string;
  balls: number;
  strikes: number;
  outs: number;
  /** 大きく出す文字（「SCORE!」など）。なければ通常の表示 */
  big?: string;
  /**
   * 大きく出すときの見せ方。なし = 虹色の背景に文字
   * burst = 紺の背景に金色の光と紙吹雪、金色の文字（big）と下の帯（sub、帯の色は ribbon）。ホームラン・サヨナラ
   * hero = 決めた人の紹介（喜んだ顔・決まり方・名前・キャラ名。背景は勝ったチームの色）
   */
  bigStyle?: 'burst' | 'hero' | 'score';
  /** score：点が入る前と後の点数、切り替わりの進み具合（0〜1） */
  from?: [number, number];
  to?: [number, number];
  p?: number;
  sub?: string;
  ribbon?: string;
  hero?: { face: string; label: string; name: string; char: string; color: string };
  /** チームの色（ビジョンの名前の横） */
  colors: [string, string];
}

/** 球場の種類：day = 昼、night = ナイター、bay = 海沿いの夕方の球場（少し広い）、wall = 外野に高いレンガの壁がある球場 */
export type StadiumKind = 'day' | 'night' | 'bay' | 'wall';
/** 球場の英語の名前（大型ビジョンの上・試合前の紹介） */
export const STADIUM_EN: Record<StadiumKind, string> = {
  day: 'TOBASE STADIUM',
  night: 'TOBASE STADIUM',
  bay: 'TOBASE HARBOR STADIUM',
  wall: 'TOBASE CLOCK TOWER STADIUM',
};
/** 外野フェンスの高さ（m）。wall は高い壁 */
export function fenceHeight(kind: StadiumKind): number {
  return kind === 'wall' ? 5.2 : 3.2;
}

/** 球場ごとの空の色・霧・光（試合の画面と、選ぶ画面の小さな画像で同じにする） */
export function stadiumLighting(scene: THREE.Scene, kind: StadiumKind): void {
  if (kind === 'night') {
    scene.background = new THREE.Color(0x070c22);
    scene.fog = new THREE.Fog(0x0b1430, 200, 520);
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a3a30, 1.15));
    const sun = new THREE.DirectionalLight(0xf4f7ff, 2.0);
    sun.position.set(0, 70, 10);
    const fill = new THREE.DirectionalLight(0xe8eeff, 0.7);
    fill.position.set(20, 50, -40);
    scene.add(sun, fill);
    return;
  }
  if (kind === 'bay') {
    // 夕方：あたたかい色の光。空と海はオレンジから紫へ
    scene.background = new THREE.Color(0xf0a070);
    scene.fog = new THREE.Fog(0xf2b08a, 220, 600);
    scene.add(new THREE.HemisphereLight(0xffe6cc, 0x4a4660, 1.35));
    const sun = new THREE.DirectionalLight(0xffc08a, 1.7);
    sun.position.set(-40, 45, 60);
    const fill = new THREE.DirectionalLight(0xc8ccff, 0.45);
    fill.position.set(30, 40, -40);
    scene.add(sun, fill);
    return;
  }
  scene.background = new THREE.Color(0x9fd4ff);
  scene.fog = new THREE.Fog(0xcfe8ff, 200, 520);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x4a6040, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(-30, 60, -20);
  scene.add(sun);
}

const GRASS = 0x3f9a45;
const GRASS2 = 0x4caf50;
const DIRT = 0xc6925c;
const DIRT_DARK = 0xb5824e;

export class Stadium {
  private disposables: { dispose(): void }[] = [];
  private get night(): boolean {
    return this.kind === 'night';
  }
  /** 夕方・夜：照明に明かりがつく */
  private get lit(): boolean {
    return this.kind === 'night' || this.kind === 'bay';
  }
  private crowdBody: THREE.InstancedMesh | null = null;
  private crowdHead: THREE.InstancedMesh | null = null;
  private seats: { x: number; y: number; z: number; turn: number; phase: number; scale: number }[] = [];
  private cheerT = 0;
  private cheerPow = 0;
  private boardCtx: CanvasRenderingContext2D | null = null;
  private boardTex: THREE.CanvasTexture | null = null;
  private boardKey = '';
  /** 動かない物はいったんここに入れて、最後に材質ごとに1つにまとめる（描く回数を減らす） */
  private root = new THREE.Group();
  /** フェンスの区切りごとの面（看板・距離の数字を貼る） */
  private fenceFace: { from: number; to: number; cx: number; cz: number; nx: number; nz: number; rotY: number }[] = [];

  constructor(
    private scene: THREE.Scene,
    private fenceAt: (deg: number) => number,
    private foulDeg: number,
    /** 球場の種類（ナイターは夜空・星・明かりのついた街・光る照明塔） */
    private kind: StadiumKind = 'day',
  ) {
    this.buildSky();
    this.buildCity();
    this.buildGround();
    this.buildInfield();
    this.buildFence();
    this.buildStands();
    this.buildCrowd();
    this.buildVision();
    this.buildLights();
    this.buildDugouts();
    this.buildBackstop();
    this.bake();
    this.scene.add(this.root);
  }

  /** 動かない物を材質ごとに1つの形にまとめる */
  private bake(): void {
    this.root.updateMatrixWorld(true);
    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const olds = new Set<THREE.BufferGeometry>();
    const meshes: THREE.Mesh[] = [];
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh) return;
      meshes.push(o);
    });
    for (const m of meshes) {
      const mat = m.material as THREE.Material;
      const g = m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      if (!buckets.has(mat)) buckets.set(mat, []);
      buckets.get(mat)!.push(g);
      olds.add(m.geometry);
      m.removeFromParent();
    }
    for (const g of olds) g.dispose();
    this.disposables = this.disposables.filter((d) => !(d instanceof THREE.BufferGeometry) || !olds.has(d));
    // 空になったグループを外す
    for (const c of [...this.root.children]) if (c instanceof THREE.Group && c.children.length === 0) c.removeFromParent();
    for (const [mat, list] of buckets) {
      const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (list.length > 1) for (const g of list) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      if ((mat as THREE.MeshBasicMaterial).depthWrite === false) mesh.renderOrder = -10;
      this.disposables.push(merged);
      this.root.add(mesh);
    }
  }

  // ---------------------------------------------------------------- 共通
  private matCache = new Map<string, THREE.MeshLambertMaterial>();
  /** 同じ色の材質は使い回す（まとめて描けるように） */
  private mat(color: number, both = false): THREE.MeshLambertMaterial {
    const key = `${color}:${both}`;
    let m = this.matCache.get(key);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color, side: both ? THREE.DoubleSide : THREE.FrontSide });
      this.disposables.push(m);
      this.matCache.set(key, m);
    }
    return m;
  }
  private add<T extends THREE.Object3D>(o: T): T {
    this.root.add(o);
    if (o instanceof THREE.Mesh) this.disposables.push(o.geometry);
    return o;
  }
  /** 地面に寝かせた形（x, z の平面。y = 高さ） */
  private flat(shape: THREE.Shape | THREE.BufferGeometry, color: number | THREE.Material, y: number): THREE.Mesh {
    const geo = shape instanceof THREE.Shape ? new THREE.ShapeGeometry(shape, 48) : shape;
    // 寝かせると裏向きになる形があるので両面にする
    if (color instanceof THREE.Material) color.side = THREE.DoubleSide;
    const m = this.add(new THREE.Mesh(geo, color instanceof THREE.Material ? color : this.mat(color, true)));
    m.rotation.x = Math.PI / 2;
    m.position.y = y;
    return m;
  }
  /** ホームから見た角度（度。+z が 0、x のプラス（3塁側）がプラス）と距離の位置 */
  private polar(deg: number, r: number): [number, number] {
    const a = (deg * Math.PI) / 180;
    return [Math.sin(a) * r, Math.cos(a) * r];
  }
  private canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return [c, c.getContext('2d')!];
  }
  private tex(c: HTMLCanvasElement): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.disposables.push(t);
    return t;
  }

  // ---------------------------------------------------------------- 空・雲・街並み
  private buildSky(): void {
    const [c, g] = this.canvas(4, 256);
    const grd = g.createLinearGradient(0, 0, 0, 256);
    if (this.kind === 'bay') {
      // 夕焼け：上は紫、地平線の近くはオレンジ
      grd.addColorStop(0, '#2c2a6a');
      grd.addColorStop(0.4, '#7a4c9c');
      grd.addColorStop(0.62, '#e2708a');
      grd.addColorStop(0.78, '#ff9e5e');
      grd.addColorStop(1, '#ffd49a');
    } else if (this.night) {
      grd.addColorStop(0, '#02061a');
      grd.addColorStop(0.55, '#0a1438');
      grd.addColorStop(0.75, '#1a2a5a');
      grd.addColorStop(1, '#2a3a6a');
    } else {
      grd.addColorStop(0, '#2f7fd8');
      grd.addColorStop(0.55, '#7cc0f5');
      grd.addColorStop(0.72, '#cdeaff');
      grd.addColorStop(1, '#e8f6ff');
    }
    g.fillStyle = grd;
    g.fillRect(0, 0, 4, 256);
    const sky = this.add(new THREE.Mesh(new THREE.SphereGeometry(560, 32, 16), new THREE.MeshBasicMaterial({ map: this.tex(c), side: THREE.BackSide, fog: false, depthWrite: false })));
    this.disposables.push(sky.material as THREE.Material);
    if (this.night) {
      // 星（空の上のほうに散らす）
      const rs = mulberry(5);
      const pts: number[] = [];
      for (let i = 0; i < 420; i++) {
        const a = rs() * Math.PI * 2;
        const el = 0.12 + rs() * 1.3;
        pts.push(Math.cos(el) * Math.sin(a) * 520, Math.sin(el) * 520, Math.cos(el) * Math.cos(a) * 520);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const pm = new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 });
      this.disposables.push(geo, pm);
      this.root.add(new THREE.Points(geo, pm));
      return;
    }
    if (this.kind === 'bay') this.buildSunset();
    // 雲（白い丸をいくつか重ねる。夕方は夕日の色）
    const cloudMat = new THREE.MeshBasicMaterial({ color: this.kind === 'bay' ? 0xffc2a8 : 0xffffff, fog: false, transparent: true, opacity: this.kind === 'bay' ? 0.8 : 0.92 });
    this.disposables.push(cloudMat);
    const puff = new THREE.SphereGeometry(1, 12, 8);
    this.disposables.push(puff);
    const rnd = mulberry(7);
    for (let i = 0; i < 14; i++) {
      const [x, z] = this.polar(-100 + i * 15 + rnd() * 8, 380 + rnd() * 90);
      const y = 70 + rnd() * 60;
      for (let k = 0; k < 4; k++) {
        const m = new THREE.Mesh(puff, cloudMat);
        const s = 14 + rnd() * 16;
        m.scale.set(s * 1.6, s * 0.55, s);
        m.position.set(x + (k - 1.5) * s * 1.2, y + rnd() * 6, z + rnd() * 10);
        this.root.add(m);
      }
    }
  }
  private buildCity(): void {
    if (this.kind === 'bay') return this.buildHarbor();
    if (this.kind === 'wall') return this.buildOldTown();
    // ビルの窓（縦横に並んだ明るい四角）
    const [c, g] = this.canvas(64, 128);
    const rw = mulberry(13);
    g.fillStyle = this.night ? '#000000' : '#ffffff';
    g.fillRect(0, 0, 64, 128);
    for (let y = 6; y < 128; y += 12)
      for (let x = 5; x < 64; x += 11) {
        // 夜は、明かりのついた窓とついていない窓がまざる
        g.fillStyle = this.night ? (rw() < 0.55 ? (rw() < 0.8 ? '#ffd88a' : '#bfe4ff') : '#000000') : '#c9d6e6';
        g.fillRect(x, y, 6, 7);
      }
    const win = this.tex(c);
    const cols = this.night ? [0x2a3348, 0x313b52, 0x252d40, 0x363f58] : [0x9aaac2, 0xa9b6cb, 0x8c9cb6, 0xb3bfd2];
    const mats = cols.map((col) => {
      // 夜は窓の明かりを光らせる（明かりの絵を、光る色として使う）
      const m = this.night ? new THREE.MeshLambertMaterial({ color: col, emissive: 0xffffff, emissiveMap: win }) : new THREE.MeshLambertMaterial({ color: col, map: win });
      this.disposables.push(m);
      return m;
    });
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.disposables.push(box);
    const rnd = mulberry(31);
    for (let i = 0; i < 70; i++) {
      const deg = -130 + i * 3.8 + rnd() * 2;
      const [x, z] = this.polar(deg, 230 + rnd() * 80);
      const h = 18 + rnd() * 55;
      const w = 12 + rnd() * 16;
      const m = new THREE.Mesh(box, mats[i % mats.length]);
      m.scale.set(w, h, w);
      m.position.set(x, h / 2 - 2, z);
      m.rotation.y = rnd() * Math.PI;
      this.root.add(m);
    }
  }

  /** レンガ（壁・スタンドの下） */
  private brickM: THREE.MeshLambertMaterial | null = null;
  private brickMat(): THREE.MeshLambertMaterial {
    if (this.brickM) return this.brickM;
    const [c, g] = this.canvas(128, 64);
    g.fillStyle = '#d8cfc2';
    g.fillRect(0, 0, 128, 64);
    const rb = mulberry(41);
    const cols = ['#9a4a36', '#a8553e', '#8c4231', '#b0614a', '#94503c'];
    for (let row = 0; row < 8; row++) {
      const off = row % 2 ? 8 : 0;
      for (let x = -16 + off; x < 128; x += 16) {
        g.fillStyle = cols[Math.floor(rb() * cols.length)];
        g.fillRect(x + 1, row * 8 + 1, 14, 6);
      }
    }
    const t = this.tex(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1.2, 0.8);
    this.brickM = new THREE.MeshLambertMaterial({ map: t });
    this.disposables.push(this.brickM);
    return this.brickM;
  }

  /** 夕日（センターの少し左、地平線の近く）と、そのまわりの光 */
  private buildSunset(): void {
    const [c, g] = this.canvas(256, 256);
    const rg = g.createRadialGradient(128, 128, 10, 128, 128, 128);
    rg.addColorStop(0, 'rgba(255,250,220,1)');
    rg.addColorStop(0.18, 'rgba(255,214,140,1)');
    rg.addColorStop(0.3, 'rgba(255,170,100,0.55)');
    rg.addColorStop(1, 'rgba(255,140,90,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 256, 256);
    const m = new THREE.SpriteMaterial({ map: this.tex(c), fog: false, depthWrite: false, transparent: true });
    this.disposables.push(m);
    const sp = new THREE.Sprite(m);
    const [x, z] = this.polar(-18, 520);
    sp.position.set(x, 34, z);
    sp.scale.set(150, 150, 1);
    sp.renderOrder = -9;
    this.root.add(sp);
  }

  /** 海（外野スタンドの向こう）と、夕日が海に映る光の道。スタンドの後ろは海沿いの遊歩道 */
  private buildSea(): void {
    const a0 = Math.PI / 2 - 1.5;
    this.flat(new THREE.RingGeometry(128, 150, 64, 1, a0, 3.0), 0xb89a74, 0.1);
    const [c, g] = this.canvas(256, 256);
    g.fillStyle = '#2c5f8a';
    g.fillRect(0, 0, 256, 256);
    const rw = mulberry(23);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = rw() < 0.5 ? 'rgba(255,190,150,0.35)' : 'rgba(150,200,240,0.25)';
      g.fillRect(rw() * 256, rw() * 256, 6 + rw() * 14, 1.5);
    }
    const t = this.tex(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(14, 14);
    const seaMat = new THREE.MeshLambertMaterial({ map: t });
    this.disposables.push(seaMat);
    // 芝の地面と重ならないよう少し上に
    const sea = this.flat(new THREE.RingGeometry(150, 560, 96, 1, a0, 3.0), seaMat, 0.12);
    sea.renderOrder = 1;
    // 岸の石垣
    for (let deg = -84; deg < 84; deg += 4) {
      const [x, z] = this.polar(deg + 2, 150);
      const [xa, za] = this.polar(deg, 150);
      const [xb, zb] = this.polar(deg + 4, 150);
      const w = this.add(new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(xb - xa, zb - za) + 0.2, 1.4, 1.2), this.mat(0x8a8478)));
      w.position.set(x, 0.3, z);
      w.rotation.y = -Math.atan2(zb - za, xb - xa);
    }
    // 夕日が海に映る光の道
    const [sc, sg] = this.canvas(64, 256);
    const lg = sg.createLinearGradient(0, 0, 0, 256);
    lg.addColorStop(0, 'rgba(255,230,170,0.9)');
    lg.addColorStop(1, 'rgba(255,170,110,0)');
    sg.fillStyle = lg;
    for (let y = 0; y < 256; y += 6) {
      const w = 64 * (1 - y / 300) * (0.6 + 0.4 * Math.sin(y * 1.7));
      sg.fillRect(32 - w / 2, y, w, 3);
    }
    const glint = new THREE.MeshBasicMaterial({ map: this.tex(sc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.disposables.push(glint);
    const road = this.add(new THREE.Mesh(new THREE.PlaneGeometry(46, 330), glint));
    const [rx, rz] = this.polar(-18, 340);
    road.position.set(rx, 0.2, rz);
    road.rotation.x = -Math.PI / 2;
    road.rotation.z = (-18 * Math.PI) / 180;
  }

  /** 海の向こう：港のクレーン・コンテナ・灯台・船・大きな橋・対岸の街の明かり */
  private buildHarbor(): void {
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.disposables.push(box);
    const put = (mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) => {
      const m = new THREE.Mesh(box, mat);
      m.scale.set(sx, sy, sz);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      this.root.add(m);
      return m;
    };
    // 港（1塁側の奥）：岸壁・コンテナ・クレーン
    const [px, pz] = this.polar(-62, 250);
    put(this.mat(0x8f8a84), px, 0.6, pz, 120, 1.6, 60, (62 * Math.PI) / 180);
    const cont = [0xd8452f, 0x2f6fd8, 0xf0b43a, 0x2fa86a, 0xe0e0e0].map((c) => this.mat(c));
    const rc = mulberry(57);
    for (let i = 0; i < 26; i++) {
      const [cx, cz] = this.polar(-74 + (i % 13) * 2, 232 + Math.floor(i / 13) * 14 + rc() * 4);
      put(cont[i % cont.length], cx, 2.6 + Math.floor(rc() * 2) * 2.6, cz, 6, 2.5, 2.5, (62 * Math.PI) / 180);
    }
    const red = this.mat(0xd8452f);
    const white = this.mat(0xf0f0f0);
    for (const deg of [-56, -48, -40]) {
      const [cx, cz] = this.polar(deg, 262);
      const ry = (deg * Math.PI) / 180;
      const f = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
      const side = new THREE.Vector3(f.z, 0, -f.x);
      for (const s2 of [-1, 1]) for (const s3 of [-1, 1]) put(s3 > 0 ? red : white, cx + side.x * s2 * 6 + f.x * s3 * 5, 14, cz + side.z * s2 * 6 + f.z * s3 * 5, 1.2, 28, 1.2);
      put(red, cx, 29, cz, 14, 2.4, 12, ry);
      // 腕（海のほうへ長く出る）
      put(white, cx - f.x * 18, 31, cz - f.z * 18, 3, 2, 50, ry);
    }
    // 灯台（3塁側の小さな島）
    const [lx, lz] = this.polar(46, 230);
    this.flat(new THREE.CircleGeometry(14, 24), 0x8a8478, 0.03).position.set(lx, 0.03, lz);
    for (let k = 0; k < 6; k++) {
      const seg = this.add(new THREE.Mesh(new THREE.CylinderGeometry(3.2 - k * 0.25, 3.4 - k * 0.25, 5, 16), k % 2 ? red : white));
      seg.position.set(lx, 2.5 + k * 5, lz);
    }
    const lamp = this.add(new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff2b0, fog: false })));
    this.disposables.push(lamp.material as THREE.Material);
    lamp.position.set(lx, 32.5, lz);
    // 船
    const hull = this.mat(0x2a3a5a);
    for (const [deg, r, w] of [[-8, 330, 26], [22, 380, 34], [-30, 300, 18], [8, 450, 40]] as const) {
      const [sx, sz] = this.polar(deg, r);
      const ry = ((deg + 80) * Math.PI) / 180;
      put(hull, sx, 1.2, sz, w, 3, w * 0.22, ry);
      put(white, sx, 4.2, sz, w * 0.3, 3, w * 0.18, ry);
    }
    // 大きな橋（遠く、左右にのびる）
    const steel = this.mat(0x6a5a78);
    const bz = 500;
    put(steel, 0, 16, bz, 700, 2.5, 8);
    for (const x of [-180, 180]) {
      put(steel, x, 38, bz, 6, 76, 6);
    }
    const cable = new THREE.LineBasicMaterial({ color: 0x8a7a98 });
    this.disposables.push(cable);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const x = -350 + i * 17.5;
      const u = Math.abs(x) <= 180 ? 1 - (1 - Math.abs(x) / 180) * 0.82 : 1 - (Math.abs(x) - 180) / 170;
      pts.push(new THREE.Vector3(x, 17 + u * 58, bz));
    }
    const cg = new THREE.BufferGeometry().setFromPoints(pts);
    this.disposables.push(cg);
    this.root.add(new THREE.Line(cg, cable));
    // 対岸の街（夕暮れで窓に明かり）
    const [c, g] = this.canvas(64, 128);
    const rw = mulberry(13);
    g.fillStyle = '#000000';
    g.fillRect(0, 0, 64, 128);
    for (let y = 6; y < 128; y += 12)
      for (let x = 5; x < 64; x += 11) {
        g.fillStyle = rw() < 0.45 ? '#ffd08a' : '#000000';
        g.fillRect(x, y, 6, 7);
      }
    const win = this.tex(c);
    const mats = [0x5a4a6a, 0x6a5878, 0x4c4060].map((col) => {
      const m = new THREE.MeshLambertMaterial({ color: col, emissive: 0xffffff, emissiveMap: win, emissiveIntensity: 0.7 });
      this.disposables.push(m);
      return m;
    });
    const rb = mulberry(31);
    for (let i = 0; i < 46; i++) {
      const deg = -40 + i * 2.2 + rb() * 1.5;
      const [x, z] = this.polar(deg, 540 + rb() * 30);
      const h = 14 + rb() * 40;
      const w = 10 + rb() * 14;
      put(mats[i % mats.length], x, h / 2 - 2, z, w, h, w, rb() * Math.PI);
    }
    // 内野の後ろ（陸側）の街並み（低め）
    const land = [0xc7a58a, 0xb8967e, 0xd4b89a].map((c) => this.mat(c));
    for (let i = 0; i < 30; i++) {
      const deg = 110 + i * 4.6 + rb() * 2;
      const [x, z] = this.polar(deg, 200 + rb() * 60);
      const h = 10 + rb() * 22;
      put(land[i % land.length], x, h / 2 - 2, z, 12 + rb() * 10, h, 12 + rb() * 10, rb() * Math.PI);
    }
  }

  /** レンガの古い街：低いレンガの建物、センターの奥に時計台、給水塔、木 */
  private buildOldTown(): void {
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.disposables.push(box);
    const [c, g] = this.canvas(64, 128);
    const rw = mulberry(17);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 64, 128);
    for (let y = 8; y < 128; y += 16)
      for (let x = 6; x < 64; x += 14) {
        g.fillStyle = rw() < 0.85 ? '#2c3a4a' : '#e8d9a0';
        g.fillRect(x, y, 7, 10);
        g.fillStyle = '#f2ece0';
        g.fillRect(x - 1, y + 10, 9, 2);
      }
    const win = this.tex(c);
    const mats = [0xa0503c, 0x8c4433, 0xb46a50, 0x7c3f30, 0xc0a888].map((col) => {
      const m = new THREE.MeshLambertMaterial({ color: col, map: win });
      this.disposables.push(m);
      return m;
    });
    const rnd = mulberry(31);
    for (let i = 0; i < 80; i++) {
      const deg = -135 + i * 3.4 + rnd() * 2;
      const [x, z] = this.polar(deg, 190 + rnd() * 90);
      const h = 10 + rnd() * 22;
      const w = 12 + rnd() * 14;
      const m = new THREE.Mesh(box, mats[i % mats.length]);
      m.scale.set(w, h, w);
      m.position.set(x, h / 2 - 2, z);
      m.rotation.y = rnd() * Math.PI;
      this.root.add(m);
      // ところどころ屋上に給水塔
      if (i % 9 === 4) {
        const tank = this.add(new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 4, 12), this.mat(0x7a5a3c)));
        tank.position.set(x, h - 2 + 4.5, z);
        const cap = this.add(new THREE.Mesh(new THREE.ConeGeometry(2.8, 2, 12), this.mat(0x4a3a2c)));
        cap.position.set(x, h - 2 + 7.5, z);
        for (const [dx, dz] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) {
          const leg = this.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.5, 0.3), this.mat(0x3a3a3a)));
          leg.position.set(x + dx, h - 2 + 1.25, z + dz);
        }
      }
    }
    // 時計台（センターの右の奥）
    const [tx, tz] = this.polar(16, 205);
    // 塔（レンガの模様が伸びないよう、短い箱を積む）
    for (let k = 0; k < 7; k++) {
      const seg = this.add(new THREE.Mesh(new THREE.BoxGeometry(12, 8, 12), this.brickMat()));
      seg.position.set(tx, -2 + 4 + k * 8, tz);
    }
    const roof = this.add(new THREE.Mesh(new THREE.ConeGeometry(10.5, 16, 4), this.mat(0x4f8f7a)));
    roof.position.set(tx, 62, tz);
    roof.rotation.y = Math.PI / 4;
    // 時計の文字盤：金の縁・クリーム色の盤・数字（12・3・6・9）と目盛り・太い針。4つの面すべてに付ける
    const [cc, cg] = this.canvas(256, 256);
    cg.fillStyle = '#c9a23a';
    cg.beginPath();
    cg.arc(128, 128, 126, 0, Math.PI * 2);
    cg.fill();
    cg.fillStyle = '#6a4a1a';
    cg.beginPath();
    cg.arc(128, 128, 114, 0, Math.PI * 2);
    cg.fill();
    cg.fillStyle = '#fbf6e8';
    cg.beginPath();
    cg.arc(128, 128, 108, 0, Math.PI * 2);
    cg.fill();
    cg.fillStyle = '#1e1e24';
    for (let k = 0; k < 60; k++) {
      const a = (k / 60) * Math.PI * 2;
      const big = k % 5 === 0;
      cg.save();
      cg.translate(128 + Math.sin(a) * 98, 128 - Math.cos(a) * 98);
      cg.rotate(a);
      cg.fillRect(big ? -4 : -1.5, big ? -9 : -4, big ? 8 : 3, big ? 18 : 8);
      cg.restore();
    }
    cg.font = 'bold 40px serif';
    cg.textAlign = 'center';
    cg.textBaseline = 'middle';
    for (const [n, a] of [['12', 0], ['3', 90], ['6', 180], ['9', 270]] as const) {
      const r = (a * Math.PI) / 180;
      cg.fillText(n, 128 + Math.sin(r) * 70, 130 - Math.cos(r) * 70);
    }
    // 針（10時10分）
    const hand = (deg: number, len: number, w: number) => {
      cg.save();
      cg.translate(128, 128);
      cg.rotate((deg * Math.PI) / 180);
      cg.beginPath();
      cg.moveTo(-w / 2, 12);
      cg.lineTo(w / 2, 12);
      cg.lineTo(w / 4, -len);
      cg.lineTo(0, -len - 10);
      cg.lineTo(-w / 4, -len);
      cg.closePath();
      cg.fill();
      cg.restore();
    };
    hand(305, 50, 14);
    hand(60, 82, 9);
    cg.fillStyle = '#c9a23a';
    cg.beginPath();
    cg.arc(128, 128, 9, 0, Math.PI * 2);
    cg.fill();
    const fm = new THREE.MeshBasicMaterial({ map: this.tex(cc), transparent: true });
    this.disposables.push(fm);
    // 時計の部屋（少し出っぱらせて、文字盤を大きく付ける）
    const room = this.add(new THREE.Mesh(new THREE.BoxGeometry(14, 14, 14), this.mat(0xe8e0d0)));
    room.position.set(tx, 38, tz);
    const band2 = this.add(new THREE.Mesh(new THREE.BoxGeometry(15, 1.2, 15), this.mat(0x4f8f7a)));
    band2.position.set(tx, 45.6, tz);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const face = this.add(new THREE.Mesh(new THREE.CircleGeometry(6.2, 40), fm));
      face.position.set(tx + Math.sin(a) * 7.05, 38, tz + Math.cos(a) * 7.05);
      face.rotation.y = a;
    }
    // 外野スタンドの後ろの木
    const leaf = this.mat(0x3f7a3a);
    const trunk = this.mat(0x6a4a30);
    const rt = mulberry(77);
    for (let i = 0; i < 34; i++) {
      const deg = -60 + i * 3.6 + rt() * 2;
      const [x, z] = this.polar(deg, this.fenceAt(Math.max(-this.foulDeg, Math.min(this.foulDeg, deg))) + 26 + rt() * 8);
      const tr = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 6, 6), trunk));
      tr.position.set(x, 3, z);
      const lf = this.add(new THREE.Mesh(new THREE.SphereGeometry(4 + rt() * 2, 8, 6), leaf));
      lf.position.set(x, 8 + rt() * 2, z);
    }
  }

  // ---------------------------------------------------------------- 芝・内野
  private buildGround(): void {
    // 芝のチェック模様（刈り模様）
    const [c, g] = this.canvas(64, 64);
    g.fillStyle = '#4caf50';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#43a047';
    g.fillRect(0, 0, 32, 32);
    g.fillRect(32, 32, 32, 32);
    const t = this.tex(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(36, 36);
    t.rotation = Math.PI / 4;
    t.magFilter = THREE.NearestFilter;
    const grassMat = new THREE.MeshLambertMaterial({ map: t });
    this.disposables.push(grassMat);
    this.flat(new THREE.CircleGeometry(150, 96), grassMat, 0);
    // 外側の地面（スタンドの下・街まで）
    this.flat(new THREE.RingGeometry(149, 560, 96), GRASS, -0.02);
    if (this.kind === 'bay') this.buildSea();
  }
  private buildInfield(): void {
    // 内野の土：ホームから両方のファウルラインに沿って、マウンドを中心にした弧まで
    const R = 20.5;
    const cz = 18;
    const shape = new THREE.Shape();
    shape.moveTo(0, -2.2);
    shape.lineTo(-20.6, 20.4);
    const a1 = Math.atan2(20.4 - cz, -20.6);
    const a2 = Math.atan2(20.4 - cz, 20.6);
    shape.absarc(0, cz, R, a1, a2, true);
    shape.lineTo(0, -2.2);
    this.flat(shape, DIRT, 0.01);
    // ファウルライン沿いの土の帯（ホームから外野まで少し）
    // 内野の芝（ダイヤモンドの内側）
    const g = new THREE.Shape();
    g.moveTo(0, 2.6);
    g.lineTo(-11.9, 14.16);
    g.lineTo(0, 25.7);
    g.lineTo(11.9, 14.16);
    g.closePath();
    this.flat(g, GRASS2, 0.015);
    // ベースのまわりとホームのまわりの土
    for (const [x, z] of [BASES[0], BASES[1], BASES[2]]) {
      const m = this.flat(new THREE.CircleGeometry(2.6, 28), DIRT, 0.02);
      m.position.x = x;
      m.position.z = z;
    }
    const home = this.flat(new THREE.CircleGeometry(4.2, 36), DIRT, 0.02);
    home.position.z = 0.2;
    // マウンド（少し盛り上がる）とプレート
    const mound = this.add(new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.9, 0.3, 36), this.mat(DIRT_DARK)));
    mound.position.set(0, 0.12, 18.1);
    const rubber = this.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 0.15), this.mat(0xffffff)));
    rubber.position.set(0, 0.3, 18.1);
    // ホームベース（五角形）とベース
    const plateShape = new THREE.Shape();
    plateShape.moveTo(-0.22, 0);
    plateShape.lineTo(0.22, 0);
    plateShape.lineTo(0.22, 0.22);
    plateShape.lineTo(0, 0.43);
    plateShape.lineTo(-0.22, 0.22);
    plateShape.closePath();
    const plate = this.flat(plateShape, 0xffffff, 0.035);
    plate.rotation.x = Math.PI / 2;
    plate.position.z = 0.43;
    plate.scale.y = -1;
    for (const [x, z] of [BASES[0], BASES[1], BASES[2]]) {
      const bag = this.add(new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.45), this.mat(0xffffff)));
      bag.position.set(x, 0.06, z);
      bag.rotation.y = Math.PI / 4;
    }
    // ファウルライン（フェンスまで）
    for (const side of [-1, 1]) {
      const len = this.fenceAt(this.foulDeg) + 1;
      const line = this.add(new THREE.Mesh(new THREE.PlaneGeometry(0.12, len), this.mat(0xffffff)));
      line.rotation.x = -Math.PI / 2;
      line.rotation.z = (side * Math.PI) / 4;
      const [x, z] = this.polar(side * 45, len / 2);
      line.position.set(x, 0.03, z);
    }
    // バッターボックスと、次の打者が待つ丸
    for (const side of [-1, 1]) {
      const g2 = new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.9, 1.8));
      const box = this.add(new THREE.LineSegments(g2, new THREE.LineBasicMaterial({ color: 0xffffff })));
      this.disposables.push(g2, box.material as THREE.Material);
      box.rotation.x = -Math.PI / 2;
      box.position.set(side * 0.85, 0.04, 0.2);
      const deck = this.flat(new THREE.RingGeometry(0.75, 0.9, 28), 0xffffff, 0.03);
      deck.position.set(side * 7, 0.03, -3);
    }
    // ファウルポール（黄色）
    for (const side of [-1, 1]) {
      const r = this.fenceAt(this.foulDeg);
      const [x, z] = this.polar(side * 45, r);
      const pole = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 22, 10), this.mat(0xffd23f)));
      pole.position.set(x, 11, z);
      const flag = this.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 8, 1.6), this.mat(0xffd23f)));
      flag.position.set(x - side * 0.9, 15, z + 0.9);
      flag.rotation.y = (side * Math.PI) / 4;
    }
  }

  // ---------------------------------------------------------------- フェンス・看板
  private buildFence(): void {
    const pad = this.mat(this.kind === 'bay' ? 0x1d3a5c : this.kind === 'wall' ? 0x1f4a33 : 0x1d4d3a);
    const top = this.mat(this.kind === 'bay' ? 0xff9a3c : 0xffd23f);
    const ads = [
      ['トバセ！', '#ff5a3c', '#ffffff'],
      ['TOBASE STADIUM', '#1f4fbf', '#ffd23f'],
      ['ガチャ屋 本日★5', '#a03cff', '#ffffff'],
      ['データセンター 24h', '#20262e', '#39ff88'],
      ['デリバリー最速便', '#2fbf71', '#ffffff'],
      ['24時間ジム', '#ff7a1a', '#1a1a1a'],
      ['ライブバー 3B', '#141018', '#ff4fa3'],
      ['ぶっとびドリンク', '#ffd23f', '#d42b2b'],
    ] as const;
    const adTex = ads.map(([text, bg, fg]) => {
      // 看板1枚（フェンス1区切り）の縦横比に合わせる
      const [c, g] = this.canvas(384, 128);
      g.fillStyle = bg;
      g.fillRect(0, 0, 384, 128);
      g.fillStyle = fg;
      g.font = 'bold 60px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 192, 68, 360);
      return this.tex(c);
    });
    const adMats = adTex.map((t) => {
      const m = new THREE.MeshBasicMaterial({ map: t });
      this.disposables.push(m);
      return m;
    });
    const step = 3;
    let n = 0;
    // 高い壁：下はふつうのフェンス（看板つき）、その上にレンガ。いちばん上に黄色い線
    const tall = fenceHeight(this.kind) > 3.3;
    const brick = tall ? this.brickMat() : null;
    for (let deg = -this.foulDeg; deg < this.foulDeg; deg += step) {
      const r0 = this.fenceAt(deg);
      const r1 = this.fenceAt(deg + step);
      const [x0, z0] = this.polar(deg, r0);
      const [x1, z1] = this.polar(deg + step, r1);
      const len = Math.hypot(x1 - x0, z1 - z0);
      const rotY = -Math.atan2(z1 - z0, x1 - x0);
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const seg = this.add(new THREE.Mesh(new THREE.BoxGeometry(len + 0.05, 3.2, 0.5), pad));
      seg.position.set(cx, 1.6, cz);
      seg.rotation.y = rotY;
      if (brick) {
        const H = fenceHeight(this.kind);
        const up = this.add(new THREE.Mesh(new THREE.BoxGeometry(len + 0.05, H - 3.2, 0.6), brick));
        up.position.set(cx, 3.2 + (H - 3.2) / 2, cz);
        up.rotation.y = rotY;
      }
      const line = this.add(new THREE.Mesh(new THREE.BoxGeometry(len + 0.05, 0.16, tall ? 0.66 : 0.56), top));
      line.position.set(cx, fenceHeight(this.kind) + 0.08, cz);
      line.rotation.y = rotY;
      // 看板：フェンスの面にそろえて、ホーム側の面に貼る
      const ad = this.add(new THREE.Mesh(new THREE.PlaneGeometry(len - 0.15, 1.5), adMats[n % adMats.length]));
      const nx = -Math.sin(rotY);
      const nz = -Math.cos(rotY);
      ad.position.set(cx + nx * 0.27, 1.45, cz + nz * 0.27);
      ad.rotation.y = rotY + Math.PI;
      this.fenceFace.push({ from: deg, to: deg + step, cx, cz, nx, nz, rotY });
      n++;
    }
    // 距離の表示（両翼・左中間・センター・右中間）
    for (const deg of [-45, -22, 0, 22, 45]) {
      const r = this.fenceAt(deg);
      const [c, g] = this.canvas(128, 64);
      g.fillStyle = '#ffffff';
      g.font = 'bold 52px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(Math.round(r)), 64, 34);
      const m = new THREE.MeshBasicMaterial({ map: this.tex(c), transparent: true });
      this.disposables.push(m);
      const d = deg === -45 ? -43.5 : deg === 45 ? 43.5 : deg + 1.5;
      const f = this.fenceFace.find((q) => d >= q.from && d < q.to) ?? this.fenceFace[0];
      const p = this.add(new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.9), m));
      p.position.set(f.cx + f.nx * (tall ? 0.32 : 0.28), tall ? 5 : 2.7, f.cz + f.nz * (tall ? 0.32 : 0.28));
      if (tall) p.scale.setScalar(1.6);
      p.rotation.y = f.rotY + Math.PI;
    }
  }

  // ---------------------------------------------------------------- スタンド・屋根
  /** 段々のスタンド：angle の範囲（度）に、radius(deg) から外へ tiers 段 */
  private tiers(from: number, to: number, radius: (deg: number) => number, tiers: number, base: number, colors: number[]): void {
    const step = 3;
    const concrete = this.kind === 'wall' ? this.brickMat() : this.mat(0x8d97a8);
    const seatMats = colors.map((c) => this.mat(c));
    const wallMats = colors.map((c) => this.mat(new THREE.Color(c).multiplyScalar(0.62).getHex()));
    for (let deg = from; deg < to; deg += step) {
      for (let k = 0; k < tiers; k++) {
        const r0 = radius(deg) + k * 5.5;
        const r1 = radius(deg + step) + k * 5.5;
        const [x0, z0] = this.polar(deg, r0 + 2.75);
        const [x1, z1] = this.polar(deg + step, r1 + 2.75);
        const len = Math.hypot(x1 - x0, z1 - z0);
        const h = base + k * 3;
        const blk = this.add(new THREE.Mesh(new THREE.BoxGeometry(len + 0.1, h, 5.5), k === 0 ? concrete : wallMats[k % wallMats.length]));
        blk.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
        blk.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
        // 座席の色の帯（段の上）
        const seat = this.add(new THREE.Mesh(new THREE.BoxGeometry(len + 0.1, 0.3, 5.3), seatMats[k % seatMats.length]));
        seat.position.set(blk.position.x, h + 0.15, blk.position.z);
        seat.rotation.y = blk.rotation.y;
        // 観客を座らせる所（各段に2列）
        for (let row = 0; row < 2; row++) {
          const rr = row === 0 ? 1.4 : 3.8;
          const cnt = Math.max(1, Math.floor(len / 1.35));
          for (let i = 0; i < cnt; i++) {
            const d = deg + ((i + 0.5) / cnt) * step;
            const [x, z] = this.polar(d, radius(d) + k * 5.5 + rr);
            this.seats.push({ x, y: h + 0.3, z, turn: Math.atan2(-x, -z), phase: (i * 7.3 + k * 3.1 + row) % (Math.PI * 2), scale: 0.9 + ((i * 13 + k) % 5) * 0.05 });
          }
        }
      }
    }
  }
  private buildStands(): void {
    // 座席の色：海の球場は青緑と白とオレンジ、レンガの球場は深い緑
    const of = this.kind === 'bay' ? [0x1f8a9a, 0x1f8a9a] : this.kind === 'wall' ? [0x2f6a46, 0x2f6a46, 0x8a2f2a] : [0x2f5fb0, 0x2f5fb0, 0xb84040];
    const inf = this.kind === 'bay' ? [0x22a0b0, 0x22a0b0, 0xf08a3c, 0xf2f2f2] : this.kind === 'wall' ? [0x2f7a4e, 0x2f7a4e, 0x2a5a3c, 0x2a5a3c] : [0x3a6fd0, 0x3a6fd0, 0xd24a4a, 0xd24a4a];
    const back = this.kind === 'bay' ? [0x22a0b0, 0xf08a3c] : this.kind === 'wall' ? [0x2f7a4e, 0x8a2f2a] : [0x3a6fd0, 0xd24a4a];
    // 外野スタンド（フェンスのすぐ後ろから。海の球場は海が見えるように2段、高い壁の球場は壁より上から）
    this.tiers(-this.foulDeg - 6, this.foulDeg + 6, (d) => this.fenceAt(Math.max(-this.foulDeg, Math.min(this.foulDeg, d))) * 1.0 + 2.5, this.kind === 'bay' ? 2 : 3, this.kind === 'wall' ? fenceHeight('wall') + 0.6 : 4.2, of);
    // 内野スタンド（ファウルグラウンドの外側）とバックネット裏
    for (const side of [-1, 1]) this.tiers(side < 0 ? -128 : 52, side < 0 ? -52 : 128, () => 31, 4, 1.5, inf);
    this.tiers(128, 232, () => 24, 4, 1.5, back);
    // 屋根（内野スタンドの上）と柱
    const roof = this.mat(this.kind === 'wall' ? 0x2f5a44 : this.kind === 'bay' ? 0xf4efe6 : 0xe8ecf2);
    const pillar = this.mat(this.kind === 'wall' ? 0x3a4a40 : 0x6f7a8c);
    for (let deg = 56; deg < 304; deg += 6) {
      const r = deg > 128 && deg < 232 ? 24 : 31;
      const [x0, z0] = this.polar(deg, r + 14);
      const [x1, z1] = this.polar(deg + 6, r + 14);
      const len = Math.hypot(x1 - x0, z1 - z0);
      const p = this.add(new THREE.Mesh(new THREE.BoxGeometry(len + 0.3, 0.4, 16), roof));
      p.position.set((x0 + x1) / 2, 19, (z0 + z1) / 2);
      p.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      if (deg % 18 === 2) {
        const [px, pz] = this.polar(deg, r + 21);
        const c = this.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 19, 0.6), pillar));
        c.position.set(px, 9.5, pz);
      }
    }
  }

  // ---------------------------------------------------------------- 観客（人の形。まとめて描く）
  private buildCrowd(): void {
    const n = this.seats.length;
    const bodyGeo = new THREE.CapsuleGeometry(0.32, 0.45, 2, 6);
    const headGeo = new THREE.SphereGeometry(0.26, 6, 4);
    this.disposables.push(bodyGeo, headGeo);
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const headMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.disposables.push(bodyMat, headMat);
    this.crowdBody = new THREE.InstancedMesh(bodyGeo, bodyMat, n);
    this.crowdHead = new THREE.InstancedMesh(headGeo, headMat, n);
    const shirts = [0xd8342c, 0xd8342c, 0x22418f, 0x22418f, 0xffffff, 0xffd23f, 0x4fd18b, 0xff7eb6, 0x4f9dff, 0x333a48];
    const skins = [0xf1c8a0, 0xe0b088, 0xc68e62, 0x8d5a3c, 0xf6d7bb];
    const col = new THREE.Color();
    this.seats.forEach((s, i) => {
      this.crowdBody!.setColorAt(i, col.setHex(shirts[(i * 7 + (i >> 3)) % shirts.length]));
      this.crowdHead!.setColorAt(i, col.setHex(skins[(i * 3 + (i >> 2)) % skins.length]));
    });
    this.crowdBody.frustumCulled = false;
    this.crowdHead.frustumCulled = false;
    this.scene.add(this.crowdBody, this.crowdHead);
    this.placeCrowd(0);
  }
  private tmp = new THREE.Object3D();
  private placeCrowd(time: number): void {
    if (!this.crowdBody || !this.crowdHead) return;
    const o = this.tmp;
    const cheer = this.cheerT > 0 ? Math.min(1, this.cheerT) * this.cheerPow : 0;
    this.seats.forEach((s, i) => {
      // 盛り上がると立ち上がって跳ねる
      const jump = cheer > 0 ? Math.abs(Math.sin(time * 9 + s.phase)) * 0.7 * cheer + 0.25 * cheer : 0;
      o.position.set(s.x, s.y + 0.55 * s.scale + jump, s.z);
      o.rotation.set(0, s.turn, 0);
      o.scale.setScalar(s.scale);
      o.updateMatrix();
      this.crowdBody!.setMatrixAt(i, o.matrix);
      o.position.y += 0.62 * s.scale;
      o.updateMatrix();
      this.crowdHead!.setMatrixAt(i, o.matrix);
    });
    this.crowdBody.instanceMatrix.needsUpdate = true;
    this.crowdHead.instanceMatrix.needsUpdate = true;
  }
  /** 観客を盛り上げる（power 0〜1。ホームラン = 1） */
  cheer(power: number): void {
    this.cheerT = 2.6;
    this.cheerPow = Math.max(this.cheerT > 0 ? this.cheerPow : 0, power);
  }

  // ---------------------------------------------------------------- 大型ビジョン・照明・ベンチ・バックネット
  private buildVision(): void {
    const z = this.fenceAt(0) + 26;
    const frame = this.add(new THREE.Mesh(new THREE.BoxGeometry(40, 17, 2), this.mat(0x1c2230)));
    frame.position.set(0, 26, z);
    for (const x of [-14, 14]) {
      const leg = this.add(new THREE.Mesh(new THREE.BoxGeometry(1.6, 20, 1.6), this.mat(0x4a5366)));
      leg.position.set(x, 9, z + 0.5);
    }
    const [c, g] = this.canvas(1024, 420);
    this.boardCtx = g;
    this.boardTex = this.tex(c);
    const m = new THREE.MeshBasicMaterial({ map: this.boardTex, fog: false });
    this.disposables.push(m);
    const screen = this.add(new THREE.Mesh(new THREE.PlaneGeometry(37, 15.2), m));
    screen.position.set(0, 26, z - 1.05);
    screen.rotation.y = Math.PI;
  }
  private boardImgs = new Map<string, HTMLImageElement>();
  /** ビジョンに描く画像（読みこみ中なら null。読みこめたら done を呼ぶ） */
  private boardImg(url: string, done: () => void): HTMLImageElement | null {
    let img = this.boardImgs.get(url);
    if (!img) {
      img = new Image();
      img.onload = done;
      img.src = url;
      this.boardImgs.set(url, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }
  /** ビジョン：金の放射（紺の背景・放射状の光・紙吹雪・金色の大きな文字・下の帯） */
  private drawBurst(g: CanvasRenderingContext2D, text: string, sub: string, ribbon: string): void {
    const W = 1024;
    const H = 420;
    g.fillStyle = '#0d1430';
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(W / 2, H / 2);
    for (let i = 0; i < 24; i++) {
      g.rotate(Math.PI / 12);
      g.fillStyle = i % 2 ? 'rgba(255,200,60,0.22)' : 'rgba(255,230,140,0.08)';
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(900, -120);
      g.lineTo(900, 120);
      g.fill();
    }
    g.restore();
    const rg = g.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, 420);
    rg.addColorStop(0, 'rgba(255,240,180,0.55)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, W, H);
    const conf = ['#ff5a8a', '#5ad8ff', '#ffd23f', '#8aff5a', '#ffffff'];
    for (let i = 0; i < 70; i++) {
      g.fillStyle = conf[i % 5];
      g.save();
      g.translate((i * 137) % W, (i * 89) % H);
      g.rotate(i);
      g.fillRect(-7, -3, 14, 6);
      g.restore();
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // 文字が長いときは小さくして、はみ出さないようにする
    let size = 190;
    g.font = `900 ${size}px sans-serif`;
    while (size > 90 && g.measureText(text).width > 900) {
      size -= 10;
      g.font = `900 ${size}px sans-serif`;
    }
    const y = sub ? 185 : 215;
    const gg = g.createLinearGradient(0, y - size / 2, 0, y + size / 2);
    gg.addColorStop(0, '#fff7c2');
    gg.addColorStop(0.5, '#ffd23f');
    gg.addColorStop(1, '#e08a00');
    g.lineJoin = 'round';
    g.lineWidth = 26;
    g.strokeStyle = '#3a1d00';
    g.strokeText(text, W / 2, y);
    g.fillStyle = gg;
    g.fillText(text, W / 2, y);
    if (sub) {
      g.font = '900 46px sans-serif';
      const w = Math.min(940, Math.max(500, g.measureText(sub).width + 90));
      g.fillStyle = ribbon;
      g.fillRect(W / 2 - w / 2, 312, w, 70);
      g.fillStyle = '#ffffff';
      g.fillText(sub, W / 2, 349, w - 40);
    }
  }
  /** ビジョン：点数が切り替わる（入ったほうの数字が下からせり上がり、金色に光る） */
  private drawScore(g: CanvasRenderingContext2D, b: StadiumBoard, from: [number, number], to: [number, number], p: number): void {
    const W = 1024;
    const H = 420;
    g.fillStyle = '#0d1430';
    g.fillRect(0, 0, W, H);
    // 放射の光（金の放射より控えめ）
    g.save();
    g.translate(W / 2, H / 2 + 20);
    for (let i = 0; i < 24; i++) {
      g.rotate(Math.PI / 12);
      g.fillStyle = i % 2 ? 'rgba(255,200,60,0.09)' : 'rgba(255,230,140,0.03)';
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(900, -120);
      g.lineTo(900, 120);
      g.fill();
    }
    g.restore();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffd23f';
    g.font = '900 40px sans-serif';
    g.fillText('SCORE', W / 2, 46);
    const xs = [290, 734];
    const cy = 215;
    const ease = 1 - (1 - p) * (1 - p) * (1 - p);
    for (let t = 0; t < 2; t++) {
      const x = xs[t];
      // チームの名前（色の帯）
      g.fillStyle = b.colors[t];
      g.fillRect(x - 190, 330, 380, 58);
      g.fillStyle = '#ffffff';
      g.font = 'bold 36px sans-serif';
      g.fillText(b.teams[t], x, 360, 350);
      // 数字の枠
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(x - 150, cy - 125, 300, 250);
      g.strokeStyle = 'rgba(255,255,255,0.18)';
      g.lineWidth = 4;
      g.strokeRect(x - 150, cy - 125, 300, 250);
      const changed = from[t] !== to[t];
      g.save();
      g.beginPath();
      g.rect(x - 150, cy - 125, 300, 250);
      g.clip();
      g.font = '900 210px sans-serif';
      g.lineJoin = 'round';
      const digit = (v: number, y: number, a: number, gold: boolean) => {
        g.globalAlpha = a;
        g.lineWidth = 18;
        g.strokeStyle = gold ? '#3a1d00' : '#000000';
        g.strokeText(String(v), x, y);
        if (gold) {
          const gg = g.createLinearGradient(0, y - 100, 0, y + 100);
          gg.addColorStop(0, '#fff7c2');
          gg.addColorStop(0.5, '#ffd23f');
          gg.addColorStop(1, '#e08a00');
          g.fillStyle = gg;
        } else g.fillStyle = '#ffffff';
        g.fillText(String(v), x, y);
        g.globalAlpha = 1;
      };
      if (!changed) digit(to[t], cy + 8, 1, false);
      else {
        // 前の数字は上へ抜け、新しい数字が下から入る
        if (ease < 1) digit(from[t], cy + 8 - ease * 250, 1 - ease, false);
        digit(to[t], cy + 8 + (1 - ease) * 250, Math.max(0.2, ease), true);
      }
      g.restore();
      if (changed && p >= 1) {
        // 入ったあとは枠を金色に
        g.strokeStyle = '#ffd23f';
        g.lineWidth = 8;
        g.strokeRect(x - 150, cy - 125, 300, 250);
      }
    }
    g.fillStyle = '#ffffff';
    g.font = '900 120px sans-serif';
    g.fillText('-', W / 2, cy);
  }
  /** ビジョン：決めた人の紹介（喜んだ顔・決まり方・名前・キャラ名） */
  private drawHero(g: CanvasRenderingContext2D, h: NonNullable<StadiumBoard['hero']>, img: HTMLImageElement | null): void {
    const W = 1024;
    const H = 420;
    g.fillStyle = h.color;
    g.fillRect(0, 0, W, H);
    // 右側を少し暗くして、斜めに分ける・縦じま
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.beginPath();
    g.moveTo(420, 0);
    g.lineTo(W, 0);
    g.lineTo(W, H);
    g.lineTo(300, H);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < 14; i++) g.fillRect(300 + i * 60, 0, 18, H);
    // 顔（金の丸い枠）
    g.save();
    g.beginPath();
    g.arc(200, 210, 160, 0, Math.PI * 2);
    g.fillStyle = '#ffd23f';
    g.fill();
    g.beginPath();
    g.arc(200, 210, 148, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#e9eef8';
    g.fillRect(40, 50, 320, 320);
    if (img) g.drawImage(img, 52, 62, 296, 296);
    g.restore();
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    // 決まり方（金の帯）
    g.font = '900 44px sans-serif';
    const lw = Math.min(600, g.measureText(h.label).width + 40);
    g.fillStyle = '#ffd23f';
    g.fillRect(400, 70, lw, 66);
    g.fillStyle = '#1a1a2e';
    g.fillText(h.label, 420, 104, lw - 40);
    // 名前とキャラ名
    let size = 120;
    g.font = `900 ${size}px sans-serif`;
    while (size > 60 && g.measureText(h.name).width > 590) {
      size -= 8;
      g.font = `900 ${size}px sans-serif`;
    }
    g.lineJoin = 'round';
    g.lineWidth = 14;
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.strokeText(h.name, 400, 225);
    g.fillStyle = '#ffffff';
    g.fillText(h.name, 400, 225);
    g.font = 'bold 40px sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillText(h.char, 404, 320, 590);
  }
  /** 大型ビジョンの表示を変える（変わったときだけ描き直す） */
  setBoard(b: StadiumBoard): void {
    // 顔の画像（長い文字列）は比べずに、長さだけで見分ける
    const key = JSON.stringify(b, (k, v) => (k === 'face' && typeof v === 'string' ? v.length : v));
    if (key === this.boardKey || !this.boardCtx || !this.boardTex) return;
    this.boardKey = key;
    const g = this.boardCtx;
    g.fillStyle = '#0a0e18';
    g.fillRect(0, 0, 1024, 420);
    if (b.big && b.bigStyle === 'burst') {
      this.drawBurst(g, b.big, b.sub ?? '', b.ribbon ?? '#c8102e');
      this.boardTex.needsUpdate = true;
      return;
    }
    if (b.bigStyle === 'score' && b.from && b.to) {
      this.drawScore(g, b, b.from, b.to, b.p ?? 1);
      this.boardTex.needsUpdate = true;
      return;
    }
    if (b.hero && b.bigStyle === 'hero') {
      // 顔の画像が読みこめていなければ、読みこめたときに描き直す
      const img = this.boardImg(b.hero.face, () => {
        this.boardKey = '';
        this.setBoard(b);
      });
      this.drawHero(g, b.hero, img);
      this.boardTex.needsUpdate = true;
      return;
    }
    if (b.big) {
      const grd = g.createLinearGradient(0, 0, 1024, 420);
      grd.addColorStop(0, '#ff3c6e');
      grd.addColorStop(0.5, '#ffd23f');
      grd.addColorStop(1, '#3cc8ff');
      g.fillStyle = grd;
      g.fillRect(0, 0, 1024, 420);
      g.fillStyle = '#ffffff';
      g.strokeStyle = '#1a1a2e';
      g.lineWidth = 12;
      g.font = 'bold 150px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.strokeText(b.big, 512, 215, 980);
      g.fillText(b.big, 512, 215, 980);
      this.boardTex.needsUpdate = true;
      return;
    }
    // 上：スタジアム名
    g.fillStyle = '#ffd23f';
    g.font = 'bold 34px sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(STADIUM_EN[this.kind], 28, 34, 960);
    // スコアの表（イニングごと）
    const n = Math.max(b.innings, b.lines[0].length, b.lines[1].length);
    const x0 = 260;
    const cw = Math.min(70, 560 / Math.max(1, n));
    g.font = 'bold 30px sans-serif';
    g.textAlign = 'center';
    g.fillStyle = '#9fb0c8';
    for (let i = 0; i < n; i++) g.fillText(String(i + 1), x0 + cw * (i + 0.5), 84);
    g.fillText('R', 900, 84);
    for (let t = 0; t < 2; t++) {
      const y = 140 + t * 64;
      g.fillStyle = b.colors[t];
      g.fillRect(28, y - 22, 14, 44);
      g.fillStyle = '#ffffff';
      g.textAlign = 'left';
      g.font = 'bold 34px sans-serif';
      g.fillText(b.teams[t], 54, y, 190);
      g.textAlign = 'center';
      for (let i = 0; i < n; i++) {
        // まだ入っていない回は空欄、攻撃が始まった回は 0 から
        const v = b.lines[t][i] ?? (i < b.inning - 1 || (i === b.inning - 1 && t <= b.half) ? 0 : undefined);
        g.fillStyle = b.inning - 1 === i && b.half === t ? '#ffd23f' : '#ffffff';
        g.fillText(v === undefined ? '' : String(v), x0 + cw * (i + 0.5), y);
      }
      g.fillStyle = '#ffd23f';
      g.font = 'bold 44px sans-serif';
      g.fillText(String(b.score[t]), 900, y);
      g.font = 'bold 34px sans-serif';
    }
    // 下：打者とカウント
    g.fillStyle = '#ffffff';
    g.textAlign = 'left';
    g.font = 'bold 36px sans-serif';
    g.fillText(`打者 ${b.batter}`, 28, 300, 560);
    g.fillStyle = '#c9d4e8';
    g.font = 'bold 30px sans-serif';
    g.fillText(`投手 ${b.pitcher}`, 28, 360, 560);
    const lamp = (label: string, n2: number, max: number, color: string, x: number) => {
      g.fillStyle = '#9fb0c8';
      g.font = 'bold 30px sans-serif';
      g.fillText(label, x, 330);
      for (let i = 0; i < max; i++) {
        g.beginPath();
        g.arc(x + 40 + i * 34, 330, 12, 0, Math.PI * 2);
        g.fillStyle = i < n2 ? color : '#2a3242';
        g.fill();
      }
    };
    lamp('B', b.balls, 3, '#4fd18b', 600);
    lamp('S', b.strikes, 2, '#ffd23f', 760);
    lamp('O', b.outs, 2, '#ff5a5a', 880);
    this.boardTex.needsUpdate = true;
  }
  private buildLights(): void {
    const steel = this.mat(0x6a7488);
    const lampMat = new THREE.MeshBasicMaterial({ color: this.lit ? 0xffffff : 0xfffbe6, fog: !this.lit });
    this.disposables.push(lampMat);
    let glowMat: THREE.SpriteMaterial | null = null;
    if (this.lit) {
      const [gc, gg] = this.canvas(128, 128);
      const rg = gg.createRadialGradient(64, 64, 4, 64, 64, 64);
      rg.addColorStop(0, 'rgba(255,252,230,0.95)');
      rg.addColorStop(0.25, 'rgba(255,245,210,0.45)');
      rg.addColorStop(1, 'rgba(255,240,200,0)');
      gg.fillStyle = rg;
      gg.fillRect(0, 0, 128, 128);
      glowMat = new THREE.SpriteMaterial({ map: this.tex(gc), blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true });
      this.disposables.push(glowMat);
    }
    for (const deg of [-70, -32, 32, 70, 150, 210]) {
      const r = deg > 100 && deg < 260 ? 54 : deg === -70 || deg === 70 ? 62 : this.fenceAt(deg) + 24;
      const [x, z] = this.polar(deg, r);
      const pole = this.add(new THREE.Mesh(new THREE.BoxGeometry(1.2, 44, 1.2), steel));
      pole.position.set(x, 22, z);
      const head = this.add(new THREE.Mesh(new THREE.BoxGeometry(9, 5.5, 0.8), steel));
      head.position.set(x, 45, z);
      head.lookAt(0, 30, 10);
      const face = this.add(new THREE.Mesh(new THREE.PlaneGeometry(8.4, 5), lampMat));
      face.position.copy(head.position);
      face.lookAt(0, 30, 10);
      face.position.addScaledVector(new THREE.Vector3(-x, 0, 10 - z).normalize(), 0.45);
      // ナイター：照明のまわりに光のにじみ
      if (this.lit && glowMat) {
        const sp = new THREE.Sprite(glowMat);
        sp.position.copy(face.position);
        sp.scale.set(this.night ? 34 : 24, this.night ? 26 : 18, 1);
        this.root.add(sp);
      }
    }
  }
  private buildDugouts(): void {
    for (const side of [-1, 1]) {
      // 1塁側（x のマイナス）・3塁側（プラス）。ファウルラインに沿って、ファウルグラウンドの外側に
      // ホームから13m、ファウルラインから8m外。半分地面に埋まった低い作り
      const [x, z] = [side * (13 * 0.7071 + 8 * 0.7071), 13 * 0.7071 - 8 * 0.7071];
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(8, 1.1, 2.4), this.mat(0x2a2f3a));
      body.position.y = 0.2;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.2, 2.8), this.mat(side < 0 ? 0xc8302b : 0x22418f));
      roof.position.y = 0.85;
      const bench = new THREE.Mesh(new THREE.BoxGeometry(7, 0.3, 0.6), this.mat(0x8a6a4a));
      bench.position.set(0, 0.15, -0.8);
      g.add(body, roof, bench);
      for (const m of [body, roof, bench]) this.disposables.push(m.geometry);
      g.position.set(x, 0, z);
      g.rotation.y = side < 0 ? (-3 * Math.PI) / 4 : -Math.PI / 4;
      this.root.add(g);
    }
  }
  private buildBackstop(): void {
    const wall = this.add(new THREE.Mesh(new THREE.BoxGeometry(34, 2, 0.5), this.mat(0x1d4d3a)));
    wall.position.set(0, 1, -21.5);
    const netMat = new THREE.MeshBasicMaterial({ color: 0x222831, transparent: true, opacity: 0.25, side: THREE.DoubleSide });
    this.disposables.push(netMat);
    const net = this.add(new THREE.Mesh(new THREE.PlaneGeometry(34, 9), netMat));
    net.position.set(0, 6.5, -21.7);
  }

  // ---------------------------------------------------------------- 毎フレーム
  update(dt: number, time: number): void {
    if (this.cheerT > 0) {
      this.cheerT -= dt;
      this.placeCrowd(time);
      if (this.cheerT <= 0) {
        this.cheerPow = 0;
        this.placeCrowd(time);
      }
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.crowdBody?.dispose();
    this.crowdHead?.dispose();
  }
}

/** 決まった順の乱数（毎回同じ球場になるように） */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
