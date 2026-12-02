// 野球（CPUと1対1）の計算が意図どおりに動くかを確かめる
import { Baseball, BBCpu, BB, BB_PARKS, bbPark, resolveStadium, STADIUM_IDS, fieldPos, zoneOut, hitsBatter, bbRep, pitchShift, bbStats, ballPath, computePlay, bbRunK, bbLine, bbMvp, FIELD_POS, type HitInit, type BBSetup, type PitchKind } from '../src/shared/baseball';
import { BTN_A, type InputState } from '../src/shared/types';

let fail = 0;
function check(name: string, ok: boolean, info = '') {
  console.log(`${ok ? 'OK ' : 'NG '} ${name}${info ? '  (' + info + ')' : ''}`);
  if (!ok) fail++;
}
const N: InputState = { mx: 0, my: 0, buttons: 0 };
const setup = (innings = 1, seed = 1): BBSetup => ({
  players: [
    { slot: 0, name: 'あ', charId: 'guard', cpu: false, level: 5, team: 0 },
    { slot: 1, name: 'い', charId: 'hacker', cpu: false, level: 5, team: 1 },
  ],
  innings,
  seed,
});
/** フェーズが変わるまで進める（入力は f で決める） */
const until = (g: Baseball, cond: () => boolean, f: (g: Baseball) => Map<number, InputState> = () => new Map(), max = 3000) => {
  for (let i = 0; i < max && !cond(); i++) g.step(f(g));
};
const pitchAt = (x: number, y: number) => (g: Baseball) => {
  const m = new Map<number, InputState>();
  if (g.phase === 'aim') {
    g.aim.x = x;
    g.aim.y = y;
    m.set(g.pitcher.slot, { mx: 0, my: 0, buttons: g.frame % 2 ? BTN_A : 0 });
  }
  return m;
};

