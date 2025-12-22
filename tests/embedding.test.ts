import { DeterministicHashEmbedding } from '../src/modules/semantic/embeddingProvider.js';

describe('DeterministicHashEmbedding', () => {
  test('same input -> same vector', async () => {
    const p = new DeterministicHashEmbedding(8);
    const a = await p.embed('hello');
    const b = await p.embed('hello');
    expect(a).toEqual(b);
    expect(a).toHaveLength(8);
  });

  test('different input -> likely different', async () => {
    const p = new DeterministicHashEmbedding(8);
    const a = await p.embed('hello');
    const b = await p.embed('world');
    expect(a).not.toEqual(b);
  });
});
