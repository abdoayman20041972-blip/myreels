import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SegmentedControl, type SegmentOption } from '@/features/settings/SegmentedControl';
import { resolveVideoOptions, startLinkDownload, type LinkDownloadHandle } from '@/services/downloader';
import { listRepoVideoFiles, searchGithubRepos } from '@/services/github';
import type { GhRepo, GhVideoFile } from '@/domain/github';
import { COBALT_SERVERS_LIMIT } from '@/domain/cobaltServers';
import { formatByteSize, formatSpeed } from '@/domain/downloadPlan';
import { splitLinkLines } from '@/domain/downloadQueue';
import { useDownloadQueueStore, type QueueItem } from '@/state/downloadQueueStore';
import type { NoVideoReason, VideoCandidate } from '@/domain/videoUrl';
import { Icon } from '@/ui/Icon';
import { noVideoMessage } from '@/ui/downloadMessages';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * v5.1 — settings sub-page body: the download center, four tabs.
 *
 * - رابط: the link flow since v2.3 on the parallel engine; PASTING SEVERAL
 *   LINES (one link per line) enqueues them all into the download queue.
 * - GitHub: search repositories, browse their video files (git tree +
 *   release assets) and download one — or CHECK SEVERAL and batch them.
 * - الخوادم: the ordered cobalt server list (up to 5) tried with automatic
 *   failover, plus a free-hosting help card.
 * - الطابور: the download queue itself — live progress per item, cancel /
 *   retry, and the «تنزيل تلقائي عند المشاركة» setting for share-in.
 */

type Tab = 'link' | 'github' | 'servers' | 'queue';

const TAB_OPTIONS: readonly SegmentOption<Tab>[] = [
  { value: 'link', label: strings.tabLink },
  { value: 'github', label: strings.tabGithub },
  { value: 'servers', label: strings.tabServers },
  { value: 'queue', label: strings.tabQueue },
];

/** The per-item status line of the queue tab (v5.1). */
function queueStatusText(item: QueueItem): string {
  switch (item.status) {
    case 'queued':
      return strings.queueItemQueued;
    case 'downloading':
      return item.progress != null
        ? `${Math.round(item.progress * 100)}%${item.speedBps != null ? ` · ${formatSpeed(item.speedBps)}` : ''}`
        : strings.queueItemResolving;
    case 'done':
      return strings.queueItemDone;
    case 'cancelled':
      return strings.queueItemCancelled;
    case 'failed':
      return item.error ? `${strings.queueItemFailed}: ${item.error}` : strings.queueItemFailed;
  }
}

