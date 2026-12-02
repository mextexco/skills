// 就寝中の画面。時計は表示しない。真っ暗な画面に、長押しの「起きた」だけ置く。

import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAudioRecorder, RecordingPresets } from 'expo-audio';
import { File } from 'expo-file-system';
import { MotionDetector } from './core/motion';
import { initialState, step, type Action, type AgentEvent, type Phase } from './core/agent';
import type { WakePlan } from './core/wakePlan';
import * as D from './services/device';
import { C } from './theme';

// 夜通し録音しても容量を食わない設定(音声は朝に破棄する)
const NIGHT_RECORDING = {
  ...RecordingPresets.LOW_QUALITY,
  sampleRate: 8000,
  numberOfChannels: 1,
  bitRate: 12000,
};

const FALLBACK_AFTER_HARD_MS = 10 * 60_000;
const TICK_MS = 15_000;

export function NightSession({ plan, onFinish }: { plan: WakePlan; onFinish: () => void }) {
  const recorder = useAudioRecorder(NIGHT_RECORDING);
  const agent = useRef(initialState(plan));
  const [phase, setPhase] = useState<Phase>('sleeping');
  const [lastEvent, setLastEvent] = useState('');
  const awakeRef = useRef<() => void>(() => {});

  useEffect(() => {
    let alive = true;
    const detector = new MotionDetector();

    const run = (actions: Action[]) => {
      for (const a of actions) {
        if (a.type === 'speak') D.say(a.text, a.volume);
        else if (a.type === 'stopSpeech') D.hush();
        else if (a.type === 'alarmOn') D.alarmOn();
        else if (a.type === 'alarmOff') D.alarmOff();
        else if (a.type === 'finish') finish();
      }
    };

    const dispatch = (e: AgentEvent) => {
      if (!alive) return;
      const r = step(agent.current, e);
      if (e.type !== 'tick' || r.actions.length || r.state.phase !== agent.current.phase) {
        console.log(`[madoromin] ${e.type} phase=${r.state.phase} actions=${r.actions.map((a) => a.type).join(',')}`);
      }
      if (r.state.phase === 'waking' && agent.current.phase !== 'waking') D.brightenForWake();
      if (r.state.phase === 'sleeping' && agent.current.phase === 'waking') D.enterNightScreen();
      agent.current = r.state;
      setPhase(r.state.phase);
      if (e.type !== 'tick') setLastEvent(e.type);
      run(r.actions);
    };

    // tick はセンサー受信(10Hz)とタイマーの両方から出す(どちらかが止まっても動くように)。
    let lastTick = 0;
    let lastBeat = 0;
    const tick = (now: number) => {
      if (now - lastTick < TICK_MS) return;
      lastTick = now;
      if (now - lastBeat >= 60_000) {
        lastBeat = now;
        console.log('[madoromin] heartbeat');
      }
      dispatch({ type: 'tick', now });
    };

    const finish = async () => {
      alive = false;
      await D.cancelFallback();
      D.leaveNightScreen();
      try {
        await recorder.stop();
        if (recorder.uri) new File(recorder.uri).delete();
      } catch {}
      setTimeout(onFinish, 4000); // おはようの声を言い終わるまで待つ
    };

    (async () => {
      // Android は裏に回るとセンサーとタイマーが止まるため、画面を消さずに前面で待機する
      await D.enterNightScreen();
      await D.configureNightAudio();
      await recorder.prepareToRecordAsync();
      recorder.record();
      await D.scheduleFallback(new Date(plan.hardLimit.getTime() + FALLBACK_AFTER_HARD_MS));
    })();

    const unsub = D.subscribeMotion((s) => {
      for (const ev of detector.push(s)) dispatch({ type: ev.type, now: ev.t });
      tick(s.t);
    });
    const timer = setInterval(() => tick(Date.now()), TICK_MS);

    awakeRef.current = () => dispatch({ type: 'awake', now: Date.now() });

    return () => {
      alive = false;
      unsub();
      clearInterval(timer);
      D.hush();
      D.alarmOff();
      D.leaveNightScreen();
    };
  }, []);

  const bright = phase === 'waking' || phase === 'alarm';

  return (
    <View style={[styles.root, bright && styles.bright]}>
      <Text style={styles.hint}>
        {phase === 'sleeping' ? 'おやすみ中。画面は消さずに伏せて置いてね' : 'おはよう'}
      </Text>
      {__DEV__ && <Text style={styles.debug}>{`phase: ${phase} / last: ${lastEvent}`}</Text>}
      <Pressable
        onLongPress={() => awakeRef.current()}
        delayLongPress={800}
        style={({ pressed }) => [styles.awake, pressed && styles.awakePressed]}
      >
        <Text style={styles.awakeText}>起きた(長押し)</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 80 },
  bright: { backgroundColor: C.bg },
  hint: { color: C.dim, fontSize: 13, marginBottom: 24 },
  debug: { color: C.dim, fontSize: 11, marginBottom: 12 },
  awake: { borderColor: C.accentDim, borderWidth: 1, borderRadius: 999, paddingVertical: 18, paddingHorizontal: 40 },
  awakePressed: { backgroundColor: C.accentDim },
  awakeText: { color: C.accentDim, fontSize: 16 },
});
