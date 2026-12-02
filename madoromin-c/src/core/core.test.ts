import { describe, expect, it } from 'vitest';
import { computeWakePlan, DEFAULT_SETTINGS, nextOccurrence } from './wakePlan';
import { MotionDetector, DEFAULT_MOTION, type Sample } from './motion';
import { initialState, step, type AgentState, type AgentEvent } from './agent';
import { roundedMinutes } from './phrases';

const MIN = 60_000;
const at = (h: number, m = 0, day = 3) => new Date(2026, 11, day, h, m);

describe('wakePlan', () => {
  it('予定から逆算し、隠しバッファを引いて伝える', () => {
    const now = at(23, 0, 2);
    const plan = computeWakePlan(
      [{ title: '定例', start: at(10), allDay: false }],
      DEFAULT_SETTINGS,
      now,
    );
    // 10:00 - 30分 - 45分 = 8:45、伝えるのは 8:35
    expect(plan.hardLimit).toEqual(at(8, 45));
    expect(plan.toldLimit).toEqual(at(8, 35));
    expect(plan.anchor?.title).toBe('定例');
  });

  it('終日予定は無視し、予定がなければ既定の起床時刻', () => {
    const now = at(23, 0, 2);
    const plan = computeWakePlan([{ title: '祝日', start: at(0), allDay: true }], DEFAULT_SETTINGS, now);
    expect(plan.hardLimit).toEqual(at(7, 30));
    expect(plan.anchor).toBeNull();
  });

  it('nextOccurrence は過ぎていたら翌日', () => {
    expect(nextOccurrence('07:30', at(8, 0, 3))).toEqual(at(7, 30, 4));
  });
});

describe('MotionDetector', () => {
  const still = (t: number): Sample => ({ x: 0, y: 0, z: 1, t });
  const feedStill = (d: MotionDetector, from: number, to: number) => {
    const evs = [];
    for (let t = from; t < to; t += 100) evs.push(...d.push(still(t)));
    return evs;
  };

  it('ポンポン(2回のスパイク)を tap と判定する', () => {
    const d = new MotionDetector();
    feedStill(d, 0, 5000);
    expect(d.push({ x: 0.5, y: 0, z: 1, t: 5000 })).toEqual([]);
    d.push(still(5100));
    const evs = d.push({ x: 0.5, y: 0, z: 1, t: 5400 });
    expect(evs.map((e) => e.type)).toContain('tap');
  });

  it('スパイク1回だけでは tap にならない', () => {
    const d = new MotionDetector();
    feedStill(d, 0, 5000);
    d.push({ x: 0.5, y: 0, z: 1, t: 5000 });
    expect(feedStill(d, 5100, 8000)).toEqual([]);
  });

  it('長く静かな後の持続的な動きを stir と判定し、クールダウン中は出さない', () => {
    const d = new MotionDetector();
    feedStill(d, 0, DEFAULT_MOTION.quietBeforeStirMs + 1000);
    const wiggle = (t0: number) => {
      const evs = [];
      for (let i = 0; i < 40; i++) {
        const t = t0 + i * 100;
        evs.push(...d.push({ x: i % 2 ? 0.08 : 0, y: 0, z: 1, t }));
      }
      return evs;
    };
    const t1 = DEFAULT_MOTION.quietBeforeStirMs + 1000;
    expect(wiggle(t1).filter((e) => e.type === 'stir')).toHaveLength(1);
    // 再び静かにしてもクールダウン内なら出ない
    const t2 = t1 + 5000;
    feedStill(d, t2, t2 + 11 * MIN);
    expect(wiggle(t2 + 11 * MIN).filter((e) => e.type === 'stir')).toHaveLength(0);
  });
});

describe('agent', () => {
  const plan = computeWakePlan(
    [{ title: '定例', start: at(10), allDay: false }],
    DEFAULT_SETTINGS,
    at(23, 0, 2),
  ); // hard 8:45 / told 8:35

  const run = (s: AgentState, e: AgentEvent) => step(s, e);

  it('もぞもぞで猶予を囁く(時刻ではなく残り分数)', () => {
    const r = run(initialState(plan), { type: 'stir', now: at(7, 50).getTime() });
    const sp = r.actions.find((a) => a.type === 'speak');
    expect(sp && sp.type === 'speak' && sp.text).toContain('あと45分');
    expect(sp && sp.type === 'speak' && sp.text).not.toMatch(/8時/);
  });

  it('囁きはクールダウン中に繰り返さない', () => {
    let s = run(initialState(plan), { type: 'stir', now: at(7, 0).getTime() }).state;
    const r = run(s, { type: 'stir', now: at(7, 10).getTime() });
    expect(r.actions).toEqual([]);
    s = r.state;
    expect(run(s, { type: 'stir', now: at(7, 21).getTime() }).actions).toHaveLength(1);
  });

  it('toldLimit で起こし始め、ポンポンで隠しバッファ内スヌーズ', () => {
    let r = run(initialState(plan), { type: 'tick', now: at(8, 35).getTime() });
    expect(r.state.phase).toBe('waking');
    r = run(r.state, { type: 'tap', now: at(8, 36).getTime() });
    expect(r.state.phase).toBe('sleeping');
    // hard 8:45 まで残り 9 分 → 9 分スヌーズ
    expect(r.state.wakeAt).toBe(at(8, 45).getTime());
  });

  it('リミット直前はスヌーズを断る', () => {
    let r = run(initialState(plan), { type: 'tick', now: at(8, 35).getTime() });
    r = run(r.state, { type: 'tap', now: at(8, 43).getTime() });
    expect(r.state.phase).toBe('waking');
    const sp = r.actions.find((a) => a.type === 'speak');
    expect(sp && sp.type === 'speak' && sp.text).toContain('ギリギリ');
  });

  it('段階的に強め、最後はアラーム。起きたボタンで終了', () => {
    let s = run(initialState(plan), { type: 'tick', now: at(8, 35).getTime() }).state;
    s = run(s, { type: 'tick', now: at(8, 37).getTime() }).state;
    expect(s.level).toBe(2);
    s = run(s, { type: 'tick', now: at(8, 45).getTime() }).state; // hard 到達で最大段階
    expect(s.level).toBe(3);
    const r = run(s, { type: 'tick', now: at(8, 50).getTime() });
    expect(r.state.phase).toBe('alarm');
    expect(r.actions).toContainEqual({ type: 'alarmOn' });
    const done = run(r.state, { type: 'awake', now: at(8, 52).getTime() });
    expect(done.state.phase).toBe('awake');
    expect(done.actions).toContainEqual({ type: 'alarmOff' });
  });

  it('アラーム中のポンポンでは止まらない', () => {
    const s: AgentState = { ...initialState(plan), phase: 'alarm' };
    expect(run(s, { type: 'tap', now: at(9).getTime() }).state.phase).toBe('alarm');
  });
});

describe('phrases', () => {
  it('残り分数は10分以上なら5分刻み', () => {
    expect(roundedMinutes(47 * MIN)).toBe(45);
    expect(roundedMinutes(7 * MIN)).toBe(7);
    expect(roundedMinutes(10_000)).toBe(1);
  });
});