// ---- 見送り：ゾーンの真ん中はストライク、大きく外れるとボール
{
  const g = new Baseball(setup());
  until(g, () => g.phase === 'call', pitchAt(0, 0.8));
  check('見送り：真ん中はストライク', g.lastCall === 'strike', `${g.lastCall}`);
  until(g, () => g.phase === 'ready');
  check('ストライクが1つ増える', g.strikes === 1 && g.balls === 0);
  until(g, () => g.phase === 'call', pitchAt(-0.6, 1.5));
  check('見送り：大きく外れるとボール', g.lastCall === 'ball', `${g.lastCall}`);
}
// ---- 3ストライクで三振、4ボールでフォアボール（押し出しで点）
{
  const g = new Baseball(setup());
  for (let i = 0; i < 3; i++) {
    until(g, () => g.phase === 'call', pitchAt(0, 0.8));
    until(g, () => g.phase !== 'call');
  }
  check('3ストライクで三振（アウトが1つ）', g.lastResult === 'strikeout' && g.outs === 1, `${g.lastResult}`);
  until(g, () => g.phase === 'ready' && g.pa === 1);
  check('三振のあと、次の打席（2打席目）へ', g.pa === 1 && g.strikes === 0 && g.balls === 0);
  for (let i = 0; i < 4; i++) {
    until(g, () => g.phase === 'call', pitchAt(-0.6, 1.5));
    until(g, () => g.phase !== 'call');
  }
  check('4ボールでフォアボール（1塁へ）', g.lastResult === 'walk' && g.bases[0]);
}
// ---- 3アウトで攻守交代（ヒットやフォアボールでは交代しない）
{
  const g = new Baseball(setup(2));
  const firstBatTeam = g.half;
  // 1人目はフォアボールで出塁（アウトにならないので交代しない）
  for (let i = 0; i < 4; i++) {
    until(g, () => g.phase === 'call', pitchAt(-0.6, 1.5));
    until(g, () => g.phase !== 'call');
  }
  until(g, () => g.phase === 'ready' || g.phase === 'change');
  check('フォアボールでは交代しない', g.phase === 'ready' && g.half === firstBatTeam && g.bases[0]);
  for (let pa = 0; pa < 3; pa++) {
    check(`${pa}アウトでは交代しない`, g.half === firstBatTeam && g.outs === pa);
    for (let i = 0; i < 3; i++) {
      until(g, () => g.phase === 'call', pitchAt(0, 0.8));
      until(g, () => g.phase !== 'call');
    }
    until(g, () => g.phase === 'ready' || g.phase === 'change');
  }
  check('3アウトで攻守交代（表 → 裏）', g.phase === 'change' && g.half === 1 - firstBatTeam && g.pa === 0 && g.outs === 0, `${g.phase} half=${g.half}`);
  check('交代すると塁は空になる', !g.bases.some(Boolean));
}
// ---- 打つ：ミートの丸を球に合わせて、ちょうどのタイミングで振ると前に飛ぶ
{
  let hits = 0;
  let tries = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const g = new Baseball(setup(1, seed));
    until(g, () => g.phase === 'pitch', pitchAt(0, 0.8));
    const info = g.pitchInfo();
    g.cursor.x = info.x;
    g.cursor.y = info.y;
    until(g, () => g.phase !== 'pitch', (gg) => {
      const left = gg.pitchInfo().left;
      return new Map([[gg.batter.slot, { mx: 0, my: 0, buttons: left === BB.swingDelay ? BTN_A : 0 }]]);
    });
    tries++;
    if (g.phase === 'hit') hits++;
  }
  check('ちょうど合わせて振れば、ほぼ必ず前に飛ぶ', hits >= tries - 1, `${hits}/${tries}`);
}
// ---- 空振り：タイミングが大きくずれる
{
  const g = new Baseball(setup());
  until(g, () => g.phase === 'pitch', pitchAt(0, 0.8));
  const info = g.pitchInfo();
  g.cursor.x = info.x;
  g.cursor.y = info.y;
  until(g, () => g.phase !== 'pitch', (gg) => new Map([[gg.batter.slot, { mx: 0, my: 0, buttons: gg.pitchT === 2 ? BTN_A : 0 }]]));
  check('早すぎる振りは空振り', g.lastCall === 'whiff', `${g.lastCall}`);
}
// ---- 点：ホームランで塁の人もかえる。ヒットで2塁の人がかえる
{
  const g = new Baseball(setup());
  g.bases = [true, true, false];
  (g as unknown as { finishAtBat(r: string): void }).finishAtBat('homer');
  check('2人が塁にいてホームランなら3点', g.score[g.half] === 3 && !g.bases.some(Boolean), `${g.score}`);
  const h = new Baseball(setup());
  h.bases = [false, true, false];
  (h as unknown as { finishAtBat(r: string): void }).finishAtBat('single');
  check('ヒットで2塁の人がかえる（1点、打った人は1塁）', h.score[h.half] === 1 && h.bases.join() === 'true,false,false');
}
// ---- CPUどうしで最後まで遊べる・同じ種なら同じ結果
{
  const run = (seed: number) => {
    const s = setup(2, seed);
    s.players.forEach((p) => (p.cpu = true));
    const g = new Baseball(s);
    const cpu = new BBCpu(seed);
    until(g, () => g.finished, (gg) => new Map(gg.setup.players.map((p) => [p.slot, cpu.think(gg, p.slot)])), 60 * 60 * 10);
    return g;
  };
  const a = run(7);
  const b = run(7);
  check('CPUどうしで試合が終わる（2イニング）', a.finished && a.lines[0].length === 2, `${a.score.join('-')} ${Math.round(a.frame / 60)}秒`);
  check('同じ種なら同じ結果（オンラインに使える）', a.score.join() === b.score.join() && a.frame === b.frame && a.log.length === b.log.length);
}
// ---- サヨナラ：最終回の裏、後攻が勝ち越したら終わり
{
  const g = new Baseball(setup(1));
  g.half = 1;
  g.score = [2, 2];
  g.bases = [false, false, false];
  (g as unknown as { finishAtBat(r: string): void }).finishAtBat('homer');
  until(g, () => g.phase !== 'result');
  check('最終回の裏に勝ち越したら、サヨナラで終わる', g.finished && g.winner === 1);
}
// ---- サヨナラの知らせ・延長戦・試合の始まりの合図
{
  const fin = (g: Baseball, r: string) => (g as unknown as { finishAtBat(r: string): void }).finishAtBat(r);
  const g = new Baseball(setup(1));
  g.half = 1;
  g.score = [2, 2];
  g.bases = [false, false, true];
  fin(g, 'single');
  check('サヨナラ：結果の知らせに walkoff が付く', g.walkoff && g.events.some((e) => e.k === 'result' && e.walkoff));
  const h = new Baseball(setup(1));
  h.score = [3, 0];
  fin(h, 'single');
  check('ふつうの点はサヨナラにならない', !h.walkoff && !h.events.some((e) => e.k === 'result' && e.walkoff));
  // 最終回の裏が同点で終わる：延長ありなら次の回、なしなら引き分け
  const endBottom = (extra: number, inning = 1) => {
    const x = new Baseball({ ...setup(1), extra });
    x.inning = inning;
    x.half = 1;
    x.score = [1, 1];
    x.outs = BB.outsPerHalf - 1;
    fin(x, 'strikeout');
    until(x, () => x.phase !== 'result');
    return x;
  };
  const e1 = endBottom(BB.extraMax);
  check('延長あり：同点なら延長の表に進む', !e1.finished && e1.inning === 2 && e1.half === 0 && e1.extraInning);
  const e0 = endBottom(0);
  check('延長なし：同点なら引き分け', e0.finished && e0.winner === -1);
  const eMax = endBottom(BB.extraMax, 1 + BB.extraMax);
  check(`延長は${BB.extraMax}回まで：それでも同点なら引き分け`, eMax.finished && eMax.winner === -1);
  // 延長の表に先攻が勝ち越して、裏で追いつけなければ終わり（裏で勝ち越せばサヨナラ）
  const w = new Baseball({ ...setup(1), extra: BB.extraMax });
  w.inning = 2;
  w.half = 1;
  w.score = [3, 3];
  fin(w, 'homer');
  until(w, () => w.phase !== 'result');
  check('延長の裏に勝ち越したらサヨナラ', w.finished && w.walkoff && w.winner === 1);
  // CPUどうし・延長ありでも必ず終わる
  let allEnd = true;
  let extraSeen = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const st = { ...setup(1, seed), extra: BB.extraMax };
    st.players.forEach((p) => (p.cpu = true));
    const c = new Baseball(st);
    const cpu = new BBCpu(seed);
    until(c, () => c.finished, (gg) => new Map(gg.setup.players.map((p) => [p.slot, cpu.think(gg, p.slot)])), 60 * 60 * 20);
    if (!c.finished) allEnd = false;
    if (c.lines[0].length > 1) extraSeen++;
  }
  check('CPUどうし・延長ありでも試合が終わる（30試合）', allEnd, `延長になった試合 ${extraSeen}`);
  // はじめはプレイボールの合図のぶん待つ
  const o = new Baseball(setup(1));
  check('試合の始まりは合図のぶん長く待つ', o.timer === BB.readyT + BB.openT);
}
// ---- 長打のとき、送球よりはっきり先に着けるなら、もう1つ先の塁まで進む（打者も走者も）。前の走者は追い越さない
{
  const hit = (speed: number, launch: number, spray: number): HitInit => {
    const la = (launch * Math.PI) / 180;
    const sa = (spray * Math.PI) / 180;
    return { x: 0, y: 0.8, z: 0.3, vx: Math.cos(la) * Math.sin(sa) * speed, vy: Math.sin(la) * speed, vz: Math.cos(la) * Math.cos(sa) * speed, spray, launch };
  };
  let firstToThird = 0;
  let doubles = 0;
  let passed = 0;
  for (let sp = 22; sp <= 46; sp += 2)
    for (let la = -6; la <= 36; la += 3)
      for (let sa = -40; sa <= 40; sa += 5) {
        const pl = computePlay(1, hit(sp, la, sa), [true, false, false], [5, -1, -1], 0, false, 0);
        if (pl.kind !== 'field') continue;
        const r1 = pl.runners.find((r) => r.from === 0);
        const bat = pl.runners.find((r) => r.from < 0)!;
        if (pl.result === 'single' && r1 && r1.to === 2 && !r1.out) firstToThird++;
        if (pl.result === 'double') doubles++;
        if (r1 && !r1.out && !bat.out && bat.to >= r1.to && r1.to < 3) passed++;
      }
  check('長打：深い当たりなら1塁の走者がヒットで3塁まで進むことがある', firstToThird > 0, `${firstToThird}本`);
  check('長打：打者が2塁まで行ける当たりがある', doubles > 0, `${doubles}本`);
  check('長打：打者は前の走者を追い越さない', passed === 0, `${passed}`);
}
// ---- 球場：広さ・壁の高さでホームランが変わる。ランダムはサーバーと端末で同じ球場
{
  const hit = (speed: number, launch: number, spray: number): HitInit => {
    const la = (launch * Math.PI) / 180;
    const sa = (spray * Math.PI) / 180;
    return { x: 0, y: 0.8, z: 0.3, vx: Math.cos(la) * Math.sin(sa) * speed, vy: Math.sin(la) * speed, vz: Math.cos(la) * Math.cos(sa) * speed, spray, launch };
  };
  const count = (park: string) => {
    let n = 0;
    for (let sp = 30; sp <= 46; sp += 1) for (let la = 14; la <= 40; la += 2) for (let sa = -40; sa <= 40; sa += 4) if (ballPath(hit(sp, la, sa), bbPark(park)).homer >= 0) n++;
    return n;
  };
  const day = count('day');
  const bay = count('bay');
  const wall = count('wall');
  check('球場：ハーバースタジアム（広い）はホームランが少ない', bay < day * 0.95, `${bay} / ${day}`);
  check('球場：レンガの壁（高い）はホームランが少ない', wall < day * 0.95, `${wall} / ${day}`);
  check('球場：ナイターは昼と同じ広さ', bbPark('night') === BB_PARKS.day && count('night') === day);
  check('球場：広い球場では外野が下がって守る', fieldPos(bbPark('bay'))[7].z > fieldPos(bbPark('day'))[7].z && fieldPos(bbPark('bay'))[2].z === fieldPos(bbPark('day'))[2].z);
  const seen = new Set<string>();
  for (let seed = 0; seed < 400; seed++) seen.add(resolveStadium('random', seed));
  check('球場：ランダムは4つの球場のどれかになる', seen.size === STADIUM_IDS.length, [...seen].join(','));
  check('球場：同じ試合の種なら同じ球場（サーバーと端末で同じ）', resolveStadium('random', 12345) === resolveStadium('random', 12345) && resolveStadium('bay', 1) === 'bay' && resolveStadium(undefined, 7) === resolveStadium('random', 7));
  const g = new Baseball({ ...setup(1), park: 'bay' });
  check('球場：試合のフェンスまでの距離が球場に合う', g.fenceAt(0) === 104 && g.fenceAt(45) === 87);
}
// ---- 打球と守備：ゴロははねる。守備が捕ってアウト・抜ければヒット・フェンスを越えればホームラン
{
  const hit = (speed: number, launch: number, spray: number): HitInit => {
    const la = (launch * Math.PI) / 180;
    const sa = (spray * Math.PI) / 180;
    return { x: 0, y: 0.8, z: 0.3, vx: Math.cos(la) * Math.sin(sa) * speed, vy: Math.sin(la) * speed, vz: Math.cos(la) * Math.cos(sa) * speed, spray, launch };
  };
  const path = ballPath(hit(25, -5, 0));
  let bounced = false;
  for (let t = path.land + 1; t < path.land + 60; t++) if (path.p[t * 3 + 1] > 0.05) bounced = true;
  check('ゴロ：地面に落ちたあと、はねる', bounced);
  const none = [false, false, false];
  const nob = [-1, -1, -1];
  // ショート正面のゆるいゴロ → 捕って1塁へ投げてアウト
  const g1 = computePlay(1, hit(28, -4, 14), none, nob, 0, false);
  check('守備：ショートへのゴロは1塁に投げてアウト', g1.result === 'groundout' && FIELD_POS[g1.f].id === 'SS' && g1.throwTo === 0, `${g1.result} ${FIELD_POS[g1.f]?.id}`);
  // センターへの高いフライ → 空中で捕ってアウト
  const g2 = computePlay(2, hit(34, 40, 0), none, nob, 0, false);
  check('守備：センターへのフライは捕ってアウト', g2.kind === 'catch' && g2.result === 'flyout' && ['CF', '2B', 'SS'].includes(FIELD_POS[g2.f].id), `${g2.result} ${FIELD_POS[g2.f]?.id}`);
  // 三遊間を抜ける強いゴロ → ヒット
  const g3 = computePlay(3, hit(40, 2, 23), none, nob, 0, false);
  check('守備：三遊間を抜ける強い当たりはヒット', g3.bases >= 1 && g3.kind === 'field', `${g3.result} ${FIELD_POS[g3.f]?.id} ${g3.tf}f`);
  // 大きな当たり → ホームラン
  const g4 = computePlay(4, hit(48, 30, -10), none, nob, 0, false);
  check('打球：フェンスを越えればホームラン', g4.result === 'homer', g4.result);
  // 走者：ヒットで1塁の人は進み、打った人は1塁へ（だれが塁にいるかも覚える）
  const g = new Baseball(setup());
  until(g, () => g.phase === 'aim');
  g.bases = [true, false, false];
  g.runners = [1, -1, -1];
  const bat = g.batter.slot;
  g.beginPlay(hit(42, 6, 27));
  const pl = g.play!;
  until(g, () => g.phase !== 'hit');
  check('走塁：ヒットで走者が進み、打った人が塁に出る（だれがどこにいるか）', pl.bases >= 1 && g.runners[pl.bases - 1] === bat && pl.runners.some((r) => r.from === 0), `${pl.result} 塁 ${g.runners.join(',')}`);
}
// ---- ミートの丸：小さく倒すとゆっくり、大きく倒すと速く、なめらかに動く
{
  const g = new Baseball(setup());
  const move = (mx: number, n: number) => {
    const x0 = g.cursor.x;
    for (let i = 0; i < n; i++) g.step(new Map([[g.batter.slot, { mx, my: 0, buttons: 0 }]]));
    return Math.abs(g.cursor.x - x0);
  };
  const slow = move(0.3, 10);
  g.cursor.x = 0;
  move(0, 20);
  g.cursor.x = 0;
  const fast = move(1, 10);
  g.cursor.x = 0;
  move(0, 20);
  g.cursor.x = 0;
  const first = move(1, 1);
  check('ミートの丸：小さく倒すとゆっくり、大きく倒すと速い', fast > slow * 3, `小 ${slow.toFixed(3)} / 大 ${fast.toFixed(3)}`);
  check('ミートの丸：急には最高速にならない（なめらかに加速）', first < BB.cursorMax * 0.5, `${first.toFixed(4)}`);
}

