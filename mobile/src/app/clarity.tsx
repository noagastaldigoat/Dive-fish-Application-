import { StyleSheet, Text, View } from 'react-native';
import { BackLink, Body, Card, CardHeader, Chip, Display, Label, Screen, Src, clarityColors, color, font } from '../design';
import { CLARITY_RANGE } from '../lib/present';

const INPUTS = [
  { title: 'Swell hitting the spot', text: 'Height, period and direction, compared with which way the spot faces. Swell stirs up sand.', live: true },
  { title: 'Official surf forecast & warnings', text: 'The NWS surf forecast for the spot’s shore. During a High Surf Warning for that shore we never rate clarity above Murky; during an advisory, never above Poor.', live: true },
  { title: 'Rain & stream flow', text: 'Stream gauges near the spot (rain gauges are coming). Brown water after storms is the biggest clarity killer.', live: true },
  { title: 'Wind', text: 'Strong onshore wind chops the surface and pushes murky water in. We use a station within 5 km of the spot when there is one, otherwise the NWS forecast.', live: true },
  { title: 'Spot history', text: 'How fast each spot usually clears, tuned with Hui O Ka Wai Ola water samples taken around Maui since 2016.', live: false },
];

const SCALE = (['Excellent', 'Good', 'Fair', 'Poor', 'Murky'] as const).map((r, i) => ({ r, c: clarityColors[4 - i] }));

export default function ClarityExplainer() {
  return (
    <Screen>
      <BackLink href="/more" />

      <View style={{ gap: 10 }}>
        <Chip tone="estimate">Estimate</Chip>
        <Display heading style={{ fontSize: 28, lineHeight: 32 }}>How we estimate water clarity</Display>
        <Body style={s.p}>
          No one measures underwater visibility at Hawaiʻi dive spots in real time. So we estimate it from things that are measured, and we tell you how sure we are.
        </Body>
      </View>

      <Card>
        <Label>What goes into it</Label>
        {INPUTS.map((x, i) => (
          <View key={x.title} style={{ flexDirection: 'row', gap: 12 }}>
            <View style={s.num}>
              <Text style={s.numText}>{i + 1}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Body style={{ fontFamily: font.bodySemi }}>{x.title}</Body>
                {!x.live && <Chip tone="forecast">Coming</Chip>}
              </View>
              <Body style={s.p}>{x.text}</Body>
            </View>
          </View>
        ))}
        <Src>Until we have spot history and diver reports, confidence stays Low.</Src>
      </Card>

      <Card>
        <Label>The scale</Label>
        {SCALE.map(({ r, c }) => (
          <View key={r} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 28, height: 10, borderRadius: 5, backgroundColor: c }} />
            <Body style={{ fontFamily: font.bodySemi, width: 84 }}>{r}</Body>
            <Body style={{ color: color.muted }}>{CLARITY_RANGE[r]}</Body>
          </View>
        ))}
        <Src>Ranges are placeholders until we calibrate against real dives.</Src>
      </Card>

      <Card>
        <Label>Confidence</Label>
        <Body style={s.p}><Text style={s.b}>High</Text> · all inputs fresh and conditions are steady.</Body>
        <Body style={s.p}><Text style={s.b}>Medium</Text> · inputs fresh, but conditions are changing (like clearing after rain).</Body>
        <Body style={s.p}><Text style={s.b}>Low</Text> · a key source is missing or old, or the spot has little history.</Body>
      </Card>

      <Card>
        <CardHeader title="Good, Fair and Rough" chip={<Chip tone="estimate">Estimate</Chip>} />
        <Body style={s.p}><Text style={s.b}>Diving</Text> · Good is clarity of 30 ft or more, surf up to 3 ft and wind under 15 mph. Rough is clarity under 15 ft, surf of 6 ft or more, or wind of 22 mph or more.</Body>
        <Body style={s.p}><Text style={s.b}>Fishing</Text> · Good is surf up to 4 ft and wind under 12 mph. Rough is surf of 7 ft or more, or wind of 20 mph or more.</Body>
        <Body style={s.p}>Everything in between is Fair. An official surf, wind or tsunami alert makes a spot Rough, and so does a flood alert for diving. Where NWS gives no surf forecast, or we could not check its alerts, we never go above Fair.</Body>
        <Src>These limits are our first proposal and have not been checked with local divers and fishers yet. Good does not mean safe.</Src>
      </Card>

      <Card>
        <Label>What it can't see</Label>
        <Body style={s.p}>
          Plankton blooms, sewage or construction runoff, a boat stirring the bottom, or a local squall. Treat the estimate as a starting point, then look for yourself.
        </Body>
      </Card>

      <Card>
        <CardHeader title="Help us get better" chip={<Chip tone="forecast">Planned</Chip>} />
        <Body style={s.p}>After a dive, tell us what you actually saw. Your reports will tune the estimate for each spot.</Body>
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  p: { fontSize: 14, lineHeight: 21, color: color.inkSoft },
  b: { fontFamily: font.bodyBold, color: color.ink },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: color.estimateBg, alignItems: 'center', justifyContent: 'center' },
  numText: { fontFamily: font.bodyBold, fontSize: 13, color: color.estimateText },
});
