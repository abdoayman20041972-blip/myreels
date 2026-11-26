import { useLocalSearchParams } from 'expo-router';
import { DecoyGuard } from '@/features/security/DecoyGuard';
import { VaultScreen } from '@/features/vault/VaultScreen';
import { vaultKindFromParam } from '@/domain/mediaVault';

/**
 * v3.5 — route for the app-private vault screens.
 * /vault/images -> الصور الخاصة.
 * An unknown kind falls back to images (deep-link safety).
 */
function VaultRouteInner() {
  const params = useLocalSearchParams<{ kind: string }>();
  const kind = vaultKindFromParam(typeof params.kind === 'string' ? params.kind : null) ?? 'images';
  return <VaultScreen kind={kind} />;
}

export default function VaultRoute() {
  return (
    <DecoyGuard>
      <VaultRouteInner />
    </DecoyGuard>
  );
}