// ---- 球種：選んだ球種で曲がる向きが変わる（狙いは曲がったあとの場所。途中の位置で曲がり方を見る）
{
  const mid = (kind: PitchKind) => {
    // 全部の球種を持つキャラ（ガチャ廃人・得意球なし）で比べる
    const su = setup(1, 3);
    for (const p of su.players) p.charId = 'gacha';
    const g = new Baseball(su);
    until(g, () => g.phase === 'aim');
    g.choosePitch(g.pitcher.slot, kind);
    g.aim.x = 0;
    g.aim.y = 0.8;
    // コントロールのぶれをなくして比べる
    (g as unknown as { rng: { next(): number } }).rng.next = () => 0;
    g.step(new Map([[g.pitcher.slot, { mx: 0, my: 0, buttons: BTN_A }]]));
    const F = g.pitchF;
    const end = g.pitchPos(F);
    // 曲がり始める前（前半）は、狙いに向かってまっすぐ
    const early = g.pitchPos(Math.round(F * 0.3));
    const lineX = (0.8 - 0) * 0;
    void lineX;
    return { x: end.x, y: end.y, ex: early.x, type: g.pitchType, kmh: g.pitchSpeed };
  };
  const st = mid('straight');
  const sl = mid('slider');
  const cu = mid('curve');
  const fo = mid('fork');
  const sh = mid('shoot');
  check('球種：選んだ球種で投げる', st.type === 'straight' && sl.type === 'slider' && cu.type === 'curve' && fo.type === 'fork' && sh.type === 'shoot');
  // 狙い（投げ出す向き）は同じ。ホームベースでは球種の向きへ大きくずれる。前半はまっすぐ（曲がらない）
  check('球種：前半はどれも同じ道筋（手元で曲がる）', Math.abs(sl.ex - st.ex) < 0.01 && Math.abs(sh.ex - st.ex) < 0.01, `前半 x ${st.ex.toFixed(3)} / ${sl.ex.toFixed(3)}`);
  check('球種：スライダーは外へ（x がマイナスへ）大きく曲がる', sl.x < st.x - 0.18, `ホームで x ${sl.x.toFixed(2)}`);
  check('球種：シュートは内へ（x がプラスへ）曲がる', sh.x > st.x + 0.15, `ホームで x ${sh.x.toFixed(2)}`);
  check('球種：フォーク・カーブは大きく落ちる', fo.y < st.y - 0.2 && cu.y < st.y - 0.2, `ホームで y ストレート${st.y.toFixed(2)} フォーク${fo.y.toFixed(2)} カーブ${cu.y.toFixed(2)}`);
  check('球種：ストレートがいちばん速く、カーブがいちばん遅い', st.kmh > sl.kmh && sl.kmh > cu.kmh && fo.kmh > cu.kmh);
  const g = new Baseball(setup());
  until(g, () => g.phase === 'aim');
  g.choosePitch(g.batter.slot, 'curve');
  check('球種：バッターは球種を選べない', g.choice === 'straight');
  g.step(new Map([[g.pitcher.slot, { mx: 0, my: 0, buttons: 2 }]]));
  check('球種：B で球種が切りかわる', g.choice === 'slider');
}

