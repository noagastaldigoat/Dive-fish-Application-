import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, usePathname, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HomeIcon, MapIcon, MenuIcon, StarIcon, color, font } from '../design';

/** Alerts joins when that page is built. */
const TABS = [
  { href: '/', label: 'Home', Icon: HomeIcon },
  { href: '/map', label: 'Map', Icon: MapIcon },
  { href: '/favorites', label: 'Favorites', Icon: StarIcon },
  { href: '/more', label: 'More', Icon: MenuIcon },
] as const;

/**
 * The bottom menu. It sits under every screen, spot pages included, so it is
 * drawn once by the root layout rather than by the tab navigator.
 */
export function TabBar() {
  const path = usePathname();
  const { bottom } = useSafeAreaInsets();

  const go = (href: Href) => {
    if (router.canDismiss()) router.dismissAll(); // close the spot or info page on top first
    if (path !== href) router.navigate(href);
  };

  return (
    <View role="navigation" accessibilityLabel="Main" style={[s.bar, { paddingBottom: Math.max(bottom, 6) }]}>
      <View style={s.row}>
        {TABS.map(({ href, label, Icon }) => {
          const on = path === href;
          return (
            <Pressable key={href} onPress={() => go(href)} accessibilityRole="link" aria-current={on ? 'page' : undefined} style={[s.tab, on && s.tabOn]}>
              <Icon color={on ? color.ink : color.muted} />
              <Text style={[s.label, on && s.labelOn]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  bar: { backgroundColor: color.card, borderTopWidth: 1, borderTopColor: color.border },
  row: { flexDirection: 'row', width: '100%', maxWidth: 480, alignSelf: 'center' },
  tab: { flex: 1, height: 58, alignItems: 'center', justifyContent: 'center', gap: 3, borderTopWidth: 3, borderTopColor: 'transparent' },
  tabOn: { borderTopColor: color.ink },
  label: { fontFamily: font.body, fontSize: 13, color: color.muted },
  labelOn: { fontFamily: font.bodySemi, color: color.ink },
});
