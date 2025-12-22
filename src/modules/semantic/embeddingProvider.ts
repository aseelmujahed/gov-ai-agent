import crypto from 'crypto';

/**
 * MVP embedding provider.
 * Replace this with a real embedding model (Azure OpenAI / OpenAI / etc.)
 */
export interface EmbeddingProvider {
  embed(text: string): Promise<number[]>;
}

export class DeterministicHashEmbedding implements EmbeddingProvider {
  constructor(private readonly dims = 128) {}

  async embed(text: string): Promise<number[]> {
    const buf = crypto.createHash('sha256').update(text).digest();
    const out: number[] = new Array(this.dims).fill(0);
    for (let i = 0; i < this.dims; i++) {
      const b = buf[i % buf.length]!;
      // Map byte to [-1, 1]
      out[i] = (b / 255) * 2 - 1;
    }
    return out;
  }
}
