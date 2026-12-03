import { useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { clarityColors, color, font } from './tokens';
import type { ClarityEstimate, TideEvent } from '../lib/types';

export const CLARITY_STEPS: ClarityEstimate['rating'][] = ['Murky', 'Poor', 'Fair', 'Good', 'Excellent'];

/** Five-step clarity bar with the current step outlined. */
export function ClarityScale({ score }: { score: number | null }) {
  const label = score ? CLARITY_STEPS[score - 1] : 'unknown';
  return (
    <View accessibilityRole="image" accessibilityLabel={`Clarity scale: ${label}${score ? `, step ${score} of 5` : ''}`}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {clarityColors.map((c, i) => {
          const on = score === i + 1;
          return (
            <View key={c} style={{ flex: 1, padding: on ? 0 : 4.5, borderRadius: 9, borderWidth: on ? 2.5 : 0, borderColor: color.ink }}>
              <View style={{ height: 10, borderRadius: 5, backgroundColor: score ? c : color.border, margin: on ? 2 : 0 }} />
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 4, marginTop: 2 }}>
        {CLARITY_STEPS.map((s, i) => (
          <Text
            key={s}
            style={{
              flex: 1,
              textAlign: 'center',
              fontSize: 11,
              fontFamily: score === i + 1 ? font.bodyBold : font.body,
              color: score === i + 1 ? color.ink : color.muted,
            }}
          >
            {s}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Three little bars: Low = 1, Medium = 2, High = 3. */
export function ConfidenceBars({ level }: { level: ClarityEstimate['confidence'] }) {
  const n = level === 'High' ? 3 : level === 'Medium' ? 2 : 1;
  return (
    <View style={{ flexDirection: 'row', gap: 3 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: 14, height: 6, borderRadius: 3, backgroundColor: i < n ? color.estimateText : color.estimateTrack }} />
      ))}
    </View>
  );
}

/* ---------- Tide curve ---------- */

interface Anchor {
  t: number; // ms
  h: number; // ft
}

/** Smooth tide height between highs and lows (cosine between turning points). */
export function tideHeightAt(anchors: Anchor[], t: number): number {
  if (t <= anchors[0].t) return anchors[0].h;
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (t <= b.t) {
      const f = (t - a.t) / (b.t - a.t);
      return a.h + ((b.h - a.h) * (1 - Math.cos(Math.PI * f))) / 2;
    }
  }
  return anchors[anchors.length - 1].h;
}

const HOUR = 3_600_000;
const HST = -10 * HOUR;

/**
 * Tide curve for up to the next 24 hours, starting now. Built from NOAA's predicted
 * highs and lows plus the measured level right now. Fish mode shades night.
 */
export function TideCurve({
  events,
  nowLevel,
  now = Date.now(),
  variant = 'dive',
  sun,
}: {
  events: TideEvent[];
  nowLevel: number | null;
  now?: number;
  variant?: 'dive' | 'fish';
  sun?: { sunrise: string | null; sunset: string | null };
}) {
  const [width, setWidth] = useState(326);
  const fish = variant === 'fish';
  const H = fish ? 132 : 96;
  const base = fish ? 110 : 84;
  const top = fish ? 10 : 6;

  const anchors: Anchor[] = [
    ...(nowLevel != null ? [{ t: now, h: nowLevel }] : []),
    ...events.map((e) => ({ t: Date.parse(e.time), h: e.heightFt })),
  ].sort((a, b) => a.t - b.t);
  if (anchors.length < 2) return null;

  // Up to 24 h ahead, but stop at the last known turning point so the curve never goes flat.
  const start = now;
  const end = Math.max(now + 6 * HOUR, Math.min(now + 24 * HOUR, anchors[anchors.length - 1].t));

  const hs = anchors.map((a) => a.h);
  const lo = Math.min(...hs) - 0.3;
  const hi = Math.max(...hs) + 0.3;
  const x = (tm: number) => ((tm - start) / (end - start)) * width;
  const y = (h: number) => base - ((h - lo) / (hi - lo)) * (base - top - 8) - 4;

  const N = 72;
  const pts = Array.from({ length: N + 1 }, (_, i) => {
    const tm = start + ((end - start) * i) / N;
    return [x(tm), y(tideHeightAt(anchors, tm))] as const;
  });
  const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const area = `${line} L${width},${base} L0,${base} Z`;

  // Night bands (fish mode): sunset → next sunrise, repeated daily.
  const nights: [number, number][] = [];
  if (fish && sun?.sunrise && sun?.sunset) {
    const rise = Date.parse(sun.sunrise);
    const set = Date.parse(sun.sunset);
    for (let d = -1; d <= 1; d++) {
      const a = Math.max(start, set + d * 24 * HOUR);
      const b = Math.min(end, rise + (d + 1) * 24 * HOUR);
      if (b > a) nights.push([a, b]);
    }
  }

  // Hour ticks every 6 h of Hawaii time.
  const ticks: { tm: number; label: string }[] = [];
  const firstTick = Math.ceil((start + HST) / (6 * HOUR)) * 6 * HOUR - HST;
  for (let tm = firstTick; tm < end; tm += 6 * HOUR) {
    const h = new Date(tm + HST).getUTCHours();
    if (x(tm) > 30 && x(tm) < width - 20) ticks.push({ tm, label: `${h % 12 || 12}${h < 12 ? 'a' : 'p'}` });
  }

  const line_ = fish ? color.tideLineFish : color.tideLine;
  const fill = fish ? color.tideFillFish : color.tideFill;
  const nowY = y(tideHeightAt(anchors, now));

  return (
    <View onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} accessibilityRole="image" accessibilityLabel="Tide curve for the next 24 hours">
      <Svg width={width} height={H}>
        {nights.map(([a, b]) => (
          <Rect key={a} x={x(a)} y={0} width={x(b) - x(a)} height={base} fill={color.night} />
        ))}
        <Path d={area} fill={fill} />
        <Path d={line} fill="none" stroke={line_} strokeWidth={2.5} />
        <Line x1={1} y1={2} x2={1} y2={base} stroke={color.ink} strokeWidth={1.5} strokeDasharray="3 3" />
        <Circle cx={5} cy={nowY} r={5} fill={color.ink} />
        <Line x1={0} y1={base} x2={width} y2={base} stroke={color.borderStrong} strokeWidth={1} />
        {fish && (
          <>
            <SvgText x={2} y={base + 16} fontSize={11} fontWeight="700" fill={color.ink} fontFamily="Inter, sans-serif">
              now
            </SvgText>
            {ticks.map((tk) => (
              <SvgText key={tk.tm} x={x(tk.tm) - 8} y={base + 16} fontSize={11} fill={color.muted} fontFamily="Inter, sans-serif">
                {tk.label}
              </SvgText>
            ))}
          </>
        )}
      </Svg>
    </View>
  );
}
