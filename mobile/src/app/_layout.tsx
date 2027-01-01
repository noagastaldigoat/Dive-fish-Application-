import { useEffect } from 'react';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold } from '@expo-google-fonts/ibm-plex-sans';
import { BaiJamjuree_600SemiBold, BaiJamjuree_700Bold } from '@expo-google-fonts/bai-jamjuree';
import { View } from 'react-native';
import { color } from '../design';
import { TabBar } from '../components/TabBar';
import { AuthProvider } from '../lib/auth';
import { finishLaunch, launchMounted } from '../lib/launch';

export default function RootLayout() {
  const [loaded, error] = useFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
    IBMPlexSans_700Bold,
    BaiJamjuree_600SemiBold,
    BaiJamjuree_700Bold,
  });
  const ready = loaded || !!error;
  const path = usePathname();
  useEffect(() => {
    if (!ready) return;
    launchMounted();
    // Home and spot pages end the launch screen themselves, once their data is in.
    if (path !== '/' && !path.startsWith('/spot/')) finishLaunch();
  }, [ready, path]);

  // Fall back to system fonts rather than block the app if fonts fail.
  if (!ready) return <View style={{ flex: 1, backgroundColor: color.page }} />;

  return (
    <AuthProvider>
      <StatusBar style="dark" />
      {/* Screens draw their own top bars, as in the mockups. */}
      <View style={{ flex: 1, backgroundColor: color.page }}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.page } }}>
        <Stack.Screen name="(tabs)" options={{ title: 'Clearside · Hawaiʻi' }} />
        <Stack.Screen name="spot/[id]" options={{ title: 'Spot' }} />
        <Stack.Screen name="clarity" options={{ title: 'How we estimate clarity' }} />
        <Stack.Screen name="about" options={{ title: 'Sources & safety' }} />
        <Stack.Screen name="account" options={{ title: 'Account' }} />
      </Stack>
      <TabBar />
      </View>
    </AuthProvider>
  );
}
