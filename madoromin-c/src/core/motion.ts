// 加速度センサーの生データから「もぞもぞ(stir)」と「ポンポン(tap)」を検出する。
// スマホは枕元か布団の上に置く前提。
//
// - stir: 一定時間静かだった後に、持続的な動きが出たとき(浅い眠り・寝返り)
// - tap : 鋭いスパイクが 2 回、短い間隔で来たとき(枕をポンポン叩く)
//         寝返りのような持続的な動きの最中のスパイクは tap とみなさない。

export type Sample = { x: number; y: number; z: number; t: number }; // t: ms
export type MotionEvent = { type: 'stir' | 'tap'; t: number };

export type MotionConfig = {
  tapThreshold: number; // スパイク判定の加速度差 (g)
  tapMinGapMs: number; // 2 回のスパイクの最小間隔
  tapMaxGapMs: number; // 2 回のスパイクの最大間隔
  activityThreshold: number; // 「動いている」とみなす平均加速度差 (g)
  activityWindowMs: number; // 動きの平均をとる窓
  quietBeforeStirMs: number; // stir と判定する前に必要な静かな時間
  stirCooldownMs: number; // stir を連続で出さない間隔
};

export const DEFAULT_MOTION: MotionConfig = {
  tapThreshold: 0.35,
  tapMinGapMs: 120,
  tapMaxGapMs: 700,
  activityThreshold: 0.03,
  activityWindowMs: 4000,
  quietBeforeStirMs: 10 * 60_000,
  stirCooldownMs: 15 * 60_000,
};

export class MotionDetector {
  private prev: Sample | null = null;
  private deltas: { d: number; t: number }[] = [];
  private lastActiveAt: number | null = null;
  private quietSince: number | null = null;
  private lastStirAt = -Infinity;
  private lastSpikeAt: number | null = null;

  constructor(private cfg: MotionConfig = DEFAULT_MOTION) {}

  /** 1 サンプル入力し、検出したイベントを返す */
  push(s: Sample): MotionEvent[] {
    const out: MotionEvent[] = [];
    if (!this.prev) {
      this.prev = s;
      this.quietSince = s.t;
      return out;
    }
    const d = Math.hypot(s.x - this.prev.x, s.y - this.prev.y, s.z - this.prev.z);
    this.prev = s;

    // 窓内の平均で「持続的な動き」を測る(スパイク自身は除外して寝返りと区別)
    const isSpike = d >= this.cfg.tapThreshold;
    this.deltas.push({ d: isSpike ? 0 : d, t: s.t });
    while (this.deltas.length && this.deltas[0].t < s.t - this.cfg.activityWindowMs) {
      this.deltas.shift();
    }
    const activity = this.deltas.reduce((a, b) => a + b.d, 0) / this.deltas.length;
    const active = activity >= this.cfg.activityThreshold;

    // --- tap ---
    if (isSpike && !active) {
      if (this.lastSpikeAt !== null) {
        const gap = s.t - this.lastSpikeAt;
        if (gap >= this.cfg.tapMinGapMs && gap <= this.cfg.tapMaxGapMs) {
          out.push({ type: 'tap', t: s.t });
          this.lastSpikeAt = null;
          return out; // tap は stir の起点にしない
        }
        // 最小間隔未満は同じ叩きの余震として無視
        if (gap < this.cfg.tapMinGapMs) return out;
      }
      this.lastSpikeAt = s.t;
    } else if (this.lastSpikeAt !== null && s.t - this.lastSpikeAt > this.cfg.tapMaxGapMs) {
      this.lastSpikeAt = null;
    }

    // --- stir ---
    if (active) {
      const quietFor = this.quietSince === null ? 0 : s.t - this.quietSince;
      if (
        this.lastActiveAt === null &&
        quietFor >= this.cfg.quietBeforeStirMs &&
        s.t - this.lastStirAt >= this.cfg.stirCooldownMs
      ) {
        out.push({ type: 'stir', t: s.t });
        this.lastStirAt = s.t;
      }
      this.lastActiveAt = s.t;
      this.quietSince = null;
    } else {
      if (this.quietSince === null) this.quietSince = s.t;
      this.lastActiveAt = null;
    }
    return out;
  }
}
