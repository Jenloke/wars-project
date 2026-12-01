import { AI_STYLES } from '@tactics/ai';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STYLE_CHOICE,
  resolveStyle,
  STYLE_CHOICES,
  styleName,
  SURPRISE_STYLE,
} from '../src/session/playstyles';

describe('playstyle choices', () => {
  it('offers every playstyle, then a random pick last', () => {
    expect(STYLE_CHOICES.slice(0, -1).map((choice) => choice.id)).toEqual(
      AI_STYLES.map((style) => style.id),
    );
    expect(STYLE_CHOICES.at(-1)!.id).toBe(SURPRISE_STYLE);
    expect(STYLE_CHOICES.map((choice) => choice.id)).toContain(DEFAULT_STYLE_CHOICE);
    for (const choice of STYLE_CHOICES) expect(choice.summary.length).toBeGreaterThan(10);
  });

  it('keeps a chosen style, and draws a real one for a surprise', () => {
    expect(resolveStyle('defensive', () => 0.5)).toBe('defensive');
    const ids = AI_STYLES.map((style) => style.id);
    expect(resolveStyle(SURPRISE_STYLE, () => 0)).toBe(ids[0]);
    expect(resolveStyle(SURPRISE_STYLE, () => 0.999999)).toBe(ids.at(-1));
    for (let roll = 0; roll < 1; roll += 0.05) {
      expect(ids).toContain(resolveStyle(SURPRISE_STYLE, () => roll));
    }
  });

  it('names a side by its style, balanced when it has none', () => {
    expect(styleName('air')).toBe('Air');
    expect(styleName(undefined)).toBe('Balanced');
    expect(styleName('dragon')).toBe('Balanced');
  });
});
