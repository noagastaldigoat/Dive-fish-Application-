/** The Map's wind view: its data, the card for a tapped point, the hour slider and the color key. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { getWindGrid, getWindPoint, type WindGrid, type WindPointHour } from '../lib/api';
import type { Spot } from '../lib/types';
import { WIND_STOPS, toKnots, windAt, windColor, windFrom, windTimeLabel, windTimes } from '../lib/wind';
import { Body, ChevronRight, CloseIcon, Display, Src, color, font } from '../design';

const REFRESH_MS = 10 * 60_000;
type GridId = 'hi' | 'mo';
export interface WindPoint {
  lat: number;
  lon: number;
  spot?: Spot;
}

const WORDS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const dirWord = (deg: number) => WORDS[Math.round(deg / 45) % 8];

/** The wind for one hour: the whole chain, and the finer Maui to Oʻahu grid when zoomed in there. */
export function useWind(on: boolean, time: string, wantFine: boolean) {
  const [got, setGot] = useState<Record<string, WindGrid | null>>({});
  const asked = useRef(new Map<string, number>());
  const [visit, setVisit] = useState(0);
  const [active, setActive] = useState(true);
  useFocusEffect(useCallback(() => {
    setVisit((n) => n + 1);
    setActive(true);
    return () => setActive(false);
  }, []));
  useEffect(() => {
    if (!on) return;
    // Someone sliding through the hours only wants the one they stop on.
    const wait = setTimeout(() => {
      for (const g of (wantFine ? ['hi', 'mo'] : ['hi']) as GridId[]) {
        const key = `${g}|${time}`;
        if (Date.now() - (asked.current.get(key) ?? 0) < REFRESH_MS) continue;
        asked.current.set(key, Date.now());
        getWindGrid(g, time)
          .then((r) => r.grid ?? Promise.reject(new Error('no wind')))
          .then((grid) => setGot((m) => ({ ...m, [key]: grid })))
          .catch(() => {
            setGot((m) => ({ ...m, [key]: null }));
            asked.current.set(key, Date.now() - REFRESH_MS + 30_000);
          });
      }
    }, 180);
    return () => clearTimeout(wait);
  }, [on, time, wantFine, visit]);
  const coarse = got[`hi|${time}`];
  const fine = got[`mo|${time}`];
  const state = coarse || fine ? ('ok' as const) : coarse === null ? ('down' as const) : ('loading' as const);
  const now = { coarse: coarse ?? null, fine: fine ?? null };
  // While the next hour loads, the map keeps the last one so it doesn't blink. The card waits for the real hour.
  const last = useRef(now);
  if (state !== 'loading') last.current = now;
  return { ...now, drawn: last.current, state, active };
}

