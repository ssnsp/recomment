import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

export default function OpenScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const [ready, setReady] = useState(false);
  const hasNavigatedRef = useRef(false);

  const incomingUrl = typeof params.url === 'string' ? params.url : '';

  useEffect(() => {
    const timer = setTimeout(() => {
      setReady(true);
    }, 150);

    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (hasNavigatedRef.current) return;

    hasNavigatedRef.current = true;

    if (!incomingUrl) {
      router.replace('/');
      return;
    }

    let decodedIncomingUrl = incomingUrl;

    try {
      decodedIncomingUrl = decodeURIComponent(incomingUrl);
    } catch {
      decodedIncomingUrl = incomingUrl;
    }

    router.replace({
      pathname: '/',
      params: { incomingUrl: decodedIncomingUrl },
    });
  }, [ready, incomingUrl, router]);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" />
      <Text style={styles.text}>Öffne Link ...</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#ffffff',
  },
  text: {
    marginTop: 12,
    fontSize: 16,
  },
});