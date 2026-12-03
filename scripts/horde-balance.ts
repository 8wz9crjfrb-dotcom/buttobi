// 100人組手：自分の側もCPUにして、何人倒せるかを数える（強さごと・キャラごと）。使い方：npx tsx scripts/horde-balance.ts [回数]
import { Sim, HORDE } from '../src/shared/sim';
import { CpuController } from '../src/shared/ai';
import { CHARACTERS } from '../src/shared/characters';
import type { InputState, PlayerSetup } from '../src/shared/types';

const N = Number(process.argv[2] ?? 2);
let BASE = 2;
let STEP = 25;
let LV_ADD = 1;
/** 調整の試し用：HORDE の値と、敵の強さの上がり方を変える */
export function tune(o: Partial<typeof HORDE> & { step?: number; add?: number }) {
  const { step, add, ...h } = o;
  Object.assign(HORDE, h);
  if (step) STEP = step;
  if (add !== undefined) LV_ADD = add;
}
export function hordeRun(charId: string, myLv: number, seed: number) {
  const others = CHARACTERS.filter((c) => c.id !== charId);
  const players: PlayerSetup[] = [{ slot: 0, name: 'me', charId, cpu: true, cpuLevel: myLv }];
  for (let i = 1; i <= 3; i++) players.push({ slot: i, name: 'e', charId: others[(seed + i) % others.length].id, cpu: true, cpuLevel: BASE });
  const sim = new Sim({ players, stageId: 'plain', rules: { mode: 'stock', stocks: 1, timeLimit: 0, horde: HORDE.size, items: false, gimmicks: false }, seed });
  const ai = new CpuController(seed);
  while (!sim.finished && sim.frame < 60 * 60 * 60) {
    const inp = new Map<number, InputState>();
    const lvE = Math.min(9, BASE + Math.floor(sim.hordeDefeated / STEP) * LV_ADD);
    for (const f of sim.fighters) inp.set(f.slot, ai.think(sim, f, f.team === 0 ? myLv : lvE));
    sim.step(inp);
  }
  return { kos: sim.hordeDefeated, secs: sim.frame / 60, clear: sim.hordeDefeated >= HORDE.size };
}
if (process.argv[1]?.endsWith('horde-balance.ts')) {
  if (process.argv[3]) tune(JSON.parse(process.argv[3]));
  const lvs = process.argv[4] ? process.argv[4].split(',').map(Number) : [3, 5, 7, 9];
  for (const lv of lvs) {
    const runs = CHARACTERS.flatMap((c) => Array.from({ length: N }, (_, i) => hordeRun(c.id, lv, i + 1)));
    const all = runs.map((r) => r.kos).sort((a, b) => a - b);
    const avg = all.reduce((a, b) => a + b, 0) / all.length;
    const pct = (k: number) => Math.round((all.filter((x) => x >= k).length / all.length) * 100);
    const perKo = runs.reduce((a, r) => a + r.secs, 0) / Math.max(1, runs.reduce((a, r) => a + r.kos, 0));
    const clears = runs.filter((r) => r.clear);
    const clearMin = clears.length ? (clears.reduce((a, r) => a + r.secs, 0) / clears.length / 60).toFixed(1) + '分' : '-';
    console.log(`自分の強さ${lv}: 平均${avg.toFixed(1)}人 中央値${all[all.length >> 1]}  10人以上${pct(10)}% 30人以上${pct(30)}% 50人以上${pct(50)}% クリア${pct(100)}%（平均${clearMin}）  1人倒すのに${perKo.toFixed(1)}秒`);
  }
}
