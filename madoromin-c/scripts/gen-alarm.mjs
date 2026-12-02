// 保険アラーム用の音声 (assets/alarm.wav) を生成する。外部素材に依存しないため。
// 使い方: node scripts/gen-alarm.mjs
import { writeFileSync } from 'node:fs';

const rate = 22050;
const seconds = 2;
const n = rate * seconds;
const data = Buffer.alloc(n * 2);
for (let i = 0; i < n; i++) {
  const t = i / rate;
  // 0.15 秒鳴って 0.1 秒休む、を 4 回 → 残りは無音
  const slot = t % 0.25;
  const on = t < 1.0 && slot < 0.15;
  const v = on ? Math.sin(2 * Math.PI * 880 * t) * 0.8 : 0;
  data.writeInt16LE(Math.round(v * 32767), i * 2);
}
const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + data.length, 4);
header.write('WAVE', 8);
header.write('fmt ', 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20); // PCM
header.writeUInt16LE(1, 22); // mono
header.writeUInt32LE(rate, 24);
header.writeUInt32LE(rate * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(data.length, 40);
writeFileSync(new URL('../assets/alarm.wav', import.meta.url), Buffer.concat([header, data]));
console.log('assets/alarm.wav を生成した');
