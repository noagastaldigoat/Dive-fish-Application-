/** The Map's wind view: its data, the card for a tapped point, the hour slider and the color key. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { getWind } from '../lib/api';
import { toX, toY } from '../lib/mapView';
import { setWindUnit, useWindUnit } from '../lib/prefs';
import type { Spot } from '../lib/types';
import { WIND_STOPS, inUnit, readWind, unitWord, windAt, windColor, windTimeLabel, type WindField } from '../lib/wind';
import { Body, ChevronRight, CloseIcon, Display, Src, color, font } from '../design';

const REFRESH_MS = 10 * 60_000;
export interface WindPoint {
  lat: number;
  lon: number;
  spot?: Spot;
}

const WORDS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const dirWord = (deg: number) => WORDS[Math.round(deg / 45) % 8];

/** The wind for one hour, and the hours there are. */
export function useWind(on: boolean, time: string) {
  const [got, setGot] = useState<Record<string, WindField | null>>({});
  const [times, setTimes] = useState<string[]>([]);
  const asked = useRef(new Map<string, number>());
  const [visit, setVisit] = useState(0);
  const [active, setActive] = useState(true);
  useFocusEffect(useCallback(() => {
    setVisit((n) => n + 1);
    setActive(true);
    const t = setInterval(() => setVisit((n) => n + 1), REFRESH_MS);
    return () => {
      clearInterval(t);
      setActive(false);
    };
  }, []));
  useEffect(() => {
    if (!on) return;
    // Someone sliding through the hours only wants the one they stop on.
    const wait = setTimeout(() => {
      if (Date.now() - (asked.current.get(time) ?? 0) < REFRESH_MS - 5000) return;
      asked.current.set(time, Date.now());
      getWind(time)
        .then((r) => {
          if (!r.grid) throw new Error('no wind');
          const field = readWind(r.grid);
          setGot((m) => ({ ...m, [time]: field }));
          setTimes(r.times);
        })
        .catch(() => {
          setGot((m) => ({ ...m, [time]: null }));
          asked.current.set(time, Date.now() - REFRESH_MS + 30_000);
        });
    }, 180);
    return () => clearTimeout(wait);
  }, [on, time, visit]);
  const field = got[time];
  const state = field ? ('ok' as const) : field === null ? ('down' as const) : ('loading' as const);
  // While the next hour loads, the map keeps the last one so it doesn't blink. The card waits for the real hour.
  const last = useRef<WindField | null>(null);
  if (state !== 'loading') last.current = field ?? null;
  return { field: field ?? null, drawn: last.current, times, state, active };
}

export function WindPanel({ point, onClose, field, times, state, time, onTime }: {
  point: WindPoint | null;
  onClose: () => void;
  field: WindField | null;
  times: string[];
  state: 'ok' | 'down' | 'loading';
  time: string;
  onTime: (t: string) => void;
}) {
  return (
    <View style={{ gap: 12 }}>
      {point ? (
        <PointCard point={point} onClose={onClose} field={field} state={state} time={time} />
      ) : (
        <Body style={{ fontSize: 15 }}>{state === 'down' ? 'The National Weather Service wind map is not answering. Try again in a few minutes.' : 'Tap anywhere to see the wind there.'}</Body>
      )}
      <Hours hours={times} time={time} onTime={onTime} loading={state === 'loading'} />
    </View>
  );
}

function PointCard({ point, onClose, field, state, time }: { point: WindPoint; onClose: () => void; field: WindField | null; state: string; time: string }) {
  const unit = useWindUnit();
  const w = field && windAt(field, toX(point.lon), toY(point.lat));
  const { spot } = point;
  // Right after a forecast hour passes, the nearest one NWS still has can be up to three hours ahead: say so.
  const ahead = time === 'now' && field && Date.parse(field.time) - Date.now() > 45 * 60_000 ? `, forecast for ${windTimeLabel(field.time).replace('Today ', '')}` : '';
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Display heading style={{ fontSize: 21, lineHeight: 26 }}>{spot ? spot.name : 'Wind at this point'}</Display>
          <Src>{point.lat.toFixed(3)}, {point.lon.toFixed(3)} · {windTimeLabel(time)}{ahead}</Src>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={s.close}><CloseIcon color={color.ink} /></Pressable>
      </View>
      {w ? (
        <View accessibilityLiveRegion="polite" style={s.reading}>
          <Svg width={34} height={34} viewBox="-17 -17 34 34">
            <Path d="M0 -14L8 12L0 7L-8 12Z" fill={color.ink} transform={`rotate(${w.from + 180})`} />
          </Svg>
          <Text style={s.speed}>{inUnit(w.kt, unit)} {unitWord(unit)}</Text>
          <Text style={s.dir}>{w.gustKt === null ? '' : `gusts to ${inUnit(w.gustKt, unit)}\n`}from the {dirWord(w.from)}, {w.from}°</Text>
        </View>
      ) : (
        <Body>{state === 'loading' ? 'Loading the wind…' : state === 'down' ? 'The National Weather Service wind map is not answering. Try again in a few minutes.' : 'The forecast does not reach this far out.'}</Body>
      )}
      <Src>National Weather Service forecast, not a measurement.</Src>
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
function Hours({ hours, time, onTime, loading }: { hours: string[]; time: string; onTime: (t: string) => void; loading: boolean }) {
  const times = useMemo(() => ['now', ...hours], [hours]);
  const i = Math.max(0, times.indexOf(time));
  useEffect(() => {
    if (hours.length && !times.includes(time)) onTime('now'); // that hour has passed
  }, [hours, times, time, onTime]);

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
  const pct = (n: number) => `${(n / Math.max(1, times.length - 1)) * 100}%` as const;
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

/** The color key. Tapping it switches between knots and mph. */
export function WindKey() {
  const unit = useWindUnit();
  const other = unit === 'kt' ? 'mph' : 'kt';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Wind colors in ${unitWord(unit)}. Switch to ${unitWord(other)}`} onPress={() => setWindUnit(other)} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ gap: 2 }}>
        <View style={{ flexDirection: 'row' }}>
          {WIND_STOPS.map(([kt]) => <View key={kt} style={{ width: 22, height: 9, backgroundColor: `rgb(${windColor(kt).join(',')})` }} />)}
        </View>
        <View style={{ flexDirection: 'row' }}>
          {WIND_STOPS.map(([kt], i) => <Text key={kt} style={s.keyNum}>{inUnit(kt, unit)}{i === WIND_STOPS.length - 1 ? '+' : ''}</Text>)}
        </View>
      </View>
      <View style={s.unit}><Text style={s.unitText}>{unitWord(unit)}</Text></View>
    </Pressable>
  );
}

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
  unit: { minHeight: 28, justifyContent: 'center', borderRadius: 8, borderWidth: 1.5, borderColor: color.ink, paddingHorizontal: 8 },
  unitText: { fontFamily: font.bodySemi, fontSize: 13, color: color.ink },
  keyNum: { width: 22, fontFamily: font.bodySemi, fontSize: 10.5, lineHeight: 13, color: color.ink },
});
