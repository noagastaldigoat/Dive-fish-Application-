import { Linking, Text, View } from 'react-native';
import type { AlertsSection, NwsAlert } from '../lib/types';
import { dayTimeHST, timeHST } from '../lib/format';
import { AlertBanner, font } from '../design';

/** "until Sat 6:00 pm", or "from Sat 6:00 am" when it hasn't started yet. */
export function alertWhen(a: NwsAlert, now = new Date()): string {
  const starts = a.starts ? Date.parse(a.starts) : null;
  if (starts && starts > now.getTime()) {
    return `Starts ${dayTimeHST(a.starts, now).replace(/^Today /, 'today ')}${a.ends ? `, until ${dayTimeHST(a.ends, now).replace(/^Today /, 'today ')}` : ''}`;
  }
  return a.ends ? `Until ${dayTimeHST(a.ends, now).replace(/^Today /, 'today ')}` : 'In effect now';
}

/**
 * NWS Honolulu watches, warnings and advisories for this spot, at the top of
 * the spot page. Warnings are solid hibiscus; watches and advisories pale pink.
 */
export function NwsAlerts({ alerts }: { alerts: AlertsSection | undefined }) {
  if (!alerts || alerts.items.length === 0) return null;
  return (
    <View style={{ gap: 10 }}>
      {alerts.items.map((a, i) => (
        <AlertBanner
          key={a.id}
          tone={a.level === 'warning' ? 'danger' : 'caution'}
          title={a.event}
          source={
            <>
              {alertWhen(a)} · NWS Honolulu
              {a.sentAt ? `, issued ${dayTimeHST(a.sentAt).replace(/^Today /, 'today ')}` : ''} ·{' '}
              <Text
                accessibilityRole="link"
                onPress={() => Linking.openURL(a.url)}
                style={{ textDecorationLine: 'underline', fontFamily: font.bodySemi }}
              >
                Details
              </Text>
            </>
          }
        >
          {a.summary ?? a.headline}
          {/* The advice is usually the same boilerplate; say it once, on the top alert. */}
          {i === 0 && a.instruction ? `\n${a.instruction}` : ''}
        </AlertBanner>
      ))}
    </View>
  );
}

/** One line for the "Sources on this page" card. */
export function alertsSourceRow(alerts: AlertsSection | undefined): { name: string; url: string; status: string; ok: boolean } | null {
  if (!alerts) return null;
  const n = alerts.items.length;
  if (alerts.status === 'unavailable') return { name: 'NWS alerts', url: alerts.source.url, status: "couldn't check ⚠", ok: false };
  const what = n === 0 ? 'none active' : `${n} active`;
  const when = alerts.checkedAt ? timeHST(alerts.checkedAt).toUpperCase() : '';
  return {
    name: 'NWS alerts',
    url: alerts.source.url,
    status: alerts.status === 'cached' ? `${what}, not refreshed ⚠` : `${what} · ${when} ✓`,
    ok: alerts.status !== 'cached',
  };
}
