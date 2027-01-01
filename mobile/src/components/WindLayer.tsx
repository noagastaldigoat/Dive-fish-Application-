import { StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { Size, View } from '../lib/mapView';
import { windAt, windColor, type WindField } from '../lib/wind';

const GAP = 30;

/** iPhone and Android builds: still streaks, colored by speed. The web app (WindLayer.web.tsx) moves them. */
export function WindLayer({ view, size, field }: { view: View; size: Size; field: WindField | null; active: boolean }) {
  const streaks = [];
  for (let y = GAP / 2; y < size.h; y += GAP)
    for (let x = GAP / 2; x < size.w; x += GAP) {
      const w = field && windAt(field, view.x + (x - size.w / 2) / view.k, view.y + (y - size.h / 2) / view.k);
      if (!w) continue;
      const len = (3 + Math.min(34, w.kt * 1.35)) / 2;
      streaks.push({ d: `M${x - w.e * len} ${y + w.n * len}L${x + w.e * len} ${y - w.n * len}`, c: `rgb(${windColor(w.kt).join(',')})` });
    }
  return (
    <Svg width={size.w} height={size.h} style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
      {streaks.map(({ d }, i) => <Path key={i} d={d} stroke="#FFFFFF" strokeWidth={5} strokeLinecap="round" />)}
      {streaks.map(({ d, c }, i) => <Path key={`c${i}`} d={d} stroke={c} strokeWidth={3} strokeLinecap="round" />)}
    </Svg>
  );
}
