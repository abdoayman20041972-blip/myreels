import { Image, StyleSheet, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { colors } from '@/ui/theme';
import { useEncryptedThumb } from '@/services/encryptedThumbs';

/**
 * Thumbnail slot of an ENCRYPTED video. The frame is stored encrypted and
 * decrypted into memory only (services/encryptedThumbs); until one exists
 * (or after a lock wipe) the lock tile shows.
 */
export function EncryptedThumb({
  videoId,
  encUri,
}: {
  videoId: string;
  /** The encrypted file: lets a missing thumb be backfilled. */
  encUri?: string | null;
}): React.JSX.Element {
  const uri = useEncryptedThumb(videoId, true, encUri);
  if (uri) {
    return <Image source={{ uri }} style={styles.img} resizeMode="cover" />;
  }
  return (
    <View style={styles.box}>
      <Icon name="lock-closed" size={22} color={colors.textSecondary} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.elevated,
  },
  img: {
    width: '100%',
    height: '100%',
  },
});
