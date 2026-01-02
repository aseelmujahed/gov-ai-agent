import crypto from 'crypto';
/**
 * Deterministic, local-only embedding for MVP/dev.
 * Produces a stable vector of length `dims` for a given text.
 */
export class DeterministicHashEmbedding {
    dims;
    constructor(dims = 128) {
        this.dims = dims;
    }
    async embed(text) {
        const vec = [];
        let counter = 0;
        while (vec.length < this.dims) {
            const h = crypto
                .createHash('sha256')
                .update(text)
                .update(String(counter++))
                .digest();
            for (let i = 0; i + 4 <= h.length && vec.length < this.dims; i += 4) {
                const u32 = h.readUInt32BE(i);
                const x = u32 / 0xffffffff; // [0, 1]
                vec.push(x * 2 - 1); // [-1, 1]
            }
        }
        return vec;
    }
}
