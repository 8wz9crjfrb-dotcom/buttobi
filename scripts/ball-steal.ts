// 玉入れ：人がボールを持ったとき、投げる前に奪われる割合を数える。
// slot 0 は「人のまね」：ボールを持ったら、かごから約4.5mの所まで歩き、Bを押して約0.75秒狙ってから投げる（ガードはしない）。
// 使い方：npx tsx scripts/ball-steal.ts [試合数] [CPUの強さ]
import { Sim, ballBaskets } from '../src/shared/sim';
import { CpuController } from '../src/shared/ai';
import { lenForSpeed, speedToHit } from '../src/shared/ballThrow';
import { BTN_B, type InputState, type PlayerSetup } from '../src/shared/types';

const N = Number(process.argv[2] ?? 12);
const LV = Number(process.argv[3] ?? 3);
const AIM = Number(process.argv[4] ?? 45);
const CH = ['guard', 'hacker', 'thief', 'streamer', 'dopa', 'gacha', 'courier', 'ai', 'trainer', 'threeb', 'menhera'];
const STAGES = ['plain', 'livebar', 'vault', 'arcade', 'gym', 'cyber', 'lab'];
export function stealStats(n: number, lv = LV, games = N) {
  let poss = 0, stolen = 0, stolenAiming = 0, thrown = 0, goals = 0, mine = 0, cpuSteals = 0;
  for (let s = 1; s <= games; s++) {
    const players: PlayerSetup[] = Array.from({ length: n }, (_, i) => ({ slot: i, name: 'c' + i, charId: CH[(s * 7 + i * 3) % CH.length], cpu: i > 0, cpuLevel: lv, team: i % 2 }));
    const sim = new Sim({ players, stageId: STAGES[s % STAGES.length], rules: { mode: 'ball', stocks: 3, timeLimit: 120, goals: 99, teams: true }, seed: s });
    const ai = new CpuController(s);
    let holder = -1, aimT = 0;
    while (!sim.finished) {
      const inputs = new Map<number, InputState>();
      for (const f of sim.fighters) {
        if (f.slot !== 0 || sim.ball.holder !== 0) { inputs.set(f.slot, ai.think(sim, f, lv)); if (f.slot === 0) aimT = 0; continue; }
        // 人のまね：持っている
        const m = sim.stage.main;
        const g = ballBaskets(sim.stage)[1 - (f.team % 2)];
        const toGoal = Math.sign(g.cx - (m.x1 + m.x2) / 2) || 1;
        const spot = g.cx - toGoal * 4.5;
        if (aimT === 0 && (Math.abs(f.x - spot) > 0.9 || !f.grounded)) { inputs.set(0, { mx: Math.sign(spot - f.x), my: 0, buttons: 0 }); continue; }
        aimT++;
        const sp = speedToHit(f.def.id, sim.ball.x, sim.ball.y, 60, g.cx, g.y2 + 0.05) ?? 10;
        const len = lenForSpeed(f.def.id, sp);
        const a = (60 * Math.PI) / 180;
        const dir = Math.sign(g.cx - sim.ball.x) || 1;
        inputs.set(0, aimT < AIM ? { mx: Math.cos(a) * len * dir, my: Math.sin(a) * len, buttons: BTN_B } : { mx: 0, my: 0, buttons: 0 });
      }
      sim.step(inputs);
      for (const e of sim.events) {
        if (e.k === 'steal' && e.a === 0) { stolen++; if (aimT > 0) stolenAiming++; }
        if (e.k === 'steal' && e.s !== 0 && e.a !== 0) cpuSteals++;
        if (e.k === 'kick' && e.s === 0) thrown++;
      }
      const h = sim.ball.holder;
      if (h !== holder) { if (h === 0) poss++; holder = h; }
    }
    goals += sim.ballScore[0];
    mine += sim.ballScore[0] + sim.ballScore[1];
  }
  return { poss, stolen, stolenAiming, thrown, goals, all: mine, games };
}
if (process.argv[1]?.endsWith('ball-steal.ts')) {
  for (const n of [2, 4]) {
    const r = stealStats(n);
    console.log(`${n}人（CPUの強さ${LV}・狙う${AIM}フレーム）: 自分が持った ${r.poss}回  投げる前に奪われた ${Math.round((r.stolen / r.poss) * 100)}%（うち狙っている最中 ${r.stolenAiming}回）  投げた ${Math.round((r.thrown / r.poss) * 100)}%  自分チームの点 ${(r.goals / r.games).toFixed(1)}/試合`);
  }
}
