import { describe, expect, it } from 'vitest';
import {
  defaultMotion,
  MOTION_CHOICES,
  motionSettings,
  nextMotionChoice,
  parseMotionChoice,
} from '../src/ui/motion';

describe('the animation speed setting', () => {
  it('is normal by default, and fast for those who prefer reduced motion', () => {
    expect(defaultMotion(false)).toBe('normal');
    expect(defaultMotion(true)).toBe('fast');
    expect(parseMotionChoice(null, false)).toBe('normal');
    expect(parseMotionChoice(null, true)).toBe('fast');
  });

  it('reads a stored choice back, and falls back to the default for junk', () => {
    for (const choice of MOTION_CHOICES) {
      expect(parseMotionChoice(choice, false)).toBe(choice);
      expect(parseMotionChoice(choice, true)).toBe(choice);
    }
    expect(parseMotionChoice('slow', false)).toBe('normal');
    expect(parseMotionChoice('', true)).toBe('fast');
  });

  it('steps through normal, fast and off, and round again', () => {
    expect(MOTION_CHOICES.map(nextMotionChoice)).toEqual(['fast', 'off', 'normal']);
  });

  it('halves every duration when fast and plays nothing when off', () => {
    expect(motionSettings('normal', false)).toEqual({ scale: 1, flourish: true });
    expect(motionSettings('fast', false)).toEqual({ scale: 0.5, flourish: true });
    expect(motionSettings('off', false)).toEqual({ scale: 0, flourish: false });
  });

  it('runs at fast speed with no flourishes under reduced motion, unless turned off', () => {
    expect(motionSettings('normal', true)).toEqual({ scale: 0.5, flourish: false });
    expect(motionSettings('fast', true)).toEqual({ scale: 0.5, flourish: false });
    expect(motionSettings('off', true)).toEqual({ scale: 0, flourish: false });
  });
});
