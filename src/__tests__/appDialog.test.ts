import { appAlert, currentDialog, resetDialogsForTest, resolveDialog } from '@/ui/appDialog';

describe('appDialog', () => {
  beforeEach(() => resetDialogsForTest());
  it('queues in order and runs the pressed button', () => {
    const fn = jest.fn();
    appAlert('a', 'm', [{ text: 'Del', style: 'destructive', onPress: fn }]);
    appAlert('b');
    const first = currentDialog()!;
    expect(first.title).toBe('a');
    resolveDialog(first.id, first.buttons[0]);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(currentDialog()?.title).toBe('b');
  });
  it('cancel without handler just closes', () => {
    appAlert('x', undefined, [{ text: 'No', style: 'cancel' }]);
    const r = currentDialog()!;
    resolveDialog(r.id, null);
    expect(currentDialog()).toBeNull();
  });
});
