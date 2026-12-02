// ステージの背景の動きと、試合の出来事（撃墜・大きな一撃）への反応。
// 当たり判定には関わらない見た目だけ。背景は足場より奥（z がマイナス）に置き、キャラより目立たない明るさにする。
// 画質「低」では、ずっと動く物（雨・粒など）は足さず、反応だけにする。

import * as THREE from 'three';
import { canvasTexture, type Kit } from './stageKit';

type React = 'ko' | 'big';

/** 粒をまとめて描く（1回で描ける）。spawn で飛ばし、gravity で落ちる。消えた粒は見えない所へ */
function burst(kit: Kit, max: number, size: number, opt: { map?: THREE.Texture; additive?: boolean; gravity?: number; opacity?: number } = {}) {
  const pos = new Float32Array(max * 3).fill(-9999);
  const col = new Float32Array(max * 3).fill(1);
  const vel = new Float32Array(max * 3);
  const life = new Float32Array(max);
  const geo = kit.track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = kit.track(
    new THREE.PointsMaterial({
      size,
      map: opt.map ?? kit.soft(),
      vertexColors: true,
      transparent: true,
      opacity: opt.opacity ?? 0.95,
      depthWrite: false,
      blending: opt.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }),
  );
  const pts = kit.add(new THREE.Points(geo, mat));
  pts.frustumCulled = false;
  let next = 0;
  let alive = 0;
  const g = opt.gravity ?? 0;
  const c = new THREE.Color();
  kit.anim((_t, dt) => {
    if (alive <= 0) return;
    alive = 0;
    for (let i = 0; i < max; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) {
        pos[i * 3 + 1] = -9999;
        continue;
      }
      alive++;
      vel[i * 3 + 1] -= g * dt;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
    }
    geo.getAttribute('position').needsUpdate = true;
  });
  return (x: number, y: number, z: number, vx: number, vy: number, vz: number, t: number, color = 0xffffff) => {
    const i = next;
    next = (next + 1) % max;
    pos.set([x, y, z], i * 3);
    vel.set([vx, vy, vz], i * 3);
    life[i] = t;
    c.setHex(color);
    col.set([c.r, c.g, c.b], i * 3);
    geo.getAttribute('color').needsUpdate = true;
    alive++;
  };
}

