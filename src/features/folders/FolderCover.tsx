import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { getThumbnail } from '@/services/thumbnails';
import type { VideoRow } from '@/data/types';
import { colors } from '@/ui/theme';
import { EncryptedThumb } from '@/ui/EncryptedThumb';

function Tile({ video }: { video: VideoRow }): React.JSX.Element {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    if (video.is_encrypted === 1) {
      return undefined; // encrypted rows show the lock placeholder, never a frame
    }
    let alive = true;
    getThumbnail(video.id, video.uri)
      .then((u) => {
        if (alive) {
          setUri(u);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [video.id, video.uri, video.is_encrypted]);
  return (
    <View style={styles.tile}>
      {video.is_encrypted === 1 ? (
        <EncryptedThumb videoId={video.id} encUri={video.uri} />
      ) : uri ? (
        <Image source={{ uri }} style={styles.img} resizeMode="cover" />
      ) : null}
    </View>
  );
}

/** Folder cover: three real previews side by side; calm tints when empty. */
export function FolderCover({
  previews,
  height = 64,
}: {
  previews: VideoRow[];
  height?: number;
}): React.JSX.Element {
  return (
    <View style={[styles.row, { height }]} pointerEvents="none">
      {[0, 1, 2].map((i) =>
        previews[i] ? (
          <Tile key={previews[i].id} video={previews[i]} />
        ) : (
          <View key={`e${i}`} style={styles.tile} />
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 4, height: 64, marginBottom: 8 },
  tile: { flex: 1, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.elevated },
  img: { width: '100%', height: '100%' },
});
