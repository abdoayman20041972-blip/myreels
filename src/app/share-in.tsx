import { useEffect } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { colors } from '@/ui/theme';

/**
 * v5.1 — navigation sink for the share-in deep link (myreels://share-in).
 * The actual handling (parsing + the download card) happens in the root
 * layout's Linking listener; this route only exists so expo-router never
 * shows an "unmatched route" screen, and it bounces the user straight back
 * to where they were (or to home on a cold start).
 */
export default function ShareInRoute(): React.JSX.Element {
  const router = useRouter();

  useEffect(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [router]);

  return <View style={{ flex: 1, backgroundColor: colors.background }} />;
}
