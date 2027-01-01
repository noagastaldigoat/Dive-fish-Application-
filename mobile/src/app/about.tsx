import { StyleSheet, Text, View } from 'react-native';
import { BackLink, Body, Card, Chip, Display, Label, Screen, color, font } from '../design';

const SOURCES = [
  ['CDIP / NDBC wave buoys', "Measured swell every 30 min. At the end of 2026 only the Oʻahu buoys were reporting; the ones off Kauaʻi, Maui, Lānaʻi and Hilo were not, and Kona and Kohala have none. Those spots lead with the wave model below."],
  ['NOAA tides', 'High and low tide predictions from the NOAA station closest to each spot. Measured water level comes from the nearest tide gauge on the same island; Molokaʻi and Lānaʻi have none.'],
  ['NWS surf forecast', 'The official surf height forecast for each shore of Kauaʻi, Oʻahu, Maui and Hawaiʻi Island, issued twice a day. Face height on exposed shores, the number lifeguards and locals use. NWS does not issue one for Molokaʻi or Lānaʻi.'],
  ['Sun & moon', 'Sunrise, sunset and moon phase, calculated for each spot.'],
  ['PacIOOS SWAN', 'Wave model for each spot, about 500 m detail: the swell actually reaching that bay. Used for clarity wherever no local buoy is reporting, and for the swell arrows on the map.'],
  ['UH wind model', 'The wind view on the map: the University of Hawaiʻi WRF model through PacIOOS, every hour, 6 km detail for all islands and 2 km from Maui to Oʻahu. It has no gusts, so those come from NWS.'],
  ['NWS Honolulu', 'Hourly wind forecast with gusts for each spot, and the official High Surf, Wind, Flood and Small Craft watches, warnings and advisories for each spot\'s shore and coastal waters.'],
  ['Wind stations', 'Measured wind and gusts from the nearest reporting station on the same island.'],
  ['USGS stream gauges', 'Stream flow near each spot, turned into a runoff level and used in the clarity estimate. NWS rain gauges are coming.'],
  ['Hui O Ka Wai Ola (coming)', 'Water-quality samples around Maui, used to tune the clarity estimate. Not live.'],
] as const;

const CREDITS = [
  'Data provided by PacIOOS (www.pacioos.org), which is a part of the U.S. Integrated Ocean Observing System (IOOS®), funded in part by National Oceanic and Atmospheric Administration (NOAA) Awards #NA21NOS0120091 and #NA26NOSX012C0015.',
  'Hawaiʻi wave buoys are operated by the Coastal Data Information Program (CDIP), Scripps Institution of Oceanography, with PacIOOS, and distributed by the NOAA National Data Buoy Center.',
  'Tides and water levels: NOAA National Ocean Service, Center for Operational Oceanographic Products and Services (CO-OPS).',
  'Wind, forecasts and alerts: NOAA National Weather Service, Honolulu.',
  'Wind stations: Hawaiʻi Mesonet (University of Hawaiʻi) and NOAA, via the National Weather Service.',
  'Stream flow: U.S. Geological Survey (USGS) Water Data.',
  'Map coastline: GSHHG, Paul Wessel and Walter H. F. Smith, GNU LGPL. Not for navigation.',
  'Satellite and road maps: USGS The National Map, with photos from USDA and USGS. The photos are older and do not show current conditions.',
] as const;

export default function About() {
  return (
    <Screen>
      <BackLink href="/more" />
      <Display heading style={{ fontSize: 30, lineHeight: 33 }}>Sources & safety</Display>

      <Card>
        <Label>Read this first</Label>
        <Body style={s.p}>
          This app is for planning. It pulls public data that can be late, wrong, or miss what's happening at your exact spot. It is not a guarantee that conditions are safe.
        </Body>
        <Body style={s.p}>Look at the water before you go in, dive with a buddy, and follow lifeguard and NWS warnings. If in doubt, don't go out.</Body>
      </Card>

      <Card>
        <Label>How to read the labels</Label>
        <Legend chip={<Chip tone="measured">● Measured</Chip>} text="Read by an instrument: buoy, wind station, stream or rain gauge." />
        <Legend chip={<Chip tone="forecast">○ Forecast</Chip>} text="From a model or NWS forecaster. Tides are predictions too." />
        <Legend chip={<Chip tone="estimate">Estimate</Chip>} text="Our own calculation, like water clarity. Always shows a confidence level." />
        <Legend chip={<Chip tone="warn" icon="clock">9 h old</Chip>} text="A source is late or offline. We say so and show what we used instead." />
      </Card>

      <Card>
        <Label>Where the data comes from</Label>
        {SOURCES.map(([name, text]) => (
          <View key={name} style={{ gap: 2 }}>
            <Body style={{ fontFamily: font.bodySemi, fontSize: 14 }}>{name}</Body>
            <Body style={s.p}>{text}</Body>
          </View>
        ))}
      </Card>

      <Card>
        <Label>Credits</Label>
        {CREDITS.map((line) => (
          <Body key={line} style={s.p}>{line}</Body>
        ))}
        <Body style={[s.p, { fontFamily: font.bodySemi }]}>
          This app is independent. It is not affiliated with or endorsed by NOAA, the National Weather Service, USGS, PacIOOS, CDIP or the University of Hawaiʻi, and its numbers are not official government products.
        </Body>
      </Card>

      <Card>
        <Label>When data is missing</Label>
        <Body style={s.p}>
          If a source goes quiet, we show its last reading with its age, switch to the next best source, and lower our confidence. With no signal, the app shows the last saved data and the time it was saved.
        </Body>
      </Card>

      <Card>
        <Label>Not in this version</Label>
        <Body style={s.p}>Currents, water temperature, and visibility reports from divers are planned for later.</Body>
      </Card>
    </Screen>
  );
}

function Legend({ chip, text }: { chip: React.ReactNode; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
      <View style={{ width: 104 }}>{chip}</View>
      <Text style={[s.p, { flex: 1, fontFamily: font.body }]}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  p: { fontSize: 14, lineHeight: 21, color: color.inkSoft },
});