// ---- デッドボール：振らずに体（内側）に当たると1塁へ
{
  const g = new Baseball(setup());
  until(g, () => g.phase === 'pitch', pitchAt(BB.aimX, 0.9));
  const px = g.pitchInfo().x;
  until(g, () => g.phase !== 'pitch');
  if (px >= BB.hbpX) check('内側に大きく外れて体に当たるとデッドボール（1塁へ）', g.lastResult === 'hbp' && g.bases[0] && g.balls === 0, `x ${px.toFixed(2)} ${g.lastResult}`);
  else check('内側に大きく外れて体に当たるとデッドボール（1塁へ）', false, `x ${px.toFixed(2)} が体まで届いていない`);
  const h = new Baseball(setup());
  until(h, () => h.phase === 'call', pitchAt(-0.6, 1.5));
  check('外側に外れた球はデッドボールにならない', h.lastCall === 'ball');
}
// ---- 振ったあとも、次の球を待っている間（ピッチャーが投げる前）にバットを動かせる
{
  const g = new Baseball(setup());
  until(g, () => g.phase === 'pitch', pitchAt(0, 0.8));
  until(g, () => g.phase !== 'pitch', (gg) => new Map([[gg.batter.slot, { mx: 0, my: 0, buttons: gg.pitchT === 2 ? BTN_A : 0 }]]));
  until(g, () => g.phase === 'ready');
  g.setCursor(g.batter.slot, 0.3, 0.5);
  const okReady = Math.abs(g.cursor.x - 0.3) < 1e-9;
  until(g, () => g.phase === 'aim');
  g.setCursor(g.batter.slot, -0.2, 1.0);
  const okAim = Math.abs(g.cursor.x + 0.2) < 1e-9;
  check('振ったあとでも、次の球の前（待ち・ピッチャーが選んでいる間）にバットを動かせる', okReady && okAim);
}
// ---- ボール球は芯でとらえても強く飛ばない
{
  const avg = (x: number, y: number) => {
    let sum = 0;
    let n = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const g = new Baseball(setup(1, seed));
      until(g, () => g.phase === 'pitch', pitchAt(x, y));
      const info = g.pitchInfo();
      g.cursor.x = Math.max(-BB.aimX, Math.min(BB.aimX, info.x));
      g.cursor.y = info.y;
      until(g, () => g.phase !== 'pitch', (gg) => new Map([[gg.batter.slot, { mx: 0, my: 0, buttons: gg.pitchInfo().left === BB.swingDelay ? BTN_A : 0 }]]));
      if (g.phase === 'hit') {
        sum += g.hitBall.speed;
        n++;
      }
    }
    return n ? sum / n : 0;
  };
  const mid = avg(0, 0.8);
  const low = avg(-0.1, 0.18);
  check('ボール球（低め）を芯で打っても、真ん中より弱い当たり', low > 0 && low < mid * 0.8, `打球の速さ 真ん中 ${mid.toFixed(1)} / 低いボール ${low.toFixed(1)}`);
}
// ---- CPU：明らかなボール球はほとんど振らない
{
  let swings = 0;
  let tries = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const s = setup(1, seed);
    s.players[0].cpu = true;
    s.players[1].cpu = true;
    const g = new Baseball(s);
    const cpu = new BBCpu(seed);
    until(g, () => g.phase === 'pitch', pitchAt(-0.6, 1.5));
    if (zoneOut(g.pitchInfo()) < 0.2) continue;
    tries++;
    until(g, () => g.phase !== 'pitch', (gg) => new Map([[gg.batter.slot, cpu.think(gg, gg.batter.slot)]]));
    if (g.swingAt >= 0) swings++;
  }
  check('CPU：明らかなボール球はほとんど振らない', tries > 20 && swings <= Math.ceil(tries * 0.05), `${swings}/${tries}回 振った`);
}

