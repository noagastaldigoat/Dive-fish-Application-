/** Pieces shared by Home and Favorites: the rating dot, the time strip and the key. */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { OutlookSlot, Rating } from '../lib/types';
import { slotLabel } from '../lib/rank';
import { color, font, ratingColor } from '../design';

export const RatingDot = ({ rating, size = 12 }: { rating: Rating | null; size?: number }) => (
  <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 1.5, borderColor: color.ink, backgroundColor: rating ? ratingColor[rating].bg : color.card }} />
);

/** Now and the next planning hours. The bar shows the best rating on the island then. */
export function TimeStrip({ slots, selected, onSelect, rating }: {
  slots: Pick<OutlookSlot, 'time' | 'now'>[];
  selected: string;
  onSelect: (key: string) => void;
  /** Left out when no island is in view, so there is nothing to rate. */
  rating?: (key: string) => Rating | null;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Time" style={{ flexDirection: 'row', gap: 4 }}>
      {slots.map((o) => {
        const key = o.now ? 'now' : o.time;
        const on = key === selected;
        const { top, day } = slotLabel(o);
        const r = rating?.(key) ?? null;
        return (
          <Pressable
            key={key}
            onPress={() => onSelect(key)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${day} ${top}${!rating ? '' : r ? `, best rating ${r}` : ', not rated'}`}
            style={[s.slot, on && { backgroundColor: color.accent, borderColor: color.accent }]}
          >
            <Text style={[s.slotText, on && { color: color.onAccent }]}>{top}</Text>
            <Text style={[s.day, on && { color: color.onAccent }]}>{day}</Text>
            {rating && <View style={[s.bar, { backgroundColor: r ? ratingColor[r].bg : 'transparent' }, !r && s.barEmpty]} />}
          </Pressable>
        );
      })}
    </View>
  );
}

export const RatingKey = () => (
  <View style={{ flexDirection: 'row', gap: 14 }}>
    {(['Good', 'Fair', 'Rough'] as const).map((r) => (
      <View key={r} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 22, height: 14, borderRadius: 4, backgroundColor: ratingColor[r].bg }} />
        <Text style={s.key}>{r}</Text>
      </View>
    ))}
  </View>
);

const s = StyleSheet.create({
  slot: { flex: 1, minWidth: 0, height: 62, borderRadius: 10, borderWidth: 1, borderColor: color.border, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center' },
  slotText: { fontFamily: font.bodySemi, fontSize: 14, lineHeight: 18, color: color.ink },
  day: { fontFamily: font.body, fontSize: 12, lineHeight: 16, color: color.muted },
  bar: { width: 34, height: 7, marginTop: 4, borderRadius: 4 },
  barEmpty: { borderWidth: 1, borderColor: color.borderStrong, borderStyle: 'dashed' },
  key: { fontFamily: font.body, fontSize: 14, color: color.ink },
});
