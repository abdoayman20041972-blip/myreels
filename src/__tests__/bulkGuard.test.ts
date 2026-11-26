const mockLog = jest.fn();
jest.mock('../ui/errorLog', () => ({
  appendErrorLog: (e: unknown) => mockLog(e),
  formatCapturedError: () => '',
}));

import { guardBulkFailure } from '../features/folders/bulkGuard';

describe('guardBulkFailure', () => {
  beforeEach(() => mockLog.mockClear());

  it('logs the rejection and runs the reset (busy off + failure toast path)', async () => {
    const onFailure = jest.fn();
    const chain = Promise.reject(new Error('db gone')).catch(
      guardBulkFailure('restore', onFailure),
    );
    await expect(chain).resolves.toBeUndefined();
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(mockLog).toHaveBeenCalledTimes(1);
    const entry = mockLog.mock.calls[0][0] as { message: string; stack?: string; at: number };
    expect(entry.message).toContain('[bulk:restore]');
    expect(entry.message).toContain('db gone');
    expect(typeof entry.at).toBe('number');
  });

  it('turns a non-Error rejection into a log entry too', async () => {
    const onFailure = jest.fn();
    await Promise.reject('plain string').catch(guardBulkFailure('delete', onFailure));
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect((mockLog.mock.calls[0][0] as { message: string }).message).toContain('plain string');
  });

  it('a resolved op never touches the failure path', async () => {
    const onFailure = jest.fn();
    await Promise.resolve('ok').then(() => 'done').catch(guardBulkFailure('hide', onFailure));
    expect(onFailure).not.toHaveBeenCalled();
    expect(mockLog).not.toHaveBeenCalled();
  });
});
