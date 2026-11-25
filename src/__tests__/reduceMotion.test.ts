import { Animated } from 'react-native';
import { motionMs, motionSpring, setReduceMotionForTests, isReduceMotion } from '@/ui/reduceMotion';

describe('reduceMotion', () => {
  afterEach(() => setReduceMotionForTests(false));

  it('keeps durations when motion is on and zeroes them when reduced', () => {
    expect(motionMs(150)).toBe(150);
    setReduceMotionForTests(true);
    expect(isReduceMotion()).toBe(true);
    expect(motionMs(150)).toBe(0);
  });

  it('motionSpring uses a spring normally and an instant jump when reduced', () => {
    const springSpy = jest.spyOn(Animated, 'spring');
    const timingSpy = jest.spyOn(Animated, 'timing');
    motionSpring(new Animated.Value(0), 1, 4);
    expect(springSpy).toHaveBeenCalledTimes(1);
    setReduceMotionForTests(true);
    motionSpring(new Animated.Value(0), 1, 4);
    expect(springSpy).toHaveBeenCalledTimes(1);
    expect(timingSpy).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ duration: 0 }));
    springSpy.mockRestore();
    timingSpy.mockRestore();
  });
});
