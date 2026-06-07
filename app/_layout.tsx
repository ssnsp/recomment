import { useColorScheme } from '@/hooks/use-color-scheme';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { useShareIntent } from 'expo-share-intent';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../supabase';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const router = useRouter();
  const navigationState = useRootNavigationState();
  const segments = useSegments();

  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isCreatingGuestFromShare, setIsCreatingGuestFromShare] = useState(false);

  const guestCreationStartedRef = useRef(false);

  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent();

  const sharedText = useMemo(() => {
    return typeof shareIntent?.text === 'string'
      ? shareIntent.text
      : Array.isArray(shareIntent?.text)
        ? shareIntent.text[0]
        : '';
  }, [shareIntent]);

  const currentRoot = segments[0] ?? '';

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession);
      }
    );

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  function generateGuestUsername() {
    const randomNumber = Math.floor(10000 + Math.random() * 90000);
    return `guest_${randomNumber}`;
  }

  async function saveGuestProfile(userId: string) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const guestUsername = generateGuestUsername();

      const { error: profileError } = await supabase.from('profiles').upsert(
        {
          id: userId,
          username: guestUsername,
          is_guest: true,
        },
        {
          onConflict: 'id',
        }
      );

      if (!profileError) {
        await supabase.auth.updateUser({
          data: {
            username: guestUsername,
            is_guest: true,
          },
        });

        return true;
      }

      const upperMessage = profileError.message.toUpperCase();

      const isDuplicateUsername =
        upperMessage.includes('DUPLICATE KEY VALUE') ||
        upperMessage.includes('PROFILES_USERNAME_UNIQUE_LOWER') ||
        upperMessage.includes('USERNAME_TAKEN');

      if (isDuplicateUsername) {
        continue;
      }

      throw new Error(profileError.message);
    }

    throw new Error('Gast-Username konnte nicht erstellt werden.');
  }

  async function createGuestAndOpenSharedLink(url: string) {
    if (guestCreationStartedRef.current) return;

    guestCreationStartedRef.current = true;
    setIsCreatingGuestFromShare(true);

    try {
      const { data, error } = await supabase.auth.signInAnonymously();

      if (error) {
        router.replace('/auth');
        return;
      }

      const createdUser = data.user;

      if (!createdUser) {
        router.replace('/auth');
        return;
      }

      await saveGuestProfile(createdUser.id);

      router.replace({
        pathname: '/open',
        params: {
          url,
        },
      });

      resetShareIntent();
    } catch {
      router.replace('/auth');
    } finally {
      setIsCreatingGuestFromShare(false);
      guestCreationStartedRef.current = false;
    }
  }

  useEffect(() => {
    if (!navigationState?.key || loading) return;

    if (hasShareIntent && sharedText) {
      if (session) {
        router.replace({
          pathname: '/open',
          params: {
            url: sharedText,
          },
        });

        resetShareIntent();
        return;
      }

      if (!isCreatingGuestFromShare) {
        void createGuestAndOpenSharedLink(sharedText);
      }

      return;
    }

    if (!session) {
      if (currentRoot !== 'auth') {
        router.replace('/auth');
      }
      return;
    }

    /**
     * WICHTIG:
     * /auth darf bei bestehender Session offen bleiben,
     * damit eingeloggte Gäste die normale Registrierungsseite sehen können.
     *
     * /open darf ebenfalls offen bleiben,
     * damit der Share-Link dort verarbeitet werden kann.
     */

    if (!currentRoot) {
      router.replace('/');
    }
  }, [
    navigationState?.key,
    loading,
    session,
    router,
    hasShareIntent,
    sharedText,
    resetShareIntent,
    isCreatingGuestFromShare,
    currentRoot,
  ]);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="auth" />
        <Stack.Screen name="open" />
        <Stack.Screen name="edit-profile" />
        <Stack.Screen name="user/[id]" />
        <Stack.Screen name="(tabs)" />
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}