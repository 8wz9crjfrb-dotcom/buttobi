// 撃墜ハイライト：試合中の画面（ViewState と出来事）を直近の数秒だけ覚えておき、
// いちばん派手な撃墜の前後を切り出す。試合のあと、結果画面の前にスローで見せる。

import type { GameEvent, ViewState } from '../shared/types';

export interface ClipFrame {
  view: ViewState;
  events: GameEvent[];
  dt: number;
}

/** 覚えておく長さ（秒）と、撃墜の前後に切り出す長さ */
const KEEP = 3.4;
const BEFORE = 1.9;
const AFTER = 1.0;

export class Highlight {
  private buf: ClipFrame[] = [];
  private bufTime = 0;
  private time = 0;
  private lastHit = new Map<number, { p: number; t: number }>();
  private lastFinish = -99;
  private pending: { score: number; until: number } | null = null;
  private best: { score: number; frames: ClipFrame[] } | null = null;

  reset(): void {
    this.buf = [];
    this.bufTime = 0;
    this.time = 0;
    this.lastHit.clear();
    this.lastFinish = -99;
    this.pending = null;
    this.best = null;
  }

  /** 1コマ分を覚える（見た目の状態は書きかえられないように写しておく） */
  record(view: ViewState, events: GameEvent[], dt: number): void {
    this.time += dt;
    this.buf.push({ view: structuredClone(view), events: events.length ? structuredClone(events) : [], dt });
    this.bufTime += dt;
    while (this.buf.length > 1 && this.bufTime - this.buf[0].dt > KEEP) this.bufTime -= this.buf.shift()!.dt;
    for (const e of events) {
      if (e.k === 'hit') this.lastHit.set(e.s, { p: e.p, t: this.time });
      else if (e.k === 'finish') this.lastFinish = this.time;
      else if (e.k === 'ko') {
        // 派手さ：直前に受けた攻撃の強さ＋撃墜確定のスロー演出が出たか
        const h = this.lastHit.get(e.s);
        const power = h && this.time - h.t < 2.5 ? h.p : 4;
        const score = power + (this.time - this.lastFinish < 1.5 ? 12 : 0);
        if ((!this.best || score > this.best.score) && (!this.pending || score > this.pending.score)) this.pending = { score, until: this.time + AFTER };
      }
    }
    // 撃墜のあと少し待ってから、前後を切り出して保存する
    if (this.pending && this.time >= this.pending.until) this.cut();
  }

  private cut(): void {
    if (!this.pending) return;
    let acc = 0;
    const frames: ClipFrame[] = [];
    for (let i = this.buf.length - 1; i >= 0 && acc < BEFORE + AFTER; i--) {
      frames.unshift(this.buf[i]);
      acc += this.buf[i].dt;
    }
    this.best = { score: this.pending.score, frames };
    this.pending = null;
  }

  /** いちばん派手だった撃墜の場面（なければ null）。最後の撃墜の直後に試合が終わったときも、そこまでで切り出す */
  take(): ClipFrame[] | null {
    if (this.pending) this.cut();
    const b = this.best;
    this.best = null;
    return b && b.frames.length > 20 ? b.frames : null;
  }
}
