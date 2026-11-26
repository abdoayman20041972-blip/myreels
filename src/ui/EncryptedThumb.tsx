import { StyleSheet, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { colors } from '@/ui/theme';

/**
 * Placeholder for encrypted videos wherever a thumbnail would show. No
 * plaintext frame of an encrypted video is ever kept, so this lock tile is
 * what the grid, folder covers and the continue-watching card render.
 */
export function EncryptedThumb(): React.JSX.Element {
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
});
