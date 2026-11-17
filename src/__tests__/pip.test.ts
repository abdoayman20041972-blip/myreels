import {
  needsManualPipEnter,
  shouldEnterPipOnBackground,
  PIP_NATIVE_AUTO_SDK,
} from '@/domain/pip';

/**
 * v6.2 — the pre-Android-12 PiP decision (the user's Android 11 phone:
 * «ميزة pip لا تعمل لاني اندرويد ١١»).
 */
describe('domain/pip — manual PiP entry below Android 12', () => {
  describe('needsManualPipEnter', () => {
    it('Android 8–11 needs the manual call', () => {
      for (const sdk of [26, 28, 29, 30]) {
        expect(needsManualPipEnter(sdk)).toBe(true);
      }
    });

    it('Android 12+ relies on the native auto-enter', () => {
      for (const sdk of [31, 32, 33, 34, 35]) {
        expect(needsManualPipEnter(sdk)).toBe(false);
      }
    });

    it('the boundary is SDK 31', () => {
      expect(PIP_NATIVE_AUTO_SDK).toBe(31);
    });
  });

  describe('shouldEnterPipOnBackground', () => {
    const base = {
      isActive: true,
      pipEnabled: true,
      playing: true,
      pipSupported: true,
    };

    it('fires on Android 11 with everything on', () => {
      expect(shouldEnterPipOnBackground(30, base.isActive, base.pipEnabled, base.playing, base.pipSupported)).toBe(true);
    });

    it('never fires on Android 12+ (the native auto-enter owns it)', () => {
      expect(shouldEnterPipOnBackground(31, base.isActive, base.pipEnabled, base.playing, base.pipSupported)).toBe(false);
      expect(shouldEnterPipOnBackground(34, base.isActive, base.pipEnabled, base.playing, base.pipSupported)).toBe(false);
    });

    it('a paused video never floats over the home screen', () => {
      expect(shouldEnterPipOnBackground(30, base.isActive, base.pipEnabled, false, base.pipSupported)).toBe(false);
    });

    it('respects the user setting', () => {
      expect(shouldEnterPipOnBackground(30, base.isActive, false, base.playing, base.pipSupported)).toBe(false);
    });

    it('only the ACTIVE feed item enters PiP', () => {
      expect(shouldEnterPipOnBackground(30, false, base.pipEnabled, base.playing, base.pipSupported)).toBe(false);
    });

    it('devices without the PiP feature are skipped', () => {
      expect(shouldEnterPipOnBackground(30, base.isActive, base.pipEnabled, base.playing, false)).toBe(false);
    });
  });
});
