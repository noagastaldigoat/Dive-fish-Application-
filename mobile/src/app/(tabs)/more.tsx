import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Body, ChevronRight, Disclaimer, Display, FishIcon, InfoIcon, SearchIcon, Screen, UserIcon, WarnIcon, color, font } from '../../design';
import { useAuth } from '../../lib/auth';

export default function More() {
  const { email } = useAuth();
  const rows = [
    { Icon: WarnIcon, title: 'Official warnings', sub: 'National Weather Service, Honolulu', go: () => Linking.openURL('https://www.weather.gov/hfo/') },
    { Icon: FishIcon, title: 'Fishing rules', sub: 'State sizes, seasons and closed areas', go: () => Linking.openURL('https://dlnr.hawaii.gov/dar/fishing/fishing-regulations/') },
    { Icon: SearchIcon, title: 'How we estimate', sub: 'Water clarity, and Good, Fair or Rough', go: () => router.push('/clarity') },
    { Icon: InfoIcon, title: 'Sources and safety', sub: 'Where every number comes from', go: () => router.push('/about') },
    { Icon: UserIcon, title: email ? 'Your account' : 'Sign in', sub: email ?? 'Optional. Everything works without it', go: () => router.push('/account') },
  ];
  return (
    <Screen top={24}>
      <Display heading style={{ fontSize: 30, lineHeight: 33 }}>More</Display>
      <View style={s.list}>
        {rows.map(({ Icon, title, sub, go }, i) => (
          <Pressable key={title} accessibilityRole="link" onPress={go} style={[s.row, i > 0 && s.line]}>
            <Icon color={color.ink} size={22} />
            <View style={{ flex: 1 }}>
              <Body style={{ fontFamily: font.bodySemi, fontSize: 16 }}>{title}</Body>
              <Body style={{ fontSize: 14, color: color.muted }}>{sub}</Body>
            </View>
            <ChevronRight color={color.muted} />
          </Pressable>
        ))}
      </View>
      <Disclaimer>Planning info only, not a safety guarantee. Always check conditions in person.</Disclaimer>
    </Screen>
  );
}

const s = StyleSheet.create({
  list: { backgroundColor: color.card, borderWidth: 1, borderColor: color.border, borderRadius: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 64, paddingHorizontal: 14, paddingVertical: 8 },
  line: { borderTopWidth: 1, borderTopColor: color.border },
});