// ---- 投球モーション：A を押してからしばらくは球が手の中（その間は振れない）
{
  const g = new Baseball(setup());
  until(g, () => g.phase === 'pitch', pitchAt(0, 0.8));
  const z0 = g.ballPos.z;
  for (let i = 0; i < BB.windup - 1; i++) {
    g.requestSwing(g.batter.slot);
    g.step(new Map());
  }
  const held = g.ballPos.z === z0 && g.swingAt < 0;
  for (let i = 0; i < 3; i++) g.step(new Map());
  check('投球モーション中は球が手の中で、振れない。終わると球が飛ぶ', held && g.ballPos.z < z0, `モーション ${BB.windup}フレーム`);
}

// ---- 持ち球・得意球・固有技
const withChars = (pitcherChar: string, batterChar: string) => {
  const su = setup(1, 5);
  // 1回表：チーム1が投げ、チーム0が打つ
  su.players[0].charId = batterChar;
  su.players[1].charId = pitcherChar;
  return new Baseball(su);
};
const throwNow = (g: Baseball, kind: string, x = 0, y = 0.8, skill = false) => {
  until(g, () => g.phase === 'aim');
  g.choosePitch(g.pitcher.slot, kind as never);
  if (skill) g.toggleSkill(g.pitcher.slot);
  g.aim.x = x;
  g.aim.y = y;
  g.step(new Map([[g.pitcher.slot, { mx: 0, my: 0, buttons: BTN_A }]]));
};
{
  const g = withChars('guard', 'thief');
  until(g, () => g.phase === 'aim');
  g.choosePitch(g.pitcher.slot, 'slider');
  check('持ち球：持っていない球種は選べない（警備員はスライダーなし）', g.choice === 'straight' && !bbRep('guard').pitches.includes('slider'));
  const fav = Math.abs(g.shiftOf('hacker', 'slider').x / pitchShift('slider', bbStats('hacker').brk).x);
  check('得意球：変化球はよく曲がる（ハッカーのスライダー）', Math.abs(fav - BB.favBreak) < 1e-9, `${fav}倍`);
  check('得意球：ストレートが得意なら速い（トレーナー）', g.speedOf('trainer', 'straight') > g.speedOf('guard', 'straight'));
}
{
  // ロックオン：ゾーンの隅へ
  const g = withChars('guard', 'thief');
  until(g, () => g.phase === 'aim');
  throwNow(g, 'straight', 0.1, 0.9, true);
  const e = g.pitchInfo();
  check('固有球ロックオン：ゾーンの隅に来る', Math.abs(Math.abs(e.x) - (BB.zone.x - 0.03)) < 0.02 && Math.abs(e.y - (BB.zone.y2 - 0.04)) < 0.02, `x ${e.x.toFixed(2)} y ${e.y.toFixed(2)}`);
  check('固有球を使うと残りが1つ減る', g.skillsLeft(g.pitcher.slot, 'pitch') === BB.skillUses - 1 && g.pitchSkill === 'lockon');
}
{
  // ハッキング：曲がらない・固有球も消える
  const g = withChars('hacker', 'hacker');
  until(g, () => g.phase === 'aim');
  g.useBatSkill(g.batter.slot);
  throwNow(g, 'slider', 0, 0.8, true);
  const e = g.pitchInfo();
  check('打者の固有ハッキング：変化球が曲がらず、相手の固有球も消える', Math.abs(e.x) < 0.12 && g.pitchSkill === null && g.batSkill === 'hack', `x ${e.x.toFixed(2)}`);
}
{
  // 回数：打つ固有技は1試合2回まで（投げる固有球とは別に数える）
  const g = withChars('guard', 'guard');
  until(g, () => g.phase === 'aim');
  const me = g.batter.slot;
  g.useBatSkill(me);
  until(g, () => g.phase === 'call', pitchAt(-0.6, 1.5));
  until(g, () => g.phase === 'ready');
  check('打者の固有技は1球ごとに消える', g.batSkill === null);
  g.useBatSkill(me);
  until(g, () => g.phase === 'call', pitchAt(-0.6, 1.5));
  until(g, () => g.phase === 'ready');
  g.useBatSkill(me);
  check('打つ固有技は1試合2回まで', g.skillsLeft(me, 'bat') === 0 && g.batSkill === null);
  check('打つ固有技を使っても、投げる固有球の回数は減らない', g.skillsLeft(me, 'pitch') === BB.skillUses);
}
{
  // 盗塁：進める走者がいないと使えない。1塁・2塁の走者だけ1つ進む（ホームには走らない）
  const g = withChars('guard', 'thief');
  until(g, () => g.phase === 'aim');
  const me = g.batter.slot;
  check('盗塁：走者がいないと使えない', !g.canBatSkill(me));
  g.bases = [true, false, true];
  const before = g.score[g.half];
  g.useBatSkill(me);
  check('盗塁：1塁の走者は2塁へ進み、3塁の走者はホームに走らない（点は入らない）', g.bases.join() === 'false,true,true' && g.score[g.half] === before);
  // 3塁だけ・満塁は、進める走者がいないので使えない
  const g2 = withChars('guard', 'thief');
  until(g2, () => g2.phase === 'aim');
  g2.bases = [false, false, true];
  const c3 = g2.canBatSkill(g2.batter.slot);
  g2.bases = [true, true, true];
  const cFull = g2.canBatSkill(g2.batter.slot);
  g2.bases = [true, true, false];
  const c12 = g2.canBatSkill(g2.batter.slot);
  check('盗塁：3塁だけ・満塁のときは使えない（1・2塁なら使える）', !c3 && !cFull && c12);
}
{
  // CPUどうしでも固有技を使う
  let used = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const su = setup(2, seed);
    su.players[0].cpu = true;
    su.players[1].cpu = true;
    const g = new Baseball(su);
    const cpu = new BBCpu(seed);
    until(g, () => g.finished, (gg) => new Map([[0, cpu.think(gg, 0)], [1, cpu.think(gg, 1)]]), 60 * 60 * 30);
    used += 8 - g.skillsLeft(0, 'pitch') - g.skillsLeft(1, 'pitch') - g.skillsLeft(0, 'bat') - g.skillsLeft(1, 'bat');
  }
  check('CPU：固有技を使う（投打それぞれ2回まで）', used > 5, `10試合で ${used} 回`);
}

