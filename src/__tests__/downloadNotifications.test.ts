import {
  collectSettlements,
  summarize,
  type QueueSnapshotItem,
} from '../domain/downloadNotifications';

/**
 * v5.1.1 — the pure heart of download-result notifications: which queue
 * settlements are NEW (and thus notify-able), and how a burst collapses
 * into summaries. The service side (channels, scheduling) is native-mocked
 * territory; these rules must hold on their own.
 */

const item = (id: string, status: QueueSnapshotItem['status'], extra?: Partial<QueueSnapshotItem>): QueueSnapshotItem => ({
  id,
  status,
  label: `label-${id}`,
  error: status === 'failed' ? `boom-${id}` : null,
  ...extra,
});

describe('collectSettlements', () => {
  it('reports a download that fails after being active', () => {
    const diff = collectSettlements(
      { a: 'downloading' },
      [item('a', 'failed')],
    );
    expect(diff.settlements).toEqual([
      { kind: 'failed', id: 'a', label: 'label-a', error: 'boom-a' },
    ]);
    expect(diff.next).toEqual({ a: 'failed' });
  });

  it('reports a download that succeeds after being queued', () => {
    const diff = collectSettlements({ a: 'queued' }, [item('a', 'done')]);
    expect(diff.settlements).toEqual([
      { kind: 'done', id: 'a', label: 'label-a', error: null },
    ]);
  });

  it('ignores items it has never seen settle (already settled on attach)', () => {
    const diff = collectSettlements({}, [item('a', 'failed'), item('b', 'done')]);
    expect(diff.settlements).toEqual([]);
    expect(diff.next).toEqual({ a: 'failed', b: 'done' });
  });

  it('does not re-report an already settled item', () => {
    const first = collectSettlements({ a: 'downloading' }, [item('a', 'failed')]);
    const second = collectSettlements(first.next, [item('a', 'failed')]);
    expect(second.settlements).toEqual([]);
  });

  it('reports again after a retry passes through queued', () => {
    // failed -> retryItem -> queued -> fails again
    const afterFail = collectSettlements({ a: 'downloading' }, [item('a', 'failed')]);
    const afterRetry = collectSettlements(afterFail.next, [item('a', 'queued')]);
    const afterRefail = collectSettlements(afterRetry.next, [item('a', 'failed')]);
    expect(afterRetry.settlements).toEqual([]);
    expect(afterRefail.settlements.length).toBe(1);
    expect(afterRefail.settlements[0].kind).toBe('failed');
  });

  it('never reports cancelled items', () => {
    const diff = collectSettlements({ a: 'downloading', b: 'queued' }, [
      item('a', 'cancelled'),
      item('b', 'cancelled'),
    ]);
    expect(diff.settlements).toEqual([]);
  });

  it('drops removed items from the next snapshot', () => {
    const diff = collectSettlements({ a: 'done', b: 'downloading' }, [item('b', 'done')]);
    expect(diff.next).toEqual({ b: 'done' });
  });
});

describe('summarize', () => {
  it('returns nothing for no settlements', () => {
    expect(summarize([])).toEqual([]);
  });

  it('keeps failures first and carries the lead reason', () => {
    const out = summarize([
      { kind: 'done', id: 'x', label: 'l-x', error: null },
      { kind: 'failed', id: 'a', label: 'l-a', error: 'e-a' },
      { kind: 'failed', id: 'b', label: 'l-b', error: 'e-b' },
    ]);
    expect(out.map((s) => [s.kind, s.count])).toEqual([
      ['failed', 2],
      ['done', 1],
    ]);
    expect(out[0].lead.error).toBe('e-a');
    expect(out[0].rest.length).toBe(1);
    expect(out[1].lead.label).toBe('l-x');
  });
});
