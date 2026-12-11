import { AtkinsonHyperlegible_400Regular } from '@expo-google-fonts/atkinson-hyperlegible';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { HomemadeApple_400Regular } from '@expo-google-fonts/homemade-apple';
import { Lexend_400Regular } from '@expo-google-fonts/lexend';
import { Literata_400Regular, Literata_400Regular_Italic, Literata_600SemiBold, Literata_600SemiBold_Italic, useFonts } from '@expo-google-fonts/literata';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AuthProvider, useAuth } from '@/lib/auth';
import { ReadingProvider } from '@/lib/reading';
import { colors } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();

function RootStack() {
  const { session, loading, preview } = useAuth();
  const [fontsLoaded] = useFonts({
    Literata_400Regular,
    Literata_600SemiBold,
    Literata_400Regular_Italic,
    Literata_600SemiBold_Italic,
    HomemadeApple_400Regular,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    AtkinsonHyperlegible_400Regular,
    Lexend_400Regular,
    OpenDyslexic: require('../../assets/fonts/opendyslexic/OpenDyslexic-Regular.otf'),
  });
  const ready = fontsLoaded && !loading;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return <View style={{ flex: 1, backgroundColor: colors.paper }} />;

  const signedIn = preview || Boolean(session);

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }}>
      <Stack.Protected guard={signedIn} redirectTo="/sign-in">
        <Stack.Screen name="(main)" />
        <Stack.Screen name="project/new" />
        <Stack.Screen name="project/[id]" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      <Stack.Screen name="auth/callback" />
      <Stack.Screen name="oauth/consent" />
      <Stack.Screen name="read/[slug]" />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <ReadingProvider>
          <StatusBar style="dark" />
          <RootStack />
        </ReadingProvider>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
