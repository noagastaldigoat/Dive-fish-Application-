/** Sign in / account. Signing in is optional; every other screen works signed out. */
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { BackIcon, Body, Card, Display, Label, Screen, Src, color, font, radius } from '../design';
import { isValidEmail, useAuth } from '../lib/auth';

function readLinkError(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search.slice(1));
  const msg = params.get('error_description');
  return msg ? `${msg.replace(/\+/g, ' ')}. Request a new link.` : null;
}
const linkError = readLinkError();

export default function Account() {
  const { email: signedInAs, loading, sendLink, signOut } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  // An expired or already-used link comes back with the reason in the URL.
  const [error, setError] = useState<string | null>(linkError);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message || 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const canSend = !busy && isValidEmail(email);

  return (
    <Screen>
      <Pressable accessibilityRole="link" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={s.back}>
        <BackIcon color={color.accent} />
        <Text style={s.backText}>Back</Text>
      </Pressable>
      <Display style={{ fontSize: 30, lineHeight: 33 }}>{signedInAs ? 'Your account' : 'Sign in'}</Display>

      <Card>
        {loading ? (
          <ActivityIndicator color={color.accent} />
        ) : signedInAs ? (
          <>
            <Label>Signed in as</Label>
            <Body style={s.strong}>{signedInAs}</Body>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => run(signOut)} style={[s.secondary, busy && s.off]}>
              <Text style={s.secondaryText}>Sign out</Text>
            </Pressable>
          </>
        ) : !sent ? (
          <>
            <Body style={s.p}>We'll email you a sign-in link. No password needed.</Body>
            <Text nativeID="email-label" style={s.fieldLabel}>Email</Text>
            <TextInput
              accessibilityLabelledBy="email-label"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              inputMode="email"
              placeholder="you@example.com"
              placeholderTextColor={color.muted}
              style={s.input}
            />
            <Pressable
              accessibilityRole="button"
              disabled={!canSend}
              onPress={() => run(async () => { await sendLink(email); setSent(true); })}
              style={[s.primary, !canSend && s.off]}
            >
              <Text style={s.primaryText}>{busy ? 'Sending…' : 'Email me a sign-in link'}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Body style={s.strong}>Check your email</Body>
            <Body style={s.p}>
              We sent a link to {email.trim()}. Open it on this device and you'll come back here signed in. It can take a minute; check spam if it doesn't show up.
            </Body>
            <Pressable accessibilityRole="button" onPress={() => setSent(false)} style={s.secondary}>
              <Text style={s.secondaryText}>Use a different email</Text>
            </Pressable>
          </>
        )}
        {error ? (
          <Text accessibilityRole="alert" style={s.error}>
            {error}
          </Text>
        ) : null}
      </Card>

      <Src style={{ textAlign: 'center' }}>Signing in is optional. Conditions work the same either way; your account will hold saved spots later.</Src>
    </Screen>
  );
}

const s = StyleSheet.create({
  back: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  backText: { fontFamily: font.bodySemi, fontSize: 16, color: color.accent },
  p: { fontSize: 14, lineHeight: 21, color: color.inkSoft },
  strong: { fontFamily: font.bodySemi, fontSize: 17 },
  fieldLabel: { fontFamily: font.bodySemi, fontSize: 14, color: color.ink },
  input: { height: 48, borderWidth: 1, borderColor: color.borderStrong, borderRadius: radius.input, paddingHorizontal: 14, fontFamily: font.body, fontSize: 16, color: color.ink, backgroundColor: color.card },
  primary: { height: 48, borderRadius: radius.tile, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: font.bodyBold, fontSize: 16, color: '#FFFFFF' },
  secondary: { height: 44, borderRadius: radius.tile, backgroundColor: color.accentTint, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontFamily: font.bodySemi, fontSize: 15, color: color.accentDark },
  off: { opacity: 0.5 },
  error: { fontFamily: font.bodySemi, fontSize: 14, color: color.danger },
});
