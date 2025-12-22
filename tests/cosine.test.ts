import { cosineSimilarity } from '../src/modules/semantic/cosine.js';

describe('cosineSimilarity', () => {
  test('identical vectors -> 1', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1);
  });

  test('orthogonal vectors -> 0', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
  });

  test('handles zero magnitude -> 0', () => {
    expect(cosineSimilarity([0, 0], [0, 0])).toBe(0);
  });

  test('throws on length mismatch', () => {
    expect(() => cosineSimilarity([1], [1, 2])).toThrow(/mismatch/);
  });
});
