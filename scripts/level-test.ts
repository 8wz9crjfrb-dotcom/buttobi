// プレイヤーレベル・連勝・本日初勝利・称号に数える試合（CPUの強さ7以上）を確かめる
import { addXp, checkTitles, LEVEL_MAX, matchXp, recordMatch, recordStreak, SOLO_XP_RATE, titleStatsOf, xpNeed, type MatchStats, type Progress } from '../src/client/progress';
import { recordBaseballWin, recordWin, WIN_DAILY_CAP, type Wallet } from '../src/client/wallet';

let fail = 0;
function check(name: string, ok: boolean, info = '') {
  console.log(`${ok ? 'OK ' : 'NG '} ${name}${info ? '  (' + info + ')' : ''}`);
  if (!ok) fail++;
}
const wallet = (): Wallet => ({ coins: 0, wins: { cpu: 0, online: 0 }, lastLogin: '', streak: 1, milestone: 0, owned: [], pity: 0, urPity: 0 });
const progress = (): Progress => ({
  records: {},
  totals: { matches: 0, wins: 0, kos: 0, throws: 0, taunts: 0, specials: 0, items: 0 },
  titles: [],
  missions: { day: '', list: [], bonus: false },
  tutorialDone: true,
});
const win: MatchStats = { charId: 'guard', won: true, kos: 2, falls: 0, dealt: 50, throws: 0, taunts: 0, specials: 0, smashes: 0, items: 0, mode: 'stock' };

// ---- レベル
check('次のレベルまでの経験値は、レベルが上がるほど増える', xpNeed(1) < xpNeed(10) && xpNeed(10) < xpNeed(50), `${xpNeed(1)} / ${xpNeed(10)} / ${xpNeed(50)}`);
const on = matchXp({ online: true, won: true, kos: 2 });
const solo = matchXp({ online: false, won: true, kos: 2 });
check('ひとりで遊ぶ試合は経験値が少ない', solo < on && solo === Math.round(on * SOLO_XP_RATE), `オンライン${on} ひとり${solo}`);
{
  const p = progress();
  const w = wallet();
  const g = addXp(p, w, xpNeed(1) + xpNeed(2) + 5);
  check('経験値がたまると2つレベルが上がる', g.from.lv === 1 && g.to.lv === 3 && g.ups.join() === '2,3' && g.to.xp === 5, JSON.stringify(g));
  check('レベルが上がるとコインがもらえる', w.coins === g.coins && g.coins > 0, `${g.coins}`);
  addXp(p, w, 10 ** 9);
  check('最高レベルで止まる', p.level!.lv === LEVEL_MAX && p.level!.xp === 0);
}

// ---- 連勝
{
  const p = progress();
  recordStreak(p, true);
  const r2 = recordStreak(p, true);
  const r3 = recordStreak(p, true);
  const stop = recordStreak(p, false);
  check('連勝を数える', r2.cur === 2 && r3.cur === 3);
  check('負けると止まり、止まった連勝を返す', stop.cur === 0 && stop.ended === 3 && p.winStreak!.best === 3);
  check('1勝で負けたときは「止まった」と言わない', recordStreak(p, true).cur === 1 && recordStreak(p, false).ended === 0);
}

// ---- 本日初勝利
{
  const w = wallet();
  const d = new Date(2026, 0, 5, 12);
  const a = recordWin(w, true, 0, d);
  const b = recordWin(w, true, 0, d);
  check('その日はじめての勝利は、勝利のコインがもう1回分', a.first === a.full && b.first === 0, `1回目+${a.first} 2回目+${b.first}`);
  check('初勝利のぶんも1日の上限に数える', a.today === a.base + a.first && b.today === a.today + b.base && w.coins === a.base + a.first + b.base, `今日${b.today}/${WIN_DAILY_CAP}`);
  // 上限の近くでは、初勝利のぶんも上限までしかもらえない
  const near = wallet();
  near.winDay = '2026-01-07';
  near.winToday = WIN_DAILY_CAP - 40;
  const n = recordWin(near, true, 0, new Date(2026, 0, 7, 12));
  check('上限をこえるぶんの初勝利ボーナスはもらえない', n.base === 30 && n.first === 10 && n.today === WIN_DAILY_CAP, `勝利+${n.base} 初勝利+${n.first}`);
  const next = recordWin(w, false, 9, new Date(2026, 0, 6, 9));
  check('次の日はまたもらえる', next.first === next.full);
  const bw = wallet();
  const bb = recordBaseballWin(bw, d);
  check('野球の勝利も本日初勝利の対象', bb.first === bb.got && bw.coins === bb.got * 2);
}

// ---- 称号に数える試合
{
  const p = progress();
  const w = wallet();
  for (let i = 0; i < 12; i++) recordMatch(p, w, win, undefined, false);
  check('CPUの強さが足りない試合は、戦績には入るが称号の記録には入らない', p.totals.wins === 12 && titleStatsOf(p).totals.wins === 0);
  check('称号の記録に入らないので「はじめての勝利」は取れない', !p.titles.includes('win1'));
  const got = recordMatch(p, w, win, undefined, true);
  check('CPUの強さ7以上（またはオンライン）の試合で称号が取れる', got.titles.some((t) => t.id === 'win1') && titleStatsOf(p).totals.wins === 1);
  check('デイリーミッションは強さに関係なく進む（記録は残る）', p.missions.list.length === 3);
}
{
  // 前の版の記録は、そのまま称号の記録に写る
  const p = progress();
  p.totals.wins = 15;
  p.records.guard = { matches: 20, wins: 15, kos: 30, falls: 3, dealt: 900 };
  const w = wallet();
  const t = checkTitles(p, w).map((x) => x.id);
  check('前の版の記録はそのまま称号に使える', t.includes('win10') && t.includes('master-guard'), t.join(','));
}
process.exit(fail ? 1 : 0);
