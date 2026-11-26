import { useLocalSearchParams } from 'expo-router';
import { FeedScreen } from '@/features/feed/FeedScreen';
import type { FeedScope } from '@/state/feedStore';

/**
 * Scoped feed route (plan 3): /feed/[scope] where scope is
 * 'liked', 'hidden' (v2.1) or a folder id, with optional startVideoId
 * (from a grid tap).
 */
function useScopeParams(): {
  scope: FeedScope;
  folderId: string | null;
  startVideoId: string | null;
} {
  const { scope, startVideoId } = useLocalSearchParams<{
    scope: string;
    startVideoId?: string;
  }>();
  const raw = Array.isArray(scope) ? scope[0] : (scope ?? 'general');
  if (raw === 'liked') {
    return { scope: 'liked', folderId: null, startVideoId: startVideoId ?? null };
  }
  if (raw === 'general') {
    return { scope: 'general', folderId: null, startVideoId: startVideoId ?? null };
  }
  if (raw === 'encrypted') {
    return { scope: 'encrypted', folderId: null, startVideoId: startVideoId ?? null };
  }
  if (raw === 'hidden') {
    return { scope: 'hidden', folderId: null, startVideoId: startVideoId ?? null };
  }
  return { scope: 'folder', folderId: raw, startVideoId: startVideoId ?? null };
}

export default function ScopedFeedRoute() {
  const params = useScopeParams();
  return (
    <FeedScreen
      scope={params.scope}
      folderId={params.folderId}
      startVideoId={params.startVideoId}
      canGoBack
    />
  );
}