export function DownloadGroup(): React.JSX.Element {
  const showToast = useUiStore((s) => s.showToast);
  // v5.6 — every accent spot in the download center follows the USER'S
  // accent color (they were pinned to the hardcoded default red before).
  const accent = useAccent();

  const [tab, setTab] = useState<Tab>('link');

  // ── Link tab ───────────────────────────────────────────────────────
  const [link, setLink] = useState('');
  const links = splitLinkLines(link);
  const [analyzing, setAnalyzing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const busy = analyzing || downloading;
  const [progress, setProgress] = useState<number | null>(null);
  const [speed, setSpeed] = useState<number | null>(null);
  const handleRef = useRef<LinkDownloadHandle | null>(null);
  const [options, setOptions] = useState<VideoCandidate[] | null>(null);
  /** Which cobalt server produced the current `options` (failover seed). */
  const optionsViaRef = useRef<string | null>(null);

  // ── GitHub tab ─────────────────────────────────────────────────────
  const [ghQuery, setGhQuery] = useState('');
  const [ghSearching, setGhSearching] = useState(false);
  const [ghRepos, setGhRepos] = useState<GhRepo[] | null>(null);
  const [ghRepo, setGhRepo] = useState<GhRepo | null>(null);
  const [ghFiles, setGhFiles] = useState<GhVideoFile[] | null>(null);
  const [ghLoadingFiles, setGhLoadingFiles] = useState(false);
  const [ghTruncated, setGhTruncated] = useState(false);
  /** v5.1 — checked file urls for batch downloading. */
  const [ghSelected, setGhSelected] = useState<ReadonlySet<string>>(new Set());

  // ── Queue tab (v5.1) ────────────────────────────────────────────────
  const queueItems = useDownloadQueueStore((s) => s.items);
  const autoDownloadOnShare = useSettingsStore((s) => s.autoDownloadOnShare);
  const setAutoDownloadOnShare = useSettingsStore((s) => s.setAutoDownloadOnShare);
  const downloadNotificationsEnabled = useSettingsStore((s) => s.downloadNotificationsEnabled);
  const setDownloadNotificationsEnabled = useSettingsStore(
    (s) => s.setDownloadNotificationsEnabled,
  );

  // ── Servers tab ────────────────────────────────────────────────────
  const servers = useSettingsStore((s) => s.cobaltServers);
  const addCobaltServer = useSettingsStore((s) => s.addCobaltServer);
  const removeCobaltServer = useSettingsStore((s) => s.removeCobaltServer);
  const moveCobaltServer = useSettingsStore((s) => s.moveCobaltServer);
  const [serverDraft, setServerDraft] = useState('');
  const [keyDraft, setKeyDraft] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);

  /** v5.2 — every download in this tab runs through the failover chain:
   *  `seedCandidate` skips the already-done resolution (the user picked a
   *  quality / a GitHub file), and if the transfer dies on the server that
   *  resolved it, the next live server re-resolves and finishes. */
  const runDownload = async (input: string, candidate: VideoCandidate, viaServerUrl: string | null) => {
    setOptions(null);
    setGhFiles(null);
    setProgress(null);
    setSpeed(null);
    setDownloading(true);
    // A download in flight suppresses the app-lock re-engaging on resume
    // (the user hops out to grab links and straight back in).
    useUiStore.getState().setDownloadActive(true);
    const handle = startLinkDownload(input, useSettingsStore.getState().cobaltServers, {
      seedCandidate: { candidate, viaServerUrl },
      onProgress: (ratio, speedBps) => {
        setProgress(ratio);
        setSpeed(speedBps ?? null);
      },
    });
    handleRef.current = handle;
    const outcome = await handle.result;
    handleRef.current = null;
    setDownloading(false);
    setProgress(null);
    setSpeed(null);
    useUiStore.getState().setDownloadActive(false);
    if (outcome.status === 'ok') {
      if (input === link.trim()) {
        setLink('');
      }
      showToast(strings.downloadDoneToast);
    } else if (outcome.status === 'cancelled') {
      showToast(strings.downloadCancelledToast);
    } else if (outcome.status === 'no-permission') {
      showToast(strings.downloadNoPermissionToast);
    } else if (outcome.status === 'invalid-url') {
      showToast(strings.downloadInvalidToast);
    } else if (outcome.status === 'no-video') {
      showToast(noVideoMessage(outcome.reason));
    } else {
      showToast(`${strings.downloadFailedToast} (${outcome.error.message})`);
    }
  };

  const cancelDownload = () => {
    void handleRef.current?.cancel();
  };

  const onDownloadPress = async () => {
    setAnalyzing(true);
    const s = useSettingsStore.getState();
    const outcome = await resolveVideoOptions(link, s.cobaltServers);
    setAnalyzing(false);
    switch (outcome.status) {
      case 'ok':
        if (outcome.candidates.length === 1) {
          await runDownload(link.trim(), outcome.candidates[0], outcome.viaServerUrl ?? null);
        } else {
          optionsViaRef.current = outcome.viaServerUrl ?? null;
          setOptions(outcome.candidates);
        }
        break;
      case 'invalid-url':
        showToast(strings.downloadInvalidToast);
        break;
      case 'no-permission':
        showToast(strings.downloadNoPermissionToast);
        break;
      case 'no-video':
        showToast(noVideoMessage(outcome.reason));
        break;
      default:
        showToast(`${strings.downloadFailedToast} (${outcome.error.message})`);
    }
  };

  // ── GitHub flows ───────────────────────────────────────────────────
  const ghSearch = async () => {
    if (!ghQuery.trim()) {
      return;
    }
    setGhSearching(true);
    setGhRepo(null);
    setGhFiles(null);
    setGhSelected(new Set());
    const outcome = await searchGithubRepos(ghQuery);
    setGhSearching(false);
    if (outcome.status === 'ok') {
      setGhRepos(outcome.repos);
      if (outcome.repos.length === 0) {
        showToast(strings.ghNoResults);
      }
    } else if (outcome.status === 'rate-limited') {
      showToast(strings.ghRateLimitedToast);
    } else {
      showToast(
        outcome.error.message
          ? `${strings.ghSearchFailedToast} (${outcome.error.message})`
          : strings.ghSearchFailedToast,
      );
    }
  };

  const ghOpenRepo = async (repo: GhRepo) => {
    setGhRepo(repo);
    setGhFiles(null);
    setGhSelected(new Set());
    setGhLoadingFiles(true);
    const outcome = await listRepoVideoFiles({ owner: repo.owner, repo: repo.repo });
    setGhLoadingFiles(false);
    if (outcome.status === 'ok') {
      setGhFiles(outcome.files);
      setGhTruncated(outcome.truncated);
    } else if (outcome.status === 'rate-limited') {
      showToast(strings.ghRateLimitedToast);
      setGhRepo(null);
    } else if (outcome.status === 'not-found') {
      showToast(strings.ghRepoNotFound);
      setGhRepo(null);
    } else {
      showToast(strings.ghFilesFailedToast);
      setGhRepo(null);
    }
  };

  const ghDownload = (file: GhVideoFile) => {
    void runDownload(
      file.url,
      {
        url: file.url,
        label: file.name,
        height: null,
        kind: 'file',
        filename: file.name,
      },
      null,
    );
  };

  // ── GitHub multi-select (v5.1) ──────────────────────────────────────
  const toggleGhSelect = (url: string) => {
    setGhSelected((prev) => {
      const next = new Set(prev);
      if (next.has(url)) {
        next.delete(url);
      } else {
        next.add(url);
      }
      return next;
    });
  };

  const ghDownloadSelected = () => {
    const files = (ghFiles ?? []).filter((f) => ghSelected.has(f.url));
    if (files.length === 0) {
      return;
    }
    const result = useDownloadQueueStore.getState().enqueue(
      files.map((f) => ({
        input: f.url,
        label: f.name,
        candidate: {
          url: f.url,
          label: f.name,
          height: null,
          kind: 'file' as const,
          filename: f.name,
        },
        source: 'github' as const,
      })),
    );
    setGhSelected(new Set());
    showToast(strings.queueAddedToast.replace('%1', String(result.added)));
    setTab('queue');
  };

  // ── Servers flows ──────────────────────────────────────────────────
  const addServer = async (url: string, apiKey?: string) => {
    const ok = await addCobaltServer(url, apiKey);
    if (ok) {
      setServerDraft('');
      setKeyDraft('');
      showToast(strings.serversAddedToast);
      return;
    }
    if (!url.trim()) {
      showToast(strings.cobaltInvalidServerToast);
      return;
    }
    const list = useSettingsStore.getState().cobaltServers;
    showToast(
      list.length >= COBALT_SERVERS_LIMIT
        ? strings.serversFullToast
        : list.some((s) => s.url === url.trim())
          ? strings.serversDuplicateToast
          : strings.cobaltInvalidServerToast,
    );
  };

  const treeFiles = (ghFiles ?? []).filter((f) => f.source === 'tree');
  const releaseFiles = (ghFiles ?? []).filter((f) => f.source === 'release');

  return (
    <SettingsSection title={strings.downloadSection}>
      <SegmentedControl options={TAB_OPTIONS} selected={tab} onSelect={setTab} />
      <View style={styles.tabBody}>
        {tab === 'link' ? (
          <>
            <Text style={styles.hint}>{strings.downloadHint}</Text>
            <TextInput
              style={[styles.input, styles.inputMulti]}
              value={link}
              onChangeText={(t) => {
                setLink(t);
                setOptions(null);
              }}
              placeholder={strings.downloadPlaceholder}
              placeholderTextColor={colors.disabled}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              multiline
              editable={!busy}
            />
            {downloading ? (
              <View style={styles.card}>
                <Text style={styles.value}>
                  {progress !== null
                    ? `${strings.downloading} ${Math.round(progress * 100)}%${speed != null ? ` · ${formatSpeed(speed)}` : ''}`
                    : strings.downloading}
                </Text>
                <Pressable style={styles.button} onPress={cancelDownload}>
                  <Text style={styles.buttonText}>{strings.downloadCancelDownload}</Text>
                </Pressable>
              </View>
            ) : options ? (
              <View style={styles.card}>
                <Text style={styles.value}>{strings.downloadChooseQuality}</Text>
                {options.map((o, i) => (
                  <Pressable
                    key={o.url}
                    style={[styles.button, busy && styles.buttonDisabled]}
                    disabled={busy}
                    onPress={() => void runDownload(link.trim(), o, optionsViaRef.current)}
                  >
                    <Text style={styles.buttonText}>
                      {o.label}
                      {options.filter((x) => x.label === o.label).length > 1 ? ` (${i + 1})` : ''}
                    </Text>
                  </Pressable>
                ))}
                <Pressable style={styles.button} onPress={() => setOptions(null)}>
                  <Text style={styles.buttonText}>{strings.downloadCancel}</Text>
                </Pressable>
              </View>
            ) : links.length > 1 ? (
              <>
                <Text style={styles.hint}>
                  {strings.queueLinksReadyCount.replace('%1', String(links.length))}
                </Text>
                <Pressable
                  style={[styles.button, busy && styles.buttonDisabled]}
                  disabled={busy}
                  onPress={() => {
                    const result = useDownloadQueueStore
                      .getState()
                      .enqueue(links.map((u) => ({ input: u, source: 'links' as const })));
                    setLink('');
                    showToast(strings.queueAddedToast.replace('%1', String(result.added)));
                    setTab('queue');
                  }}
                >
                  <Text style={styles.buttonText}>
                    {strings.downloadAllButton.replace('%1', String(links.length))}
                  </Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                style={[styles.button, (busy || !link.trim()) && styles.buttonDisabled]}
                onPress={() => void onDownloadPress()}
                disabled={busy || !link.trim()}
              >
                <Text style={styles.buttonText}>
                  {analyzing ? strings.downloadAnalyzing : strings.downloadButton}
                </Text>
              </Pressable>
            )}
          </>
        ) : null}

        {tab === 'github' ? (
          <>
            <Text style={styles.hint}>{strings.ghSearchHint}</Text>
            <TextInput
              style={styles.input}
              value={ghQuery}
              onChangeText={setGhQuery}
              onSubmitEditing={() => void ghSearch()}
              placeholder={strings.ghSearchPlaceholder}
              placeholderTextColor={colors.disabled}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!ghSearching && !ghLoadingFiles && !downloading}
            />
            {ghRepo == null ? (
              <Pressable
                style={[styles.button, (ghSearching || !ghQuery.trim()) && styles.buttonDisabled]}
                onPress={() => void ghSearch()}
                disabled={ghSearching || !ghQuery.trim()}
              >
                <Text style={styles.buttonText}>{ghSearching ? strings.ghSearching : strings.ghSearchButton}</Text>
              </Pressable>
            ) : (
              <Pressable style={styles.button} onPress={() => setGhRepo(null)}>
                <Text style={styles.buttonText}>{strings.ghBackToResults}</Text>
              </Pressable>
            )}

            {ghSearching || ghLoadingFiles ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={colors.textSecondary} />
                <Text style={styles.hint}>{ghSearching ? strings.ghSearching : strings.ghLoadingFiles}</Text>
              </View>
            ) : null}

            {ghRepo != null && ghFiles != null ? (
              <>
                {ghTruncated ? <Text style={[styles.warn, { color: accent }]}>{strings.ghFilesTruncated}</Text> : null}
                {ghFiles.length === 0 ? <Text style={styles.hint}>{strings.ghNoFiles}</Text> : null}
                {ghFiles.length > 0 ? (
                  <>
                    <Text style={styles.hint}>{strings.ghSelectHint}</Text>
                    {ghSelected.size > 0 ? (
                      <View style={styles.selectionBar}>
                        <Pressable style={styles.button} onPress={ghDownloadSelected}>
                          <Text style={styles.buttonText}>
                            {strings.ghDownloadSelected.replace('%1', String(ghSelected.size))}
                          </Text>
                        </Pressable>
                        <Pressable style={styles.button} onPress={() => setGhSelected(new Set())}>
                          <Text style={styles.buttonText}>{strings.ghClearSelection}</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </>
                ) : null}
                {treeFiles.length > 0 ? <Text style={styles.sectionLabel}>{strings.ghFromTree}</Text> : null}
                {treeFiles.map((f) => (
                  <Pressable key={f.url} style={styles.row} onPress={() => ghDownload(f)} disabled={downloading}>
                    <Pressable
                      hitSlop={10}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: ghSelected.has(f.url) }}
                      accessibilityLabel={f.name}
                      onPress={() => toggleGhSelect(f.url)}
                    >
                      <Icon
                        name={ghSelected.has(f.url) ? 'checkbox-outline' : 'square-outline'}
                        size={22}
                        color={ghSelected.has(f.url) ? accent : colors.textSecondary}
                      />
                    </Pressable>
                    <View style={styles.rowMain}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {f.name}
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {f.path}
                      </Text>
                    </View>
                    <Text style={styles.rowMeta}>{formatByteSize(f.sizeBytes)}</Text>
                  </Pressable>
                ))}
                {releaseFiles.length > 0 ? <Text style={styles.sectionLabel}>{strings.ghFromReleases}</Text> : null}
                {releaseFiles.map((f) => (
                  <Pressable key={f.url} style={styles.row} onPress={() => ghDownload(f)} disabled={downloading}>
                    <Pressable
                      hitSlop={10}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: ghSelected.has(f.url) }}
                      accessibilityLabel={f.name}
                      onPress={() => toggleGhSelect(f.url)}
                    >
                      <Icon
                        name={ghSelected.has(f.url) ? 'checkbox-outline' : 'square-outline'}
                        size={22}
                        color={ghSelected.has(f.url) ? accent : colors.textSecondary}
                      />
                    </Pressable>
                    <View style={styles.rowMain}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {f.name}
                      </Text>
                    </View>
                    <Text style={styles.rowMeta}>{formatByteSize(f.sizeBytes)}</Text>
                  </Pressable>
                ))}
              </>
            ) : null}

            {ghRepo == null && ghRepos != null && !ghSearching ? (
              ghRepos.length === 0 ? (
                <Text style={styles.hint}>{strings.ghNoResults}</Text>
              ) : (
                ghRepos.map((r) => (
                  <Pressable
                    key={`${r.owner}/${r.repo}`}
                    style={styles.row}
                    onPress={() => void ghOpenRepo(r)}
                    disabled={downloading}
                  >
                    <View style={styles.rowMain}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {r.owner}/{r.repo}
                      </Text>
                      {r.description ? (
                        <Text style={styles.rowSub} numberOfLines={2}>
                          {r.description}
                        </Text>
                      ) : null}
                    </View>
                    {r.stars > 0 ? (
                      <View style={styles.stars}>
                        <Icon name="star-outline" size={14} color={colors.textSecondary} />
                        <Text style={styles.rowMeta}>{r.stars}</Text>
                      </View>
                    ) : null}
                  </Pressable>
                ))
              )
            ) : null}

            {downloading ? (
              <View style={styles.card}>
                <Text style={styles.value}>
                  {progress !== null
                    ? `${strings.downloading} ${Math.round(progress * 100)}%${speed != null ? ` · ${formatSpeed(speed)}` : ''}`
                    : strings.downloading}
                </Text>
                <Pressable style={styles.button} onPress={cancelDownload}>
                  <Text style={styles.buttonText}>{strings.downloadCancelDownload}</Text>
                </Pressable>
              </View>
            ) : null}
          </>
        ) : null}

        {tab === 'servers' ? (
          <>
            <Text style={styles.hint}>{strings.serversHint}</Text>
            {servers.map((server, index) => (
              <View key={server.url} style={styles.row}>
                {/* v5.3 — the number IS the failover position: 1 is tried
                    first; when it fails or falls mid-transfer the next one
                    takes over automatically. */}
                <Text style={[styles.orderBadge, { backgroundColor: accent }]}>{index + 1}</Text>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {server.url}
                  </Text>
                  {server.apiKey ? <Text style={styles.rowSub}>{strings.serverWithKey}</Text> : null}
                </View>
                <Pressable
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={strings.serverMoveUpLabel}
                  disabled={index === 0}
                  style={[styles.orderBtn, index === 0 && styles.orderBtnDisabled]}
                  onPress={() => void moveCobaltServer(server.url, -1)}
                >
                  <Icon name="chevron-up-outline" size={20} color={index === 0 ? colors.disabled : colors.text} />
                </Pressable>
                <Pressable
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={strings.serverMoveDownLabel}
                  disabled={index === servers.length - 1}
                  style={[styles.orderBtn, index === servers.length - 1 && styles.orderBtnDisabled]}
                  onPress={() => void moveCobaltServer(server.url, 1)}
                >
                  <Icon name="chevron-down-outline" size={20} color={index === servers.length - 1 ? colors.disabled : colors.text} />
                </Pressable>
                <Pressable
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={strings.serverRemoveLabel}
                  onPress={() => {
                    void removeCobaltServer(server.url).then(() => showToast(strings.serversRemovedToast));
                  }}
                >
                  <Icon name="trash-outline" size={20} color={accent} />
                </Pressable>
              </View>
            ))}
            {servers.length === 0 ? <Text style={styles.hint}>{strings.serversEmpty}</Text> : null}

            <TextInput
              style={styles.input}
              value={serverDraft}
              onChangeText={setServerDraft}
              placeholder={strings.serversAddPlaceholder}
              placeholderTextColor={colors.disabled}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <TextInput
              style={styles.input}
              value={keyDraft}
              onChangeText={setKeyDraft}
              placeholder={strings.serversKeyPlaceholder}
              placeholderTextColor={colors.disabled}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Pressable
              style={[styles.button, !serverDraft.trim() && styles.buttonDisabled]}
              disabled={!serverDraft.trim()}
              onPress={() => void addServer(serverDraft, keyDraft || undefined)}
            >
              <Text style={styles.buttonText}>{strings.serversAddButton}</Text>
            </Pressable>
            <Pressable style={styles.button} onPress={() => void addServer('127.0.0.1:9000')}>
              <Text style={styles.buttonText}>{strings.serversAddTermux}</Text>
            </Pressable>

            <Pressable style={styles.helpHeader} onPress={() => setHelpOpen(!helpOpen)}>
              <Icon name="help-circle-outline" size={20} color={colors.textSecondary} />
              <Text style={styles.helpTitle}>{strings.serversHelpTitle}</Text>
            </Pressable>
            {helpOpen ? (
              <View style={styles.helpCard}>
                <Text style={styles.helpBody}>{strings.serversHelpBody}</Text>
                <Text style={styles.helpBody}>{strings.serversHelpRepoNote}</Text>
              </View>
            ) : null}
          </>
        ) : null}

        {tab === 'queue' ? (
          <>
            <Text style={styles.hint}>{strings.queueHint}</Text>
            {queueItems.length === 0 ? (
              <Text style={styles.hint}>{strings.queueEmpty}</Text>
            ) : (
              <>
                {/* v5.6 — one-line summary: the counts at a glance instead of
                    eyeballing the per-item status rows. */}
                <Text style={styles.queueSummary}>
                  {strings.queueSummary
                    .replace(
                      '%1',
                      String(queueItems.filter((i) => i.status === 'downloading').length),
                    )
                    .replace(
                      '%2',
                      String(queueItems.filter((i) => i.status === 'queued').length),
                    )
                    .replace(
                      '%3',
                      String(queueItems.filter((i) => i.status === 'done').length),
                    )}
                </Text>
                {queueItems.map((item) => (
                  <View key={item.id} style={styles.row}>
                    <View style={styles.rowMain}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {item.label}
                      </Text>
                      <Text
                        style={
                          item.status === 'failed'
                            ? [styles.rowSub, styles.rowSubFailed, { color: accent }]
                            : item.status === 'done'
                              ? [styles.rowSub, styles.rowSubDone]
                              : styles.rowSub
                        }
                        numberOfLines={2}
                      >
                        {queueStatusText(item)}
                      </Text>
                      {item.status === 'downloading' && item.progress != null ? (
                        <View style={styles.barTrack}>
                          <View
                            style={[
                              styles.barFill,
                              { width: `${Math.max(2, Math.round(item.progress * 100))}%`, backgroundColor: accent },
                            ]}
                          />
                        </View>
                      ) : null}
                    </View>
                    {item.status === 'queued' || item.status === 'downloading' ? (
                      <Pressable
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel={strings.queueCancelItemLabel}
                        onPress={() => useDownloadQueueStore.getState().cancelItem(item.id)}
                      >
                        <Icon name="close-outline" size={22} color={accent} />
                      </Pressable>
                    ) : item.status === 'failed' || item.status === 'cancelled' ? (
                      <Pressable
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel={strings.queueRetryItemLabel}
                        onPress={() => useDownloadQueueStore.getState().retryItem(item.id)}
                      >
                        <Icon name="refresh-outline" size={22} color={colors.textSecondary} />
                      </Pressable>
                    ) : (
                      <Icon name="checkmark-circle-outline" size={22} color={colors.success} />
                    )}
                  </View>
                ))}
                <View style={styles.selectionBar}>
                  <Pressable
                    style={styles.button}
                    onPress={() => {
                      useDownloadQueueStore.getState().clearFinished();
                      showToast(strings.queueClearedToast);
                    }}
                  >
                    <Text style={styles.buttonText}>{strings.queueClearFinished}</Text>
                  </Pressable>
                  <Pressable
                    style={styles.button}
                    onPress={() => useDownloadQueueStore.getState().cancelAll()}
                  >
                    <Text style={styles.buttonText}>{strings.queueCancelAll}</Text>
                  </Pressable>
                </View>
              </>
            )}

            <View style={styles.toggleRow}>
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle}>{strings.autoDownloadOnShare}</Text>
                <Text style={styles.rowSub}>{strings.autoDownloadOnShareHint}</Text>
              </View>
              <Switch
                value={autoDownloadOnShare}
                onValueChange={(v) => void setAutoDownloadOnShare(v)}
                trackColor={{ false: colors.border, true: accent }}
                thumbColor="#FFFFFF"
              />
            </View>

            {/* v5.1.1 — heads-up banners for downloads that finish or fail
                while the user is inside another app (share-in flow). */}
            <View style={styles.toggleRow}>
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle}>{strings.downloadNotifications}</Text>
                <Text style={styles.rowSub}>{strings.downloadNotificationsHint}</Text>
              </View>
              <Switch
                value={downloadNotificationsEnabled}
                onValueChange={(v) => {
                  void setDownloadNotificationsEnabled(v);
                  if (v) {
                    // Enabling the feature is the natural moment to ask for
                    // the Android 13+ POST_NOTIFICATIONS permission.
                    void import('@/services/downloadNotifications').then((m) =>
                      m.ensureDownloadNotificationPermission(),
                    );
                  }
                }}
                trackColor={{ false: colors.border, true: accent }}
                thumbColor="#FFFFFF"
              />
            </View>
          </>
        ) : null}
      </View>
    </SettingsSection>
  );
}

