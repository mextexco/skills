import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { computeWakePlan, type Settings, type WakePlan } from './src/core/wakePlan';
import { loadSettings, saveSettings } from './src/services/settings';
import { requestAllPermissions, upcomingEvents } from './src/services/device';
import { NightSession } from './src/NightSession';
import { C } from './src/theme';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

const hm = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [plan, setPlan] = useState<WakePlan | null>(null);
  const [perm, setPerm] = useState<string>('');
  const [night, setNight] = useState<WakePlan | null>(null);

  const refresh = useCallback(async (s: Settings) => {
    const now = new Date();
    let events: Awaited<ReturnType<typeof upcomingEvents>> = [];
    try {
      events = await upcomingEvents(now);
    } catch {}
    setPlan(computeWakePlan(events, s, now));
  }, []);

  useEffect(() => {
    (async () => {
      const p = await requestAllPermissions();
      const missing = [!p.mic && 'マイク', !p.calendar && 'カレンダー', !p.notifications && '通知'].filter(Boolean);
      setPerm(missing.length ? `未許可: ${missing.join('・')}` : '');
      const s = await loadSettings();
      setSettings(s);
      await refresh(s);
    })();
  }, [refresh]);

  const update = (key: keyof Settings, value: string) => {
    if (!settings) return;
    const next = { ...settings, [key]: key === 'defaultWake' ? value : Number(value) || 0 };
    setSettings(next);
    saveSettings(next);
    refresh(next);
  };

  // 動作確認用: 30 秒後に起こし始め、リミットは 4 分後(スヌーズも試せる)
  const quickTest = () => {
    const now = Date.now();
    setNight({ toldLimit: new Date(now + 30_000), hardLimit: new Date(now + 4 * 60_000), anchor: null });
  };

  if (night) {
    return (
      <>
        <StatusBar hidden />
        <NightSession plan={night} onFinish={() => setNight(null)} />
      </>
    );
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <StatusBar style="light" />
      <Text style={styles.title}>まどろみん C</Text>
      <Text style={styles.sub}>アラームは鳴らさない。時計も見せない。</Text>

      {!!perm && <Text style={styles.warn}>{perm}</Text>}

      {plan && (
        <View style={styles.card}>
          <Text style={styles.label}>明日の起床リミット</Text>
          <Text style={styles.big}>{hm(plan.hardLimit)}</Text>
          <Text style={styles.note}>
            {plan.anchor
              ? `起点: ${hm(plan.anchor.start)}「${plan.anchor.title}」`
              : '予定なし → 既定の起床時刻'}
          </Text>
          <Text style={styles.note}>朝は時刻を言わず「あと何分」だけを伝える。</Text>
        </View>
      )}

      {settings && (
        <View style={styles.card}>
          <Field label="支度(分)" value={String(settings.prepMinutes)} onChange={(v) => update('prepMinutes', v)} />
          <Field label="移動(分)" value={String(settings.commuteMinutes)} onChange={(v) => update('commuteMinutes', v)} />
          <Field
            label="隠しバッファ(分)"
            value={String(settings.hiddenBufferMinutes)}
            onChange={(v) => update('hiddenBufferMinutes', v)}
          />
          <Field label="予定なしの日の起床" value={settings.defaultWake} onChange={(v) => update('defaultWake', v)} numeric={false} />
        </View>
      )}

      <Pressable style={styles.primary} onPress={() => plan && setNight(plan)}>
        <Text style={styles.primaryText}>おやすみ</Text>
      </Pressable>
      <Pressable style={styles.secondary} onPress={quickTest}>
        <Text style={styles.secondaryText}>30秒後に起こすテスト</Text>
      </Pressable>

      <Text style={styles.help}>
        スマホは枕元か布団の上に置き、充電しながら画面を伏せる。電源ボタンで画面を消さないこと(真っ黒な画面のまま待機する)。{'\n'}
        ・もぞもぞ動く → 「あと何分寝ていいか」を小声で伝える{'\n'}
        ・枕をポンポン → 静かにする/起こし始めた後なら少し延長{'\n'}
        ・起きたら「起きた」を長押し
      </Text>
    </ScrollView>
  );
}

function Field(props: { label: string; value: string; onChange: (v: string) => void; numeric?: boolean }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{props.label}</Text>
      <TextInput
        style={styles.input}
        defaultValue={props.value}
        onEndEditing={(e) => props.onChange(e.nativeEvent.text)}
        keyboardType={props.numeric === false ? 'numbers-and-punctuation' : 'number-pad'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { padding: 24, paddingTop: 72, gap: 16 },
  title: { color: C.accent, fontSize: 30, fontWeight: '700', fontFamily: 'Menlo' },
  sub: { color: C.text, fontSize: 13 },
  warn: { color: '#ffb347', fontSize: 13 },
  card: { backgroundColor: C.panel, borderRadius: 12, padding: 16, gap: 6, borderColor: C.accentDim, borderWidth: 1 },
  label: { color: C.dim, fontSize: 12 },
  big: { color: C.accent, fontSize: 40, fontFamily: 'Menlo' },
  note: { color: C.text, fontSize: 12 },
  field: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  fieldLabel: { color: C.text, fontSize: 14 },
  input: {
    color: C.accent,
    borderColor: C.accentDim,
    borderWidth: 1,
    borderRadius: 6,
    minWidth: 80,
    paddingHorizontal: 10,
    paddingVertical: 6,
    textAlign: 'right',
    fontFamily: 'Menlo',
  },
  primary: { backgroundColor: C.accent, borderRadius: 999, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
  primaryText: { color: C.bg, fontSize: 18, fontWeight: '700' },
  secondary: { borderColor: C.accentDim, borderWidth: 1, borderRadius: 999, paddingVertical: 12, alignItems: 'center' },
  secondaryText: { color: C.accentDim, fontSize: 14 },
  help: { color: C.dim, fontSize: 12, lineHeight: 20, marginTop: 8 },
});
