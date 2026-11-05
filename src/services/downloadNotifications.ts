import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
// Deep imports: the enums live in the .types modules and the eslint
// import/namespace rule cannot see them through the `export *` chain of
// the package index (tsc and the runtime both resolve them fine).
import {
  AndroidImportance,
  AndroidNotificationVisibility,
} from 'expo-notifications/build/NotificationChannelManager.types';
import { AndroidNotificationPriority } from 'expo-notifications/build/Notifications.types';
import {
  collectSettlements,
  summarize,
  type QueueSnapshotItem,
  type Settlement,
} from '../domain/downloadNotifications';
import { useDownloadQueueStore, type QueueStatus } from '../state/downloadQueueStore';
import { useSettingsStore } from '../state/settingsStore';
import { strings } from '../ui/strings.ar';

/**
 * Download-result notifications (v5.1.1).
 *
 * The user asked for exactly this: "أنا شاركت الرابط من انستجرام ورجعت
 * أتصفح — لو فشل التنزيل قول لي وأنا هناك". So while the app is NOT in
 * the foreground, every download that settles raises a local notification:
 *
 *  - FAILURES: a HIGH-importance channel — a heads-up banner slides over
 *    whatever app is on screen (Instagram, WhatsApp, the launcher…),
 *    carrying the item label and the failure reason. Tapping opens MyReels.
 *  - SUCCESSES: a quiet DEFAULT-importance notification ("تم التنزيل").
 *
 * Bursts are collapsed (a 20-link paste that fails entirely produces ONE
 * summary notification, not twenty banners). While the user is inside
 * MyReels nothing is posted — the queue UI already shows the result.
 *
 * The decision logic lives in domain/downloadNotifications.ts (pure,
 * unit-tested); this module only owns the side effects.
 */

const CHANNEL_FAILED = 'downloads-failed';
const CHANNEL_DONE = 'downloads-done';
/** Collapse window — settlements arriving this close together become one
 * notification per kind. */
const FLUSH_DELAY_MS = 1500;
/** Hard cap: with this many pending settlements, flush immediately. */
const MAX_PENDING = 8;

let started = false;
let channelsReady: Promise<void> | null = null;
let lastStatuses: Record<string, QueueStatus> = {};
let pendingFailures: Settlement[] = [];
let pendingSuccesses: Settlement[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** Boot hook (root layout): handler + channel setup + queue subscription. */
export function startDownloadNotifications(): void {
  if (started) {
    return;
  }
  started = true;
  if (Platform.OS !== 'android') {
    return; // MyReels is Android-only; guard keeps tests/web imports safe
  }

  Notifications.setNotificationHandler({
    handleNotification: async () => {
      // Consulted only for notifications that arrive while the app is in
      // the FOREGROUND — the in-app queue UI already covers that case, so
      // no banner is stacked on top of it.
      const inApp = AppState.currentState === 'active';
      return {
        shouldShowBanner: !inApp,
        shouldShowList: !inApp,
        shouldPlaySound: false,
        shouldSetBadge: false,
      };
    },
  });

  useDownloadQueueStore.subscribe((state) => onQueueChange(state.items));
  onQueueChange(useDownloadQueueStore.getState().items);
}

async function createChannels(): Promise<void> {
  await Notifications.setNotificationChannelAsync(CHANNEL_FAILED, {
    name: strings.notifChannelFailName,
    importance: AndroidImportance.HIGH, // heads-up banner
    vibrationPattern: [0, 250, 250, 250],
    lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
  });
  await Notifications.setNotificationChannelAsync(CHANNEL_DONE, {
    name: strings.notifChannelDoneName,
    importance: AndroidImportance.DEFAULT,
    lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
  });
}

function onQueueChange(items: readonly QueueSnapshotItem[]): void {
  const diff = collectSettlements(lastStatuses, items);
  lastStatuses = diff.next;
  if (diff.settlements.length === 0) {
    return;
  }
  // The user is inside MyReels — the queue UI shows the result live.
  if (AppState.currentState === 'active') {
    return;
  }
  if (!useSettingsStore.getState().downloadNotificationsEnabled) {
    return;
  }
  for (const settlement of diff.settlements) {
    if (settlement.kind === 'failed') {
      pendingFailures.push(settlement);
    } else {
      pendingSuccesses.push(settlement);
    }
  }
  if (pendingFailures.length + pendingSuccesses.length >= MAX_PENDING) {
    void flushPending();
    return;
  }
  if (flushTimer != null) {
    clearTimeout(flushTimer);
  }
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushPending();
  }, FLUSH_DELAY_MS);
}

async function flushPending(): Promise<void> {
  if (flushTimer != null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  const failures = pendingFailures;
  const successes = pendingSuccesses;
  pendingFailures = [];
  pendingSuccesses = [];
  if (failures.length === 0 && successes.length === 0) {
    return;
  }
  try {
    if (channelsReady == null) {
      channelsReady = createChannels();
    }
    await channelsReady;
    for (const summary of summarize([...failures, ...successes])) {
      await Notifications.scheduleNotificationAsync({
        content:
          summary.kind === 'failed' ? failedContent(summary) : doneContent(summary),
        trigger: {
          channelId: summary.kind === 'failed' ? CHANNEL_FAILED : CHANNEL_DONE,
        },
      });
    }
  } catch {
    // Notification problems must never break the download pipeline — the
    // queue UI remains the source of truth.
  }
}

type Summary = ReturnType<typeof summarize>[number];

function failedContent(summary: Summary): Notifications.NotificationContentInput {
  const lead = summary.lead;
  const lines = [lead.label];
  if (lead.error) {
    lines.push(strings.notifFailReason.replace('%1', lead.error));
  }
  if (summary.count > 1) {
    lines.push(strings.notifMoreItems.replace('%1', String(summary.count - 1)));
  }
  return {
    title:
      summary.count > 1
        ? strings.notifFailMany.replace('%1', String(summary.count))
        : strings.notifFailTitle,
    body: lines.join('\n'),
    priority: AndroidNotificationPriority.HIGH,
    vibrate: [0, 250, 250, 250],
  };
}

function doneContent(summary: Summary): Notifications.NotificationContentInput {
  return {
    title:
      summary.count > 1
        ? strings.notifDoneMany.replace('%1', String(summary.count))
        : strings.notifDoneTitle,
    body:
      summary.count > 1
        ? strings.notifDoneBody
        : `${summary.lead.label}\n${strings.notifDoneBody}`,
  };
}

/**
 * Android 13+ gates notifications behind POST_NOTIFICATIONS. Called when
 * downloads are enqueued (share-in page, multi-paste, GitHub selection…)
 * so the one-time system dialog appears at a natural moment — right after
 * the user asked for a download. Silently no-ops when the setting is off
 * or permission is already granted; never throws.
 */
export async function ensureDownloadNotificationPermission(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  try {
    if (!useSettingsStore.getState().downloadNotificationsEnabled) {
      return;
    }
    const current = await Notifications.getPermissionsAsync();
    if (!current.granted) {
      await Notifications.requestPermissionsAsync();
    }
  } catch {
    // A permission hiccup must never block a download.
  }
}