const styles = StyleSheet.create({
  tabBody: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  hint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    paddingHorizontal: spacing.sm,
    lineHeight: 18,
  },
  warn: {
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    paddingHorizontal: spacing.sm,
  },
  input: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    paddingHorizontal: spacing.md,
    minHeight: 44,
    marginHorizontal: spacing.sm,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  inputMulti: {
    minHeight: 88,
    textAlignVertical: 'top',
    paddingTop: spacing.md,
  },
  selectionBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    marginHorizontal: spacing.sm,
    padding: spacing.md,
    marginTop: spacing.md,
    minHeight: hitTarget,
  },
  barTrack: {
    height: 3,
    backgroundColor: colors.border,
    borderRadius: radius.pill,
    marginTop: 6,
    overflow: 'hidden',
  },
  barFill: {
    height: 3,
    borderRadius: radius.pill,
  },
  rowSubFailed: {
    fontFamily: fonts.semiBold,
  },
  rowSubDone: {
    color: colors.success,
  },
  /** v5.6 — the aggregate line above the queue items. */
  queueSummary: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    paddingHorizontal: spacing.sm,
  },
  card: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    marginHorizontal: spacing.sm,
    padding: spacing.md,
    gap: spacing.sm,
  },
  value: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  button: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    minHeight: hitTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    marginHorizontal: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    marginHorizontal: spacing.sm,
    padding: spacing.md,
    minHeight: hitTarget,
  },
  rowMain: {
    flex: 1,
  },
  // v5.6 — the accent fill is applied inline (the user's color).
  orderBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xs,
    textAlign: 'center',
    textAlignVertical: 'center',
    overflow: 'hidden',
    paddingTop: 1,
  },
  orderBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderBtnDisabled: {
    opacity: 0.35,
  },
  rowTitle: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  rowSub: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    textAlign: 'left',
    writingDirection: 'ltr',
    marginTop: 2,
  },
  rowMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
  },
  stars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sectionLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  helpHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.md,
    minHeight: hitTarget,
  },
  helpTitle: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    flex: 1,
  },
  helpCard: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    marginHorizontal: spacing.sm,
    padding: spacing.md,
    gap: spacing.sm,
  },
  helpBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    lineHeight: 19,
    textAlign: 'right',
  },
});