/** The NWS forecast at the tapped point, mainly for its gusts. */
function useNws(p: WindPoint | null) {
  const key = p ? `${p.lat.toFixed(2)},${p.lon.toFixed(2)}` : '';
  const [got, setGot] = useState<Record<string, WindPointHour[]>>({});
  useEffect(() => {
    if (!key || got[key]?.length) return;
    let gone = false;
    const [lat, lon] = key.split(',').map(Number);
    getWindPoint(lat, lon)
      .then((r) => r.hours, () => [])
      .then((hours) => !gone && setGot((m) => ({ ...m, [key]: hours })));
    return () => {
      gone = true;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return key ? got[key] : undefined;
}

export function WindPanel({ point, onClose, coarse, fine, state, time, onTime }: {
  point: WindPoint | null;
  onClose: () => void;
  coarse: WindGrid | null;
  fine: WindGrid | null;
  state: 'ok' | 'down' | 'loading';
  time: string;
  onTime: (t: string) => void;
}) {
  return (
    <View style={{ gap: 12 }}>
      {point ? (
        <PointCard point={point} onClose={onClose} coarse={coarse} fine={fine} state={state} time={time} />
      ) : (
        <Body style={{ fontSize: 15 }}>{state === 'down' ? 'The wind model is not answering. Try again in a few minutes.' : 'Tap anywhere to see the wind there.'}</Body>
      )}
      <Hours time={time} onTime={onTime} loading={state === 'loading'} />
    </View>
  );
}

function PointCard({ point, onClose, coarse, fine, state, time }: { point: WindPoint; onClose: () => void; coarse: WindGrid | null; fine: WindGrid | null; state: string; time: string }) {
  const w = windAt(coarse, fine, point.lat, point.lon);
  const hours = useNws(point);
  const at = time === 'now' ? Date.now() : Date.parse(time);
  // NWS hours start on the hour and cover the 60 minutes after it.
  const nws = hours?.find((h) => Date.parse(h.time) <= at && at < Date.parse(h.time) + 3_600_000);
  const from = w ? windFrom(w) : 0;
  const { spot } = point;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Display heading style={{ fontSize: 21, lineHeight: 26 }}>{spot ? spot.name : 'Wind at this point'}</Display>
          <Src>{point.lat.toFixed(3)}, {point.lon.toFixed(3)} · {windTimeLabel(time)}</Src>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={s.close}><CloseIcon color={color.ink} /></Pressable>
      </View>
      {w ? (
        <View accessibilityLiveRegion="polite" style={s.reading}>
          <Svg width={34} height={34} viewBox="-17 -17 34 34">
            <Path d="M0 -14L8 12L0 7L-8 12Z" fill={color.ink} transform={`rotate(${from + 180})`} />
          </Svg>
          <Text style={s.speed}>{Math.round(w.mph)} mph</Text>
          <Text style={s.dir}>from the {dirWord(from)}, {from}°{'\n'}{toKnots(w.mph)} knots</Text>
        </View>
      ) : (
        <Body>{state === 'loading' ? 'Loading the wind…' : 'No model wind here right now.'}</Body>
      )}
      <Body style={{ fontSize: 15 }}>
        {nws?.speedMph != null
          ? `NWS forecast here: ${nws.speedMph} mph${nws.gustMph != null ? `, gusts to ${nws.gustMph}` : ''}`
          : hours ? 'No NWS gust forecast here.' : 'Checking gusts…'}
      </Body>
      <Src>Forecasts, not measurements. Large number: University of Hawaiʻi model.</Src>
      {spot && (
        <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/spot/[id]', params: { id: spot.id } })} style={s.open}>
          <Text style={s.openText}>Open spot</Text>
          <ChevronRight color={color.onAccent} />
        </Pressable>
      )}
    </View>
  );
}

/** Three hours back or forward, or drag along three days. */
function Hours({ time, onTime, loading }: { time: string; onTime: (t: string) => void; loading: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5 * 60_000);
    return () => clearInterval(t);
  }, []);
  const times = useMemo(() => windTimes(now), [now]);
  const i = Math.max(0, times.indexOf(time));
  useEffect(() => {
    if (!times.includes(time)) onTime('now'); // that hour has passed
  }, [times, time, onTime]);

  const live = useRef({ times, onTime, w: 1, x0: 0 });
  live.current.times = times;
  live.current.onTime = onTime;
  const drag = useMemo(() => {
    const set = (x: number) => {
      const { times: t, w, onTime: f } = live.current;
      f(t[Math.max(0, Math.min(t.length - 1, Math.round((x / w) * (t.length - 1))))]);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        live.current.x0 = e.nativeEvent.locationX;
        set(live.current.x0);
      },
      onPanResponderMove: (_, g) => set(live.current.x0 + g.dx),
    });
  }, []);
  // Where each new day starts.
  const days = times.flatMap((t, n) => {
    const day = (v: string) => windTimeLabel(v).split(' ')[0];
    return n > 1 && day(t) !== day(times[n - 1]) ? [{ n, text: day(t) }] : [];
  });
  const pct = (n: number) => `${(n / (times.length - 1)) * 100}%` as const;
  const step = (d: number) => onTime(times[Math.max(0, Math.min(times.length - 1, i + d))]);
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Three hours earlier" disabled={i === 0} onPress={() => step(-1)} style={[s.step, i === 0 && { opacity: 0.35 }]}><Text style={s.stepText}>−3 h</Text></Pressable>
        <Text accessibilityLiveRegion="polite" style={s.hour}>{windTimeLabel(time)}{loading ? ' …' : ''}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Three hours later" disabled={i === times.length - 1} onPress={() => step(1)} style={[s.step, i === times.length - 1 && { opacity: 0.35 }]}><Text style={s.stepText}>+3 h</Text></Pressable>
      </View>
      <View
        {...drag.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel="Hour"
        accessibilityValue={{ min: 0, max: times.length - 1, now: i, text: windTimeLabel(time) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        onLayout={(e) => (live.current.w = e.nativeEvent.layout.width || 1)}
        style={[s.slider, webDrag]}
      >
        <View style={s.track} />
        <View style={[s.track, { width: pct(i), backgroundColor: color.accent }]} />
        {days.map((d) => (
          <View key={d.n} style={[s.day, { left: pct(d.n) }]}><Text style={s.dayText}>{d.text}</Text></View>
        ))}
        <View style={[s.thumb, { left: pct(i) }]} />
      </View>
    </View>
  );
}

export const WindKey = () => (
  <View accessible accessibilityLabel="Wind speed colors, from 0 to 40 miles an hour" style={{ gap: 2 }}>
    <View style={{ flexDirection: 'row' }}>
      {WIND_STOPS.map(([mph]) => <View key={mph} style={{ width: 27, height: 9, backgroundColor: `rgb(${windColor(mph).join(',')})` }} />)}
    </View>
    <View style={{ flexDirection: 'row' }}>
      {WIND_STOPS.map(([mph], i) => <Text key={mph} style={s.keyNum}>{mph}{i === WIND_STOPS.length - 1 ? '+' : ''}</Text>)}
      <Text style={[s.keyNum, { width: 30 }]}>mph</Text>
    </View>
  </View>
);

const webDrag = Platform.OS === 'web' ? ({ touchAction: 'none', cursor: 'pointer', userSelect: 'none' } as object) : null;

const s = StyleSheet.create({
  close: { width: 44, height: 44, marginTop: -6, marginRight: -10, alignItems: 'center', justifyContent: 'center' },
  reading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  speed: { fontFamily: font.display, fontSize: 30, lineHeight: 36, color: color.ink },
  dir: { flex: 1, fontFamily: font.bodySemi, fontSize: 15, lineHeight: 19, color: color.ink },
  open: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderRadius: 12, backgroundColor: color.accent, paddingHorizontal: 16 },
  openText: { fontFamily: font.bodySemi, fontSize: 16, color: color.onAccent },
  step: { minWidth: 64, height: 44, borderRadius: 12, borderWidth: 1.5, borderColor: color.ink, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontFamily: font.bodySemi, fontSize: 15, color: color.ink },
  hour: { flex: 1, textAlign: 'center', fontFamily: font.display, fontSize: 20, color: color.ink },
  slider: { height: 44, marginHorizontal: 10 },
  track: { position: 'absolute', left: 0, top: 11, width: '100%', height: 6, borderRadius: 3, backgroundColor: color.track, pointerEvents: 'none' },
  thumb: { position: 'absolute', top: 3, width: 22, height: 22, marginLeft: -11, borderRadius: 11, backgroundColor: color.card, borderWidth: 3, borderColor: color.ink, pointerEvents: 'none' },
  day: { position: 'absolute', top: 11, height: 30, borderLeftWidth: 1.5, borderLeftColor: color.borderStrong, paddingLeft: 5, justifyContent: 'flex-end', pointerEvents: 'none' },
  dayText: { fontFamily: font.body, fontSize: 13, lineHeight: 16, color: color.muted },
  keyNum: { width: 27, fontFamily: font.bodySemi, fontSize: 11, lineHeight: 13, color: color.ink },
});
