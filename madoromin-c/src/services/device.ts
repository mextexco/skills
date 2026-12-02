// OS 機能との接続部分。コアロジック (src/core) はここを知らない。

import { Platform } from 'react-native';
import { Accelerometer } from 'expo-sensors';
import * as Speech from 'expo-speech';
import * as Calendar from 'expo-calendar';
import * as Notifications from 'expo-notifications';
import * as Brightness from 'expo-brightness';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { createAudioPlayer, setAudioModeAsync, requestRecordingPermissionsAsync, type AudioPlayer } from 'expo-audio';
import type { CalendarEvent } from '../core/wakePlan';
import type { Sample } from '../core/motion';

// ---------- 権限 ----------
export async function requestAllPermissions() {
  const [mic, cal, notif] = await Promise.all([
    requestRecordingPermissionsAsync(),
    Calendar.requestCalendarPermissions(),
    Notifications.requestPermissionsAsync(),
  ]);
  return { mic: mic.granted, calendar: cal.granted, notifications: notif.granted };
}

// ---------- 夜通し動かすための音声セッション ----------
// バックグラウンド録音を有効にすると、iOS はアプリを停止せず、
// Android はフォアグラウンドサービスとして動き続ける。録音自体は端末内のみで、朝に破棄する。
export async function configureNightAudio() {
  await setAudioModeAsync({
    allowsRecording: true,
    allowsBackgroundRecording: true,
    shouldPlayInBackground: true,
    interruptionMode: 'mixWithOthers',
    shouldRouteThroughEarpiece: false,
  });
}

// ---------- 加速度センサー ----------
export function subscribeMotion(onSample: (s: Sample) => void) {
  Accelerometer.setUpdateInterval(100); // 10Hz
  const sub = Accelerometer.addListener(({ x, y, z }) => onSample({ x, y, z, t: Date.now() }));
  return () => sub.remove();
}

// ---------- 声 ----------
export function say(text: string, volume: number) {
  Speech.stop();
  Speech.speak(text, {
    language: 'ja-JP',
    rate: 0.9,
    pitch: 1.1,
    volume,
    // iOS: アプリの音声セッションを使い、録音(夜通しの稼働)を止めない
    useApplicationAudioSession: Platform.OS === 'ios',
  });
}

export function hush() {
  Speech.stop();
}

// ---------- 保険アラーム ----------
let alarmPlayer: AudioPlayer | null = null;

export function alarmOn() {
  if (!alarmPlayer) alarmPlayer = createAudioPlayer(require('../../assets/alarm.wav'));
  alarmPlayer.loop = true;
  alarmPlayer.volume = 1;
  alarmPlayer.play();
}

export function alarmOff() {
  alarmPlayer?.pause();
}

// アプリが OS に落とされても鳴る最後の砦(ローカル通知)。
// 注: iOS の通常通知はマナーモードで無音になる。AlarmKit 対応は次の段階。
const CHANNEL = 'madoromin-alarm';

export async function scheduleFallback(at: Date) {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: '起床の保険アラーム',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      vibrationPattern: [0, 800, 400, 800],
      bypassDnd: true,
    });
  }
  await Notifications.cancelAllScheduledNotificationsAsync();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'まどろみん C',
      body: 'もう本当に時間だよ! 起きて〜!',
      sound: 'default',
      interruptionLevel: 'timeSensitive',
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: at,
      channelId: CHANNEL,
      delivery: 'alarmClock', // Android: 省電力で遅延させない
    },
  });
}

export async function cancelFallback() {
  await Notifications.cancelAllScheduledNotificationsAsync();
}

// ---------- カレンダー ----------
export async function upcomingEvents(now: Date): Promise<CalendarEvent[]> {
  const calendars = await Calendar.getCalendars();
  if (!calendars.length) return [];
  const end = new Date(now.getTime() + 24 * 3600_000);
  const events = await Calendar.listEvents(calendars, now, end);
  return events.map((e) => ({
    title: e.title || '予定',
    start: new Date(e.startDate),
    allDay: !!e.allDay,
  }));
}

// ---------- 夜の画面 ----------
// Android は裏に回るとセンサーとタイマーが止まるため、夜の間はアプリを前面に置いたまま
// 画面を点けっぱなしにする。画面は真っ黒・最低輝度(有機 EL なのでほぼ光らない)。
let savedBrightness: number | null = null;

export async function enterNightScreen() {
  await activateKeepAwakeAsync('night');
  try {
    savedBrightness = await Brightness.getBrightnessAsync();
    await Brightness.setBrightnessAsync(0);
  } catch {}
}

export async function leaveNightScreen() {
  deactivateKeepAwake('night');
  try {
    if (Platform.OS === 'android') await Brightness.restoreSystemBrightnessAsync();
    else if (savedBrightness !== null) await Brightness.setBrightnessAsync(savedBrightness);
  } catch {}
}

/** 起こすときは画面を少し明るくする */
export async function brightenForWake() {
  try {
    await Brightness.setBrightnessAsync(0.3);
  } catch {}
}
