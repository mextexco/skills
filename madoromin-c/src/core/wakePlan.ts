// 起床リミットの逆算。予定開始 − 移動 − 支度 = 本当のリミット(hardLimit)。
// ユーザーに伝えるのは、そこから隠しバッファを引いた toldLimit。
// 二度寝されても hardLimit までは隠しバッファで吸収できる。

export type Settings = {
  prepMinutes: number; // 支度にかかる時間
  commuteMinutes: number; // 移動時間
  hiddenBufferMinutes: number; // 伝えずに確保しておく余裕
  defaultWake: string; // 予定がない日の起床時刻 "HH:MM"
};

export const DEFAULT_SETTINGS: Settings = {
  prepMinutes: 45,
  commuteMinutes: 30,
  hiddenBufferMinutes: 10,
  defaultWake: '07:30',
};

export type CalendarEvent = { title: string; start: Date; allDay: boolean };

export type WakePlan = {
  hardLimit: Date;
  toldLimit: Date;
  anchor: { title: string; start: Date } | null; // 逆算の起点にした予定
};

const MIN = 60_000;

/** 次に来る "HH:MM"(now より後で最も近い時刻) */
export function nextOccurrence(hhmm: string, now: Date): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d;
}

/**
 * now から 20 時間以内の最初の(終日でない)予定を起点に逆算する。
 * 予定がない、または予定起点のリミットが既に過ぎている場合は defaultWake を使う。
 */
export function computeWakePlan(
  events: CalendarEvent[],
  settings: Settings,
  now: Date,
): WakePlan {
  const horizon = now.getTime() + 20 * 60 * MIN;
  const lead = (settings.prepMinutes + settings.commuteMinutes) * MIN;

  const anchor = events
    .filter((e) => !e.allDay)
    .filter((e) => e.start.getTime() - lead > now.getTime())
    .filter((e) => e.start.getTime() <= horizon)
    .sort((a, b) => a.start.getTime() - b.start.getTime())[0];

  const hardLimit = anchor
    ? new Date(anchor.start.getTime() - lead)
    : nextOccurrence(settings.defaultWake, now);

  // 隠しバッファを引いた結果が now より前になるなら now に寄せる
  const told = Math.max(hardLimit.getTime() - settings.hiddenBufferMinutes * MIN, now.getTime());

  return {
    hardLimit,
    toldLimit: new Date(told),
    anchor: anchor ? { title: anchor.title, start: anchor.start } : null,
  };
}
