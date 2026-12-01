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

const GRASS = 0x3f9a45;
const GRASS2 = 0x4caf50;
const DIRT = 0xc6925c;
const DIRT_DARK = 0xb5824e;

export class Stadium {
  private disposables: { dispose(): void }[] = [];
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
    /** ナイター（夜空・星・明かりのついた街・光る照明塔） */
    private night = false,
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
    if (this.night) {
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
    // 雲（白い丸をいくつか重ねる）
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, transparent: true, opacity: 0.92 });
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
    const pad = this.mat(0x1d4d3a);
    const top = this.mat(0xffd23f);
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
      const line = this.add(new THREE.Mesh(new THREE.BoxGeometry(len + 0.05, 0.16, 0.56), top));
      line.position.set(cx, 3.28, cz);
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
      p.position.set(f.cx + f.nx * 0.28, 2.7, f.cz + f.nz * 0.28);
      p.rotation.y = f.rotY + Math.PI;
    }
  }

  // ---------------------------------------------------------------- スタンド・屋根
  /** 段々のスタンド：angle の範囲（度）に、radius(deg) から外へ tiers 段 */
  private tiers(from: number, to: number, radius: (deg: number) => number, tiers: number, base: number, colors: number[]): void {
    const step = 3;
    const concrete = this.mat(0x8d97a8);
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
    // 外野スタンド（フェンスのすぐ後ろから3段）
    this.tiers(-this.foulDeg - 6, this.foulDeg + 6, (d) => this.fenceAt(Math.max(-this.foulDeg, Math.min(this.foulDeg, d))) * 1.0 + 2.5, 3, 4.2, [0x2f5fb0, 0x2f5fb0, 0xb84040]);
    // 内野スタンド（ファウルグラウンドの外側）とバックネット裏
    for (const side of [-1, 1]) this.tiers(side < 0 ? -128 : 52, side < 0 ? -52 : 128, () => 31, 4, 1.5, [0x3a6fd0, 0x3a6fd0, 0xd24a4a, 0xd24a4a]);
    this.tiers(128, 232, () => 24, 4, 1.5, [0x3a6fd0, 0xd24a4a]);
    // 屋根（内野スタンドの上）と柱
    const roof = this.mat(0xe8ecf2);
    const pillar = this.mat(0x6f7a8c);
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
    g.fillText('TOBASE STADIUM', 28, 34);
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
    const lampMat = new THREE.MeshBasicMaterial({ color: this.night ? 0xffffff : 0xfffbe6, fog: !this.night });
    this.disposables.push(lampMat);
    let glowMat: THREE.SpriteMaterial | null = null;
    if (this.night) {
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
      if (this.night && glowMat) {
        const sp = new THREE.Sprite(glowMat);
        sp.position.copy(face.position);
        sp.scale.set(34, 26, 1);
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