/** 背景の前に一瞬かかる色（光る・赤く染まる・グリッチ）。trigger(強さ, 秒) で光らせる */
function flash(kit: Kit, color: number, z: number, map?: THREE.Texture) {
  const mat = kit.track(new THREE.MeshBasicMaterial({ color, map, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  const me = kit.plane(260, 140, mat, kit.cx, kit.m.top + 4, z);
  me.renderOrder = -1;
  let t = 0;
  let dur = 1;
  let pow = 0;
  let pulse = 0;
  kit.anim((_tt, dt) => {
    if (t <= 0) return;
    t -= dt;
    const k = Math.max(0, t / dur);
    mat.opacity = pow * k * (pulse ? 0.55 + 0.45 * Math.sin((1 - k) * dur * pulse * Math.PI * 2) : 1);
    if (t <= 0) mat.opacity = 0;
  });
  return { mesh: me, trigger: (p: number, sec: number, pulses = 0) => ((pow = p), (t = dur = sec), (pulse = pulses)) };
}

/** 文字や形を描いた小さな画像（粒に使う） */
function glyph(text: string, color: string, font = 'bold 96px sans-serif'): THREE.Texture {
  return canvasTexture(128, 128, (g) => {
    g.fillStyle = color;
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 64, 70);
  });
}

export function addStageExtras(kit: Kit): void {
  const kind = kit.stage.theme.kind;
  const { cx, w, m, high } = kit;
  const top = m.top;
  const rnd = Math.random;
  const on = (f: (k: React, x: number, y: number) => void) => kit.onReact(f);

  switch (kind) {
    // ------------------------------------------------ そらの台地：島のはしから落ちる滝。撃墜で鳥がいっせいに飛び立つ
    case 'sky': {
      if (high) {
        const fall = kit.tex(32, 128, (g) => {
          g.clearRect(0, 0, 32, 128);
          for (let i = 0; i < 26; i++) {
            g.fillStyle = `rgba(${200 + Math.random() * 55},${230 + Math.random() * 25},255,${0.35 + Math.random() * 0.4})`;
            g.fillRect(Math.random() * 30, Math.random() * 128, 2 + Math.random() * 3, 18 + Math.random() * 30);
          }
        });
        fall.wrapS = fall.wrapT = THREE.RepeatWrapping;
        fall.repeat.set(1, 2);
        kit.scroll(fall, 0, 1.4);
        for (const x of [m.x1 + 1.2, m.x2 - 1.6]) {
          const me = kit.plane(1.3, 18, kit.basic(0xffffff, { map: fall, transparent: true, depthWrite: false }), x, top - 9.5, -1.6);
          me.renderOrder = -1;
        }
        kit.particles({ count: 30, x: [m.x1 - 1, m.x2 + 1], y: [top - 19, top - 16], z: [-2, -1], color: 0xffffff, size: 3, vy: 0.4, wobble: 0.6, opacity: 0.4 });
      }
      const birdTex = canvasTexture(128, 128, (g) => {
        g.strokeStyle = '#2a3550';
        g.lineWidth = 12;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(14, 50);
        g.quadraticCurveTo(40, 40, 64, 72);
        g.quadraticCurveTo(88, 40, 114, 50);
        g.stroke();
      });
      const bird = burst(kit, 40, 4.5, { map: birdTex });
      on((k) => {
        const n = k === 'ko' ? 16 : 6;
        for (let i = 0; i < n; i++) bird(cx - w * 0.6 + rnd() * w * 1.2, top + 1 + rnd() * 3, -10 - rnd() * 6, 3 + rnd() * 4, 3 + rnd() * 3, 0, 3.5, 0xffffff);
      });
      break;
    }
    // ------------------------------------------------ ガチャ会場：キラキラが舞う。撃墜で虹色の光の柱とカプセルがあふれる
    case 'gacha': {
      if (high) kit.particles({ count: 40, x: [cx - 30, cx + 30], y: [top - 2, top + 10], z: [-14, -9], color: [0xffffff, 0xffe066, 0xff9ad5], size: 1.4, vy: 0.6, wobble: 0.5, opacity: 0.6, additive: true });
      const rainbow = [0xff5a5a, 0xffd23f, 0x4fd18b, 0x4f9dff, 0xc77dff];
      const pillar = kit.beam(0xffffff, 40, 3, 0.0);
      pillar.rotation.x = Math.PI;
      pillar.position.set(cx, top - 2, -10);
      const pm = pillar.material as THREE.MeshBasicMaterial;
      let pt = 0;
      kit.anim((t, dt) => {
        if (pt <= 0) return;
        pt -= dt;
        pm.opacity = Math.max(0, Math.min(1, pt)) * 0.55;
        pm.color.setHex(rainbow[Math.floor(t * 8) % rainbow.length]);
      });
      const cap = burst(kit, 60, 2.6, { gravity: 14 });
      on((k, x) => {
        pillar.position.x = Math.max(cx - w / 2, Math.min(cx + w / 2, x));
        pt = k === 'ko' ? 2.2 : 0.8;
        const n = k === 'ko' ? 30 : 8;
        for (let i = 0; i < n; i++) cap(pillar.position.x + (rnd() - 0.5) * 2, top + 5, -9, (rnd() - 0.5) * 12, 6 + rnd() * 8, rnd() * 2, 2.4, rainbow[i % rainbow.length]);
      });
      break;
    }
    // ------------------------------------------------ タイムライン：「いいね」のハートがふわふわ上がる。撃墜でハートが大量に飛ぶ
    case 'timeline': {
      const heart = glyph('♥', '#ff4f7b', 'bold 110px sans-serif');
      if (high) kit.particles({ count: 16, x: [cx - 26, cx + 26], y: [top - 4, top + 10], z: [-12, -8], color: 0xffffff, size: 2.4, vy: 0.8, wobble: 0.4, opacity: 0.5, map: heart });
      const hearts = burst(kit, 70, 3, { map: heart, gravity: -2 });
      on((k, x, y) => {
        const n = k === 'ko' ? 40 : 10;
        for (let i = 0; i < n; i++) hearts(x + (rnd() - 0.5) * 6, Math.min(y, top + 7) + (rnd() - 0.5) * 3, -6 - rnd() * 3, (rnd() - 0.5) * 8, 2 + rnd() * 6, 0, 2.5, 0xffffff);
      });
      break;
    }
    // ------------------------------------------------ データセンター屋上：ドローンが横切る・遠くで稲光。撃墜で警告灯が赤く回る
    case 'rooftop': {
      if (high) {
        const drone = new THREE.Group();
        kit.box(1.6, 0.25, 1.6, kit.std(0x2a3040), 0, 0, 0, drone);
        const led = kit.box(0.25, 0.25, 0.25, kit.glow(0xff3b3b), 0, -0.2, 0.8, drone);
        for (const [dx, dz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) kit.box(0.9, 0.05, 0.15, kit.std(0x8a93a8), dx, 0.2, dz, drone);
        kit.add(drone);
        kit.anim((t) => {
          const u = ((t * 0.05) % 1) * 2 - 1;
          drone.position.set(cx + u * 60, top + 9 + Math.sin(t * 1.3) * 0.6, -16);
          led.visible = Math.sin(t * 6) > 0;
        });
        const sky = flash(kit, 0xdfe8ff, -60);
        let next = 8;
        kit.anim((t) => {
          if (t < next) return;
          next = t + 10 + Math.random() * 10;
          sky.trigger(0.35, 0.5, 3);
        });
      }
      const red = flash(kit, 0xff2020, -7);
      const beams = [kit.beam(0xff3030, 22, 3, 0), kit.beam(0xff3030, 22, 3, 0)];
      beams.forEach((b, i) => b.position.set(cx + (i ? 1 : -1) * (w / 2 - 1), top + 8, -6));
      let bt = 0;
      kit.anim((t, dt) => {
        if (bt <= 0) return;
        bt -= dt;
        beams.forEach((b, i) => {
          b.rotation.z = t * 5 + i * Math.PI;
          (b.material as THREE.MeshBasicMaterial).opacity = Math.min(1, bt) * 0.45;
        });
      });
      on((k) => {
        red.trigger(k === 'ko' ? 0.35 : 0.12, k === 'ko' ? 2.4 : 0.6, 3);
        if (k === 'ko') bt = 2.6;
      });
      break;
    }
    // ------------------------------------------------ 電脳空間：光の粒が流れる。撃墜で画面が一瞬グリッチ
    case 'cyber': {
      if (high) kit.particles({ count: 50, x: [cx - 40, cx + 40], y: [top - 4, top + 10], z: [-14, -8], color: [0x39ff88, 0x5ad8ff], size: 1.2, vx: 9, opacity: 0.7, additive: true });
      const scan = kit.tex(64, 64, (g) => {
        g.clearRect(0, 0, 64, 64);
        for (let y = 0; y < 64; y += 4) {
          g.fillStyle = Math.random() < 0.5 ? 'rgba(57,255,136,0.9)' : 'rgba(255,60,200,0.9)';
          g.fillRect(Math.random() * 40, y, 10 + Math.random() * 30, 2);
        }
      });
      scan.wrapS = scan.wrapT = THREE.RepeatWrapping;
      scan.repeat.set(8, 4);
      const gl = flash(kit, 0xffffff, -6, scan);
      kit.anim(() => {
        if ((gl.mesh.material as THREE.MeshBasicMaterial).opacity > 0) {
          scan.offset.set(Math.random(), Math.random());
          gl.mesh.position.x = cx + (Math.random() - 0.5) * 3;
        }
      });
      on((k) => gl.trigger(k === 'ko' ? 1 : 0.4, k === 'ko' ? 0.9 : 0.25));
      break;
    }
    // ------------------------------------------------ 深夜の金庫室：光の中にほこりが舞う。撃墜で警報ランプが回って赤く染まる
    case 'vault': {
      if (high) kit.particles({ count: 60, x: [cx - 18, cx + 18], y: [top - 1, top + 9], z: [-9, -3], color: 0xfff0c8, size: 0.6, wobble: 0.25, vy: 0.05, opacity: 0.55, additive: true });
      const red = flash(kit, 0xff1a1a, -6);
      const lamp = kit.beam(0xff3030, 30, 5, 0);
      lamp.position.set(cx, top + 10, -6);
      let lt = 0;
      kit.anim((t, dt) => {
        if (lt <= 0) return;
        lt -= dt;
        lamp.rotation.z = Math.PI + Math.sin(t * 7) * 0.9;
        (lamp.material as THREE.MeshBasicMaterial).opacity = Math.min(1, lt) * 0.45;
      });
      on((k) => {
        red.trigger(k === 'ko' ? 0.4 : 0.12, k === 'ko' ? 2.6 : 0.5, k === 'ko' ? 4 : 0);
        if (k === 'ko') lt = 2.8;
      });
      break;
    }
    // ------------------------------------------------ 配信スタジオ：コメントが流れる・視聴者数。撃墜でコメントと視聴者数が一気に増える
    case 'studio': {
      const words = ['ナイス！', 'うますぎ', 'ｗｗｗ', 'ぶっとんだｗ', 'つよい', '神回', 'きたー！', 'おつ！', '草', 'それはずるいｗ', '8888', 'GG'];
      const cTex = kit.tex(1024, 256, (g) => {
        g.clearRect(0, 0, 1024, 256);
        g.font = 'bold 30px sans-serif';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        g.lineWidth = 6;
        g.strokeStyle = 'rgba(40,20,60,0.85)';
        for (let i = 0; i < 18; i++) {
          const x = Math.random() * 940;
          const y = 20 + ((i * 53) % 230);
          g.strokeText(words[i % words.length], x, y);
          g.fillStyle = ['#ffffff', '#ffe066', '#ff9ad5', '#9fe8ff'][i % 4];
          g.fillText(words[i % words.length], x, y);
        }
      });
      cTex.wrapS = cTex.wrapT = THREE.RepeatWrapping;
      const comments = kit.plane(44, 6.5, kit.basic(0xffffff, { map: cTex, transparent: true, depthWrite: false, opacity: 0.6 }), cx, top + 7.5, -9.5);
      comments.renderOrder = -1;
      let speed = 0.05;
      let boost = 0;
      kit.anim((_t, dt) => {
        boost = Math.max(0, boost - dt);
        cTex.offset.x += (speed + boost * 0.12) * dt;
      });
      // 視聴者数（右上の小さな札）
      const vc = document.createElement('canvas');
      vc.width = 256;
      vc.height = 64;
      const vg = vc.getContext('2d')!;
      const vTex = kit.track(new THREE.CanvasTexture(vc));
      vTex.colorSpace = THREE.SRGBColorSpace;
      kit.plane(5, 1.25, kit.basic(0xffffff, { map: vTex, transparent: true }), cx + w / 2 - 3, top + 4.2, -8.5);
      let viewers = 1200 + Math.floor(Math.random() * 400);
      let shown = -1;
      const draw = () => {
        vg.clearRect(0, 0, 256, 64);
        vg.fillStyle = 'rgba(20,20,30,0.75)';
        vg.fillRect(0, 0, 256, 64);
        vg.fillStyle = '#ff3b5c';
        vg.beginPath();
        vg.arc(28, 32, 10, 0, Math.PI * 2);
        vg.fill();
        vg.fillStyle = '#ffffff';
        vg.font = 'bold 30px sans-serif';
        vg.textBaseline = 'middle';
        vg.fillText(`${viewers.toLocaleString()}人`, 50, 34);
        vTex.needsUpdate = true;
      };
      kit.anim((t) => {
        const s = Math.floor(t);
        if (s === shown) return;
        shown = s;
        viewers += Math.floor((Math.random() - 0.4) * 12);
        draw();
      });
      on((k) => {
        boost = k === 'ko' ? 3 : 1;
        viewers += k === 'ko' ? 300 + Math.floor(Math.random() * 500) : 40;
        draw();
      });
      break;
    }
    // ------------------------------------------------ ネオン商店街：雨と湯気。撃墜で看板の光が一斉に強くなる
    case 'arcade': {
      if (high) {
        kit.particles({ count: 120, x: [cx - 30, cx + 30], y: [top - 4, top + 12], z: [-14, -5], color: 0x9fc8ff, size: 0.8, vy: -16, vx: -1.5, opacity: 0.5 });
        kit.particles({ count: 18, x: [cx + 6, cx + 10], y: [top + 1, top + 7], z: [-9, -8], color: 0xffffff, size: 4, vy: 1.2, wobble: 0.5, opacity: 0.18 });
      }
      const neon = flash(kit, 0xff4fd8, -8);
      const neon2 = flash(kit, 0x4fe8ff, -8.2);
      on((k) => {
        neon.trigger(k === 'ko' ? 0.4 : 0.12, k === 'ko' ? 1.6 : 0.4, k === 'ko' ? 5 : 0);
        neon2.trigger(k === 'ko' ? 0.3 : 0.08, k === 'ko' ? 1.6 : 0.4, k === 'ko' ? 5 : 0);
      });
      break;
    }
    // ------------------------------------------------ AIラボ：ホログラムのグラフに、試合中のダメージ%を出す。撃墜で「異常値」
    case 'lab': {
      const hc = document.createElement('canvas');
      hc.width = 512;
      hc.height = 256;
      const hg = hc.getContext('2d')!;
      const hTex = kit.track(new THREE.CanvasTexture(hc));
      hTex.colorSpace = THREE.SRGBColorSpace;
      const holo = kit.plane(9, 4.5, kit.basic(0xffffff, { map: hTex, transparent: true, depthWrite: false, opacity: 0.92 }), cx - w / 2 + 2, top + 6.5, -9);
      holo.renderOrder = -1;
      let dmg: number[] = [];
      let alert = 0;
      let frame = 0;
      const cols = ['#ff6a6a', '#5aa8ff', '#ffd23f', '#6aff9a'];
      const draw = () => {
        hg.clearRect(0, 0, 512, 256);
        // 明るい部屋でも見えるよう、うすい紺の板の上に描く
        hg.fillStyle = alert > 0 ? 'rgba(60,10,20,0.72)' : 'rgba(10,30,50,0.68)';
        hg.fillRect(0, 0, 512, 256);
        hg.strokeStyle = alert > 0 ? 'rgba(255,80,80,0.9)' : 'rgba(90,230,255,0.8)';
        hg.lineWidth = 4;
        hg.strokeRect(4, 4, 504, 248);
        hg.fillStyle = alert > 0 ? '#ff6060' : '#8ff0ff';
        hg.font = 'bold 26px monospace';
        hg.fillText(alert > 0 ? '⚠ 異常値を検出' : 'DAMAGE MONITOR', 18, 36);
        const n = Math.max(1, dmg.length);
        const bw = Math.min(90, 440 / n - 14);
        dmg.forEach((d, i) => {
          const h = Math.min(180, (d / 150) * 180) + (alert > 0 ? Math.random() * 30 : 0);
          hg.fillStyle = cols[i % cols.length];
          hg.globalAlpha = 0.85;
          hg.fillRect(30 + i * (bw + 14), 236 - h, bw, h);
          hg.globalAlpha = 1;
          hg.fillStyle = '#ffffff';
          hg.font = 'bold 22px monospace';
          hg.fillText(`${Math.round(d)}%`, 30 + i * (bw + 14), 228 - h);
        });
        hTex.needsUpdate = true;
      };
      kit.onFeed((d) => (dmg = d));
      kit.anim((_t, dt) => {
        alert = Math.max(0, alert - dt);
        if (++frame % 8 === 0) draw();
        holo.position.y = top + 6.5 + Math.sin(frame * 0.03) * 0.15;
      });
      on((k) => (alert = k === 'ko' ? 2.5 : 0.6));
      break;
    }
    // ------------------------------------------------ 24時間ジム：電光掲示が流れる。撃墜で会員たちがガッツポーズ
    case 'gym': {
      const tick = kit.tex(1024, 64, (g) => {
        g.fillStyle = '#111111';
        g.fillRect(0, 0, 1024, 64);
        g.fillStyle = '#ff7a1a';
        g.font = 'bold 40px monospace';
        g.textBaseline = 'middle';
        g.fillText('NO PAIN NO GAIN ★ 24H OPEN ★ 入会キャンペーン中 ★ 今日も1日がんばろう ★', 10, 34);
      });
      tick.wrapS = THREE.RepeatWrapping;
      kit.scroll(tick, 0.06, 0);
      kit.plane(26, 1.2, kit.basic(0xffffff, { map: tick }), cx, top + 8.6, -11);
      const body = (up: boolean) =>
        kit.tex(512, 128, (g) => {
          g.clearRect(0, 0, 512, 128);
          g.fillStyle = 'rgba(40,40,50,0.55)';
          for (let i = 0; i < 6; i++) {
            const x = 40 + i * 85;
            g.beginPath();
            g.arc(x, 40, 13, 0, Math.PI * 2);
            g.fill();
            g.fillRect(x - 14, 54, 28, 50);
            if (up) {
              g.fillRect(x - 24, 18, 8, 40);
              g.fillRect(x + 16, 18, 8, 40);
            } else {
              g.fillRect(x - 24, 58, 8, 36);
              g.fillRect(x + 16, 58, 8, 36);
            }
          }
        });
      const normal = body(false);
      const cheer = body(true);
      const crowdMat = kit.basic(0xffffff, { map: normal, transparent: true, depthWrite: false });
      const crowd = kit.plane(22, 5.5, crowdMat, cx, top + 1.6, -12);
      crowd.renderOrder = -1;
      let ct = 0;
      kit.anim((t, dt) => {
        ct = Math.max(0, ct - dt);
        crowdMat.map = ct > 0 ? cheer : normal;
        crowd.position.y = top + 1.6 + (ct > 0 ? Math.abs(Math.sin(t * 10)) * 0.5 : Math.sin(t * 2) * 0.06);
      });
      on((k) => (ct = k === 'ko' ? 2.4 : 0.6));
      break;
    }
    // ------------------------------------------------ 夜のライブバー：観客の影がゆれる。撃墜でスポットライトが倒した所に集まる
    case 'livebar': {
      const silTex = kit.tex(1024, 128, (g) => {
        g.clearRect(0, 0, 1024, 128);
        g.fillStyle = 'rgba(10,6,20,0.8)';
        for (let i = 0; i < 16; i++) {
          const x = 30 + i * 63 + Math.random() * 10;
          g.beginPath();
          g.arc(x, 52, 16, 0, Math.PI * 2);
          g.fill();
          g.fillRect(x - 22, 68, 44, 60);
          if (i % 3 === 0) g.fillRect(x + 10, 10, 8, 50);
        }
      });
      const crowd = kit.plane(36, 4.5, kit.basic(0xffffff, { map: silTex, transparent: true, depthWrite: false }), cx, top - 0.2, -7.5);
      crowd.renderOrder = -1;
      kit.anim((t) => {
        crowd.position.x = cx + Math.sin(t * 2.4) * 0.25;
        crowd.position.y = top - 0.2 + Math.abs(Math.sin(t * 4.8)) * 0.18;
      });
      const spots = [kit.beam(0xffffff, 26, 3.2, 0), kit.beam(0xffe8a0, 26, 3.2, 0)];
      spots.forEach((s, i) => s.position.set(cx + (i ? 1 : -1) * (w / 2), top + 16, -2));
      let st = 0;
      let tx = cx;
      let ty = top;
      kit.anim((_t, dt) => {
        if (st <= 0) return;
        st -= dt;
        spots.forEach((s) => {
          const dx = tx - s.position.x;
          const dy = ty - s.position.y;
          s.rotation.z = Math.atan2(dx, -dy);
          (s.material as THREE.MeshBasicMaterial).opacity = Math.min(1, st) * 0.22;
        });
      });
      on((k, x, y) => {
        tx = x;
        ty = Math.max(top, Math.min(top + 10, y));
        st = k === 'ko' ? 2.4 : 0.8;
      });
      break;
    }
    // ------------------------------------------------ 深夜のワンルーム：窓に雨粒。撃墜でハートのかけらが散る
    case 'room': {
      if (high) kit.particles({ count: 40, x: [cx - 20, cx + 20], y: [top + 3, top + 10], z: [-12, -11], color: 0xbfd8ff, size: 1, vy: -1.2, wobble: 0.1, opacity: 0.45 });
      const shards = burst(kit, 40, 2.4, { map: glyph('♥', '#ff7eb6', 'bold 110px sans-serif'), gravity: 12 });
      on((k, x, y) => {
        const n = k === 'ko' ? 24 : 6;
        for (let i = 0; i < n; i++) shards(x + (rnd() - 0.5) * 2, Math.min(y, top + 8) + 1, -4, (rnd() - 0.5) * 10, 4 + rnd() * 6, 0, 1.8, i % 2 ? 0xffffff : 0xffd0e4);
      });
      break;
    }
  }
}
