import { Tabs } from 'expo-router/js-tabs';
import { color } from '../../design';

/** Keeps each page alive while you move between them. The menu itself is components/TabBar. */
export default function TabsLayout() {
  return (
    <Tabs tabBar={() => null} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.page } }}>
      <Tabs.Screen name="index" options={{ title: 'Clearside · Hawaiʻi' }} />
      <Tabs.Screen name="map" options={{ title: 'Map' }} />
      <Tabs.Screen name="favorites" options={{ title: 'Favorites' }} />
      <Tabs.Screen name="more" options={{ title: 'More' }} />
    </Tabs>
  );
}
