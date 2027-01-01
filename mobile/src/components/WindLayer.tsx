import { StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { WindGrid } from '../lib/api';
import { toLat, toLon, type Size, type View } from '../lib/mapView';
import { windAt, windColor } from '../lib/wind';

const GAP = 30;

/** iPhone and Android builds: still streaks, colored by speed. The web app (WindLayer.web.tsx) moves them. */
export function WindLayer({ view, size, coarse, fine }: { view: View; size: Size; coarse: WindGrid | null; fine: WindGrid | null; active: boolean }) {
  const streaks = [];
  for (let y = GAP / 2; y < size.h; y += GAP)
    for (let x = GAP / 2; x < size.w; x += GAP) {
      const w = windAt(coarse, fine, toLat(view.y + (y - size.h / 2) / view.k), toLon(view.x + (x - size.w / 2) / view.k));
      if (!w) continue;
      const len = (3 + Math.min(34, w.mph * 1.15)) / 2;
      streaks.push({ d: `M${x - w.e * len} ${y + w.n * len}L${x + w.e * len} ${y - w.n * len}`, c: `rgb(${windColor(w.mph).join(',')})` });
    }
  return (
    <Svg width={size.w} height={size.h} style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
      {streaks.map(({ d }, i) => <Path key={i} d={d} stroke="#FFFFFF" strokeWidth={5} strokeLinecap="round" />)}
      {streaks.map(({ d, c }, i) => <Path key={`c${i}`} d={d} stroke={c} strokeWidth={3} strokeLinecap="round" />)}
    </Svg>
  );
}