// ---- チーム戦（2対2）：打順はチームの中で回り、ピッチャーはイニングごとに交代
{
  const su: BBSetup = {
    players: [
      { slot: 0, name: 'a', charId: 'guard', cpu: true, level: 5, team: 0 },
      { slot: 1, name: 'b', charId: 'hacker', cpu: true, level: 5, team: 1 },
      { slot: 2, name: 'c', charId: 'thief', cpu: true, level: 5, team: 0 },
      { slot: 3, name: 'd', charId: 'ai', cpu: true, level: 5, team: 1 },
    ],
    innings: 2,
    seed: 7,
  };
  const g = new Baseball(su);
  const cpu = new BBCpu(7);
  const batters: number[] = [];
  const pitchers = new Map<string, number>();
  until(g, () => g.finished, (gg) => {
    const m = new Map<number, InputState>();
    for (const p of su.players) m.set(p.slot, cpu.think(gg, p.slot));
    if (gg.phase === 'pitch' && gg.half === 0 && (batters.length === 0 || batters[batters.length - 1] !== gg.batter.slot)) batters.push(gg.batter.slot);
    pitchers.set(`${gg.inning}-${gg.half}`, gg.pitcher.slot);
    return m;
  }, 60 * 60 * 40);
  const alternates = batters.every((b, i) => i === 0 || b !== batters[i - 1]) && batters.every((b) => b === 0 || b === 2);
  check('チーム戦：表の打者はチーム0の2人が交互に打つ', g.finished && batters.length >= 3 && alternates, batters.join(','));
  check('チーム戦：ピッチャーはイニングごとに交代', pitchers.get('1-0') !== pitchers.get('2-0') && pitchers.get('1-1') !== pitchers.get('2-1'), [...pitchers].map(([k, v]) => `${k}:${v}`).join(' '));
}

// ---- オンライン：サーバーと端末（表示用コピー）。端末で振ったタイミングで判定し、見送りの知らせを待つ
{
  const mk = (): BBSetup => ({
    players: [
      { slot: 0, name: '人', charId: 'guard', cpu: false, level: 5, team: 0 },
      { slot: 1, name: 'CPU', charId: 'hacker', cpu: true, level: 5, team: 1 },
    ],
    innings: 1,
    seed: 11,
  });
  const runPitch = (swing: boolean, lag: number) => {
    const server = new Baseball(mk());
    server.remote.add(0);
    const client = new Baseball(mk());
    const cpu = new BBCpu(3);
    const toServer: { at: number; f: () => void }[] = [];
    let sentAt = -1;
    let tookSent = false;
    let judgedAt = -1;
    for (let f = 0; f < 2000; f++) {
      server.step(new Map([[1, cpu.think(server, 1)]]));
      if (server.phase !== 'pitch' && judgedAt < 0 && server.pitchNo === 1 && server.phase !== 'aim' && server.phase !== 'ready') judgedAt = server.pitchT;
      if (f % 3 === 0) client.applySnap(JSON.parse(JSON.stringify(server.snapshot())), 0);
      client.stepMirror(0, { mx: 0, my: 0, buttons: 0 });
      // 端末：球が来る所にバットを合わせ、ちょうどで振る（または見送りを知らせる）
      if (client.phase === 'pitch' && client.windup <= 0 && client.pitchNo === 1) {
        const info = client.pitchInfo();
        client.cursor.x = info.x;
        client.cursor.y = info.y;
        if (swing && sentAt < 0 && info.left === BB.swingDelay) {
          sentAt = client.localSwing(0);
          const at = sentAt;
          const x = client.cursor.x;
          const y = client.cursor.y;
          toServer.push({ at: f + lag, f: () => server.remoteSwing(0, at, x, y) });
        }
        if (!swing && !tookSent && client.pitchT >= client.pitchF + BB.timingWin - BB.swingDelay) {
          tookSent = true;
          toServer.push({ at: f + lag, f: () => server.remoteTake(0) });
        }
      }
      while (toServer.length && toServer[0].at <= f) toServer.shift()!.f();
      if (server.pitchNo === 1 && judgedAt >= 0) break;
    }
    return { server, sentAt, judgedAt };
  };
  const a = runPitch(true, 12);
  check('オンライン：端末で振ったタイミング（遅れて届いても）で判定され、前に飛ぶ', a.sentAt > 0 && a.server.phase === 'hit', `振った ${a.sentAt} / 結果 ${a.server.phase} ${a.server.lastCall ?? ''}`);
  const b = runPitch(false, 12);
  check('オンライン：見送りの知らせが届くまで判定を待つ', b.server.lastCall === 'strike' || b.server.lastCall === 'ball', `判定 ${b.server.lastCall} / ${b.judgedAt}フレーム目`);
  check('オンライン：待ちすぎない（知らせが来なくても少しで見送り）', b.judgedAt <= b.server.pitchF + BB.remoteWait, `${b.judgedAt}`);
}

