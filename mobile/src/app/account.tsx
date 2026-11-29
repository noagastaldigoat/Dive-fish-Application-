/**
 * Sign in / account. Deliberately plain: the design-system restyle will
 * move this onto the shared primitives (Screen, Card, Label, ...).
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, useColorScheme, View } from 'react-native';
import { isValidEmail, useAuth } from '../lib/auth';

const palette = {
  light: { bg: '#F4F7F8', card: '#FFFFFF', text: '#0E1E2A', muted: '#4A5B66', border: '#DCE4E8', accent: '#0A6E7C', onAccent: '#FFFFFF', danger: '#B3261E' },
  dark: { bg: '#08161D', card: '#10232C', text: '#E6F1F5', muted: '#8FA6B1', border: '#1F3843', accent: '#4CC2E8', onAccent: '#08161D', danger: '#F2B8B5' },
};

export default function Account() {
  const c = palette[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const { email: signedInAs, loading, sendCode, verifyCode, signOut } = useAuth();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const input = [styles.input, { borderColor: c.border, color: c.text, backgroundColor: c.card }];
  const button = (enabled: boolean) => [styles.button, { backgroundColor: c.accent, opacity: enabled ? 1 : 0.5 }];

  return (
    <View style={[styles.screen, { backgroundColor: c.bg }]}>
      <Pressable
        accessibilityRole="link"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        style={styles.back}
      >
        <Text style={{ color: c.accent, fontWeight: '600', fontSize: 16 }}>‹ Back</Text>
      </Pressable>
      <Text accessibilityRole="header" style={[styles.h1, { color: c.text }]}>
        {signedInAs ? 'Your account' : 'Sign in'}
      </Text>

      <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
        {loading ? (
          <ActivityIndicator />
        ) : signedInAs ? (
          <>
            <Text style={{ color: c.muted }}>Signed in as</Text>
            <Text style={[styles.strong, { color: c.text }]}>{signedInAs}</Text>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => run(signOut)} style={button(!busy)}>
              <Text style={[styles.buttonText, { color: c.onAccent }]}>Sign out</Text>
            </Pressable>
          </>
        ) : step === 'email' ? (
          <>
            <Text style={{ color: c.muted }}>We’ll email you a 6-digit code. No password needed.</Text>
            <Text nativeID="email-label" style={[styles.label, { color: c.text }]}>Email</Text>
            <TextInput
              accessibilityLabelledBy="email-label"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              inputMode="email"
              placeholder="you@example.com"
              placeholderTextColor={c.muted}
              style={input}
            />
            <Pressable
              accessibilityRole="button"
              disabled={busy || !isValidEmail(email)}
              onPress={() => run(async () => { await sendCode(email); setStep('code'); })}
              style={button(!busy && isValidEmail(email))}
            >
              <Text style={[styles.buttonText, { color: c.onAccent }]}>{busy ? 'Sending…' : 'Email me a code'}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={{ color: c.muted }}>
              Check {email.trim()} for a 6-digit code, or tap the link in the email if it’s on this device.
            </Text>
            <Text nativeID="code-label" style={[styles.label, { color: c.text }]}>Code</Text>
            <TextInput
              accessibilityLabelledBy="code-label"
              value={code}
              onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 8))}
              autoComplete="one-time-code"
              keyboardType="number-pad"
              inputMode="numeric"
              placeholder="123456"
              placeholderTextColor={c.muted}
              style={input}
            />
            <Pressable
              accessibilityRole="button"
              disabled={busy || code.length < 6}
              onPress={() => run(async () => { await verifyCode(email, code); router.replace('/'); })}
              style={button(!busy && code.length >= 6)}
            >
              <Text style={[styles.buttonText, { color: c.onAccent }]}>{busy ? 'Checking…' : 'Sign in'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => { setStep('email'); setCode(''); }} style={styles.secondary}>
              <Text style={{ color: c.accent, fontWeight: '600' }}>Use a different email</Text>
            </Pressable>
          </>
        )}
        {error ? (
          <Text accessibilityRole="alert" style={{ color: c.danger }}>
            {error}
          </Text>
        ) : null}
      </View>

      <Text style={[styles.foot, { color: c.muted }]}>
        Signing in is optional. Conditions work the same either way; your account will hold saved spots later.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 16, gap: 16, width: '100%', maxWidth: 480, alignSelf: 'center' },
  back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  h1: { fontSize: 28, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
  label: { fontWeight: '600', fontSize: 14 },
  input: { borderWidth: 1, borderRadius: 10, minHeight: 48, paddingHorizontal: 12, fontSize: 17 },
  button: { minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontWeight: '700', fontSize: 16 },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  strong: { fontSize: 17, fontWeight: '600' },
  foot: { fontSize: 13, lineHeight: 18 },
});
