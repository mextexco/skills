// まどろみん C のセリフ。時刻は言わず「あと何分」だけを伝える。
// Phase 1 はテンプレート。Phase 2 で Claude API による生成に差し替える。

import type { WakePlan } from './wakePlan';

const pick = <T>(xs: T[], seed: number) => xs[Math.abs(Math.floor(seed)) % xs.length];

/** 5 分単位に切り捨てた残り分数(最低 1) */
export function roundedMinutes(ms: number): number {
  const m = Math.floor(ms / 60_000);
  if (m >= 10) return Math.floor(m / 5) * 5;
  return Math.max(m, 1);
}

function anchorLabel(plan: WakePlan): string {
  if (!plan.anchor) return '';
  const h = plan.anchor.start.getHours();
  return `最初の予定は${h}時の「${plan.anchor.title}」だから、`;
}

export function graceWhisper(plan: WakePlan, now: Date): string {
  const m = roundedMinutes(plan.toldLimit.getTime() - now.getTime());
  const opener = pick(['まだ大丈夫だよ。', 'まだ外は暗いよ〜。', 'しーっ、まだ寝てていいよ。'], now.getTime() / 60_000);
  return `${opener}${anchorLabel(plan)}あと${m}分、このままゴロゴロしてて大丈夫……`;
}

export function snoozeAccepted(minutes: number): string {
  return `りょーかい、まだ眠いね。あと${minutes}分だけ、静かに寝かせるね。おやすみ〜`;
}

export function snoozeRefused(): string {
  return 'ごめんね、もう本当にギリギリなの。いっしょに起きよう。';
}

export function wakeCall(plan: WakePlan, level: number): string {
  const reason = plan.anchor
    ? `${plan.anchor.start.getHours()}時から「${plan.anchor.title}」があるよ。`
    : '';
  if (level <= 1) return `そろそろ起きよっか。${reason}ゆっくりでいいからね。`;
  if (level === 2) return `おはよう。${reason}今起きれば、余裕で間に合うよ。`;
  return `起きて〜! ${reason}そろそろ本当に動こう!`;
}

export function goodMorning(): string {
  return 'おはよう。えらいね。今日もいってらっしゃい。';
}