// ---- 左右：左投げは横の曲がりが逆、左打ちは反対側の体に当たるとデッドボール。球種を選ぶと固有球はやめる
{
  const g = withChars('hacker', 'thief');
  const r = g.shiftOf('guard', 'slider').x;
  const l = g.shiftOf('hacker', 'slider').x;
  check('左投げのスライダーは右投げと逆へ曲がる', r < 0 && l > 0, `右投げ ${r.toFixed(2)} / 左投げ ${l.toFixed(2)}`);
  check('左打ちは x のマイナス側の球が体に当たる', hitsBatter({ x: -0.65, y: 1 }, true) && !hitsBatter({ x: 0.65, y: 1 }, true));
  until(g, () => g.phase === 'aim');
  g.toggleSkill(g.pitcher.slot);
  g.choosePitch(g.pitcher.slot, 'curve');
  check('固有球を選んだあとに球種を選ぶと、固有球はやめる（上書きされない仕組み）', !g.choiceSkill && g.choice === 'curve');
}

// ---- 送球：刺せる走者がいる塁へ投げる（1塁に走者がいてショートゴロなら2塁でフォースアウト）
{
  const hit = (speed: number, launch: number, spray: number): HitInit => {
    const la = (launch * Math.PI) / 180;
    const sa = (spray * Math.PI) / 180;
    return { x: 0, y: 0.8, z: 0.3, vx: Math.cos(la) * Math.sin(sa) * speed, vy: Math.sin(la) * speed, vz: Math.cos(la) * Math.cos(sa) * speed, spray, launch };
  };
  const pl = computePlay(9, hit(28, -4, 14), [true, false, false], [5, -1, -1], 0, false);
  const r1 = pl.runners.find((r) => r.from === 0);
  check('送球：1塁走者がいるショートゴロは2塁でフォースアウト→1塁へ転送してダブルプレー', pl.throwTo === 1 && !!r1?.out && pl.result === 'dp' && pl.relayTo === 0 && pl.runners.some((r) => r.from === -1 && r.out), `${pl.result} 送球先 ${pl.throwTo}→${pl.relayTo}`);
  // 2アウトならダブルプレーはねらわない（2塁で3つ目のアウト）
  const pl2 = computePlay(9, hit(28, -4, 14), [true, false, false], [5, -1, -1], 0, false, 2);
  check('送球：2アウトなら2塁で3つ目のアウトを取るだけ', pl2.result === 'fc' && pl2.relayTo === undefined, pl2.result);
  // 犠牲フライ：3塁走者がいてセンターへの深いフライ
  const sf = computePlay(9, hit(34, 40, 0), [false, false, true], [-1, -1, 5], 0, false, 0);
  check('タッチアップ：3塁走者が深いフライでホームへかえる（犠牲フライ）', sf.result === 'flyout' && sf.runners.some((r) => r.from === 2 && r.to === 3 && !r.out), `${sf.result} ${sf.note ?? ''}`);
  // タッチアップ：外野フライをまとめて調べる（走れそうなら走る・刺されるのは1割くらい・2アウトでは走らない・前の走者が走らないと走れない）
  {
    let fly = 0, tag3 = 0, safe3 = 0, two = 0, blocked = 0;
    for (let sp = 24; sp <= 46; sp += 2)
      for (let la = 22; la <= 48; la += 3)
        for (let sa = -40; sa <= 40; sa += 5) {
          const a = computePlay(9, hit(sp, la, sa), [false, false, true], [-1, -1, 5], 0, false, 0);
          if (a.kind !== 'catch' || a.f < 6) continue;
          fly++;
          const r = a.runners.find((x) => x.from === 2);
          if (r) {
            tag3++;
            if (!r.out) safe3++;
          }
          if (computePlay(9, hit(sp, la, sa), [false, false, true], [-1, -1, 5], 0, false, 2).runners.some((x) => x.from === 2)) two++;
          // 2塁・3塁に走者：3塁の走者が走らないのに2塁の走者が走ることはない
          const c = computePlay(9, hit(sp, la, sa), [false, true, true], [-1, 6, 5], 0, false, 0);
          if (c.runners.some((x) => x.from === 1) && !c.runners.some((x) => x.from === 2)) blocked++;
        }
    check('タッチアップ：外野フライの半分くらいで3塁走者が走る', tag3 / fly > 0.4 && tag3 / fly < 0.7, `${Math.round((tag3 / fly) * 100)}%`);
    check('タッチアップ：走っても刺されるのは1割くらい', (tag3 - safe3) / tag3 > 0.05 && (tag3 - safe3) / tag3 < 0.15, `${tag3 - safe3}/${tag3}`);
    check('タッチアップ：2アウトなら走らない', two === 0);
    check('タッチアップ：先の塁の走者が走らないと、後ろの走者も走れない', blocked === 0);
  }
  // ゴロの間に3塁走者がかえる
  const gr = computePlay(9, hit(26, -5, -12), [false, false, true], [-1, -1, 5], 0, false, 0);
  check('ゴロの間に3塁走者がかえる（打った人は1塁でアウト）', gr.result === 'groundout' && gr.runners.some((r) => r.from === 2 && r.to === 3 && !r.out), gr.result);
  // 試合の中でも：アウトが1つ増え、打った人が1塁に残る
  const g = new Baseball(setup());
  until(g, () => g.phase === 'aim');
  g.bases = [true, false, false];
  g.runners = [1, -1, -1];
  const bat = g.batter.slot;
  g.beginPlay(hit(28, -4, 14));
  until(g, () => g.phase !== 'hit');
  check('送球：ダブルプレーでアウトが2つ増え、塁にはだれも残らない', g.outs === 2 && g.bases.join() === 'false,false,false', `アウト ${g.outs} 塁 ${g.runners.join(',')}`);
  void bat;
}

