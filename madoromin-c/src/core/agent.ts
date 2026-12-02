// まどろみん C の状態遷移。副作用は持たず、「次の状態」と「実行すべきアクション」を返す。
//
//   sleeping --(起こす時刻)--> waking --(段階的に強める)--> alarm
//      ^  stir: 猶予を囁く       | tap: スヌーズ(隠しバッファの範囲内)
//      +-------------------------+
//   いずれの状態でも awake(起きたボタン)で終了。

import type { WakePlan } from './wakePlan';
import * as P from './phrases';

const MIN = 60_000;

export type Phase = 'sleeping' | 'waking' | 'alarm' | 'awake';

export type AgentState = {
  phase: Phase;
  plan: WakePlan;
  wakeAt: number; // 次に起こしにかかる時刻(初期値 toldLimit、スヌーズで後ろへずれる)
  level: number; // waking 中の声かけ段階 1..3
  lastSpokeAt: number;
};

export type AgentEvent =
  | { type: 'tick'; now: number }
  | { type: 'stir'; now: number }
  | { type: 'tap'; now: number }
  | { type: 'awake'; now: number };

export type Action =
  | { type: 'speak'; text: string; volume: number }
  | { type: 'stopSpeech' }
  | { type: 'alarmOn' }
  | { type: 'alarmOff' }
  | { type: 'finish' };

export const AGENT = {
  graceCooldownMs: 20 * MIN, // 猶予の囁きを繰り返さない間隔
  minGraceMs: 5 * MIN, // 残りがこれ未満なら囁かない(もうすぐ起こすので)
  escalateEveryMs: 2 * MIN,
  snoozeMinutes: 10,
  minSnoozeMinutes: 3,
  alarmAfterHardLimitMs: 5 * MIN,
  volume: { whisper: 0.25, call: [0, 0.4, 0.7, 1.0] },
};

export function initialState(plan: WakePlan): AgentState {
  return {
    phase: 'sleeping',
    plan,
    wakeAt: plan.toldLimit.getTime(),
    level: 0,
    lastSpokeAt: -Infinity,
  };
}

type Result = { state: AgentState; actions: Action[] };

const speak = (text: string, volume: number): Action => ({ type: 'speak', text, volume });

export function step(s: AgentState, e: AgentEvent): Result {
  const now = e.now;
  const hard = s.plan.hardLimit.getTime();

  if (s.phase === 'awake') return { state: s, actions: [] };

  if (e.type === 'awake') {
    return {
      state: { ...s, phase: 'awake' },
      actions: [
        { type: 'alarmOff' },
        { type: 'stopSpeech' },
        speak(P.goodMorning(), AGENT.volume.call[1]),
        { type: 'finish' },
      ],
    };
  }

  switch (s.phase) {
    case 'sleeping': {
      if (e.type === 'tick' && now >= s.wakeAt) {
        return {
          state: { ...s, phase: 'waking', level: 1, lastSpokeAt: now },
          actions: [speak(P.wakeCall(s.plan, 1), AGENT.volume.call[1])],
        };
      }
      if (e.type === 'stir') {
        const remaining = s.wakeAt - now;
        if (remaining >= AGENT.minGraceMs && now - s.lastSpokeAt >= AGENT.graceCooldownMs) {
          const view = { ...s.plan, toldLimit: new Date(s.wakeAt) };
          return {
            state: { ...s, lastSpokeAt: now },
            actions: [speak(P.graceWhisper(view, new Date(now)), AGENT.volume.whisper)],
          };
        }
      }
      if (e.type === 'tap') {
        // 寝ている間のポンポンは「静かにして」の合図
        return { state: s, actions: [{ type: 'stopSpeech' }] };
      }
      return { state: s, actions: [] };
    }

    case 'waking': {
      if (e.type === 'tap') {
        const left = Math.floor((hard - now) / MIN);
        const minutes = Math.min(AGENT.snoozeMinutes, left);
        if (minutes >= AGENT.minSnoozeMinutes) {
          return {
            state: { ...s, phase: 'sleeping', wakeAt: now + minutes * MIN, level: 0, lastSpokeAt: now },
            actions: [{ type: 'stopSpeech' }, speak(P.snoozeAccepted(minutes), AGENT.volume.whisper)],
          };
        }
        return {
          state: { ...s, lastSpokeAt: now },
          actions: [{ type: 'stopSpeech' }, speak(P.snoozeRefused(), AGENT.volume.call[2])],
        };
      }
      if (e.type === 'tick') {
        if (now >= hard + AGENT.alarmAfterHardLimitMs) {
          return { state: { ...s, phase: 'alarm' }, actions: [{ type: 'stopSpeech' }, { type: 'alarmOn' }] };
        }
        // hardLimit を過ぎたら一気に最大段階へ
        const target = now >= hard ? 3 : s.level + 1;
        if (now - s.lastSpokeAt >= AGENT.escalateEveryMs || (now >= hard && s.level < 3)) {
          if (s.level >= 3) {
            return { state: { ...s, phase: 'alarm' }, actions: [{ type: 'stopSpeech' }, { type: 'alarmOn' }] };
          }
          const level = Math.min(target, 3);
          return {
            state: { ...s, level, lastSpokeAt: now },
            actions: [speak(P.wakeCall(s.plan, level), AGENT.volume.call[level])],
          };
        }
      }
      return { state: s, actions: [] };
    }

    case 'alarm':
      // アラーム中は「起きた」以外では止まらない
      return { state: s, actions: [] };
  }
}