// ---- 1塁の近くでファーストが捕ったら、投げずに自分で1塁を踏む（だれもいない1塁へ投げない）
{
  const hit = (speed: number, launch: number, spray: number): HitInit => {
    const la = (launch * Math.PI) / 180;
    const sa = (spray * Math.PI) / 180;
    return { x: 0, y: 0.8, z: 0.3, vx: Math.cos(la) * Math.sin(sa) * speed, vy: Math.sin(la) * speed, vz: Math.cos(la) * Math.cos(sa) * speed, spray, launch };
  };
  const pl = computePlay(9, hit(20, -4, -38), [false, false, false], [-1, -1, -1], 0, false, 0);
  check('ファーストが1塁の近くで捕ったら、自分で1塁を踏んでアウト', pl.result === 'groundout' && FIELD_POS[pl.f].id === '1B' && pl.selfTag === true, `${pl.result} ${FIELD_POS[pl.f]?.id} 自分で踏む ${pl.selfTag}`);
}

// ---- 走力：キャラごとに走る速さがちがい、速い人ほど早く塁に着く
{
  check('走力：配達員（走力5）はガチャ廃人（走力1）より速い', bbRunK('courier') > 1 && bbRunK('gacha') < 1 && bbRunK('guard') === 1);
  const h: HitInit = { x: 0, y: 0.8, z: 0.3, vx: 0, vy: 30 * Math.sin(0.5), vz: 30 * Math.cos(0.5), spray: 0, launch: 28 };
  const fast = computePlay(1, h, [false, false, false], [-1, -1, -1], 7, false, 0, () => bbRunK('courier'));
  const slow = computePlay(1, h, [false, false, false], [-1, -1, -1], 7, false, 0, () => bbRunK('gacha'));
  const vf = fast.runners.find((r) => r.from < 0)?.v ?? 0;
  const vs = slow.runners.find((r) => r.from < 0)?.v ?? 0;
  check('走力：走る人の速さがプレーに入る（画面もこの速さで走る）', vf > vs && Math.abs(vf / vs - 1.12 / 0.88) < 1e-6, `${vf.toFixed(2)} / ${vs.toFixed(2)} m/秒`);
}

// ---- 1人ずつの成績と MVP（チーム戦でも分ける）
{
  const log: [number, import('../src/shared/baseball').BBResult, number][] = [
    [0, 'homer', 1], [0, 'single', 1], [2, 'strikeout', 1], [2, 'walk', 3],
    [1, 'strikeout', 0], [3, 'strikeout', 2], [1, 'groundout', 0],
  ];
  const l0 = bbLine(log, 0);
  const l1 = bbLine(log, 1);
  check('成績：打数・安打・本塁打・四死球を1人ずつ数える', l0.ab === 2 && l0.h === 2 && l0.hr === 1 && bbLine(log, 2).bb === 1 && bbLine(log, 2).ab === 1);
  check('成績：投げた人ごとに、打者・奪三振・被安打を数える', l1.bf === 3 && l1.k === 1 && l1.ha === 2 && bbLine(log, 0).k === 1);
  const g = { setup: { players: [0, 1, 2, 3].map((slot) => ({ slot, name: String(slot), charId: 'guard', cpu: true, level: 5, team: slot % 2 })), innings: 1, seed: 1 }, log, winner: 0 };
  check('MVP：ホームランとヒットを打った人', bbMvp(g) === 0, String(bbMvp(g)));
  // 負けたチームの人がいちばん活躍しても、MVP は勝ったチームから選ぶ
  const g2 = { ...g, winner: 1 };
  check('MVP：勝ったチームの中から選ぶ', bbMvp(g2) % 2 === 1, String(bbMvp(g2)));
}

// ---- 打者の固有技は、投手が投げるまで相手に知らせない（投げた瞬間にカットイン）
{
  const g = withChars('guard', 'guard');
  until(g, () => g.phase === 'aim');
  const bat = g.batter.slot;
  g.events.length = 0;
  g.useBatSkill(bat);
  const early = g.events.some((e) => e.k === 'skill');
  const pitTeam = 1 - g.half;
  const hiddenForPitcher = g.shownBatLeft(bat, pitTeam) === BB.skillUses;
  const shownForBatter = g.shownBatLeft(bat, g.half) === BB.skillUses - 1;
  g.step(new Map([[g.pitcher.slot, { mx: 0, my: 0, buttons: BTN_A }]]));
  const atThrow = g.events.some((e) => e.k === 'skill' && e.bat);
  check('打者の固有技：使った瞬間には知らせない（カットインも出ない）', !early);
  check('打者の固有技：投げるまで、相手チームには残り回数が減って見えない（打者側には減って見える）', hiddenForPitcher && shownForBatter);
  check('打者の固有技：投げた瞬間に知らせて、カットインのぶん投球モーションを待つ', atThrow && g.windup === BB.windup + BB.cutinT, `windup ${g.windup}`);
}

void N;

process.exit(fail ? 1 : 0);
