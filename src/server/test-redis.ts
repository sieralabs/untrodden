import type { RedisStorage } from './redis.ts';

export class MemoryRedis implements RedisStorage {
  private data = new Map<string, string>();
  private hashes = new Map<string, Map<string, string>>();
  private versions = new Map<string, number>();
  abortWithNull = false;
  omitMSetReply = false;
  conflicts = 0;

  private write(key: string, value: string) {
    this.data.set(key, value);
    this.versions.set(key, (this.versions.get(key) ?? 0) + 1);
  }

  async get(key: string) {
    return this.data.get(key);
  }

  async set(key: string, value: string, { nx }: { nx: true }) {
    if (nx && this.data.has(key)) return '';
    this.write(key, value);
    return 'OK';
  }

  async mGet(keys: string[]) {
    return keys.map((key) => this.data.get(key) ?? null);
  }

  hGetAll(key: string) {
    return Object.fromEntries(this.hashes.get(key) ?? []);
  }

  async watch(...keys: string[]) {
    const snapshot = keys.map((key) => this.versions.get(key));
    let writes: Record<string, string> | undefined;
    let hashWrite: { key: string; fields: Record<string, string> } | undefined;
    return {
      async multi() {},
      async mSet(values: Record<string, string>) {
        writes = values;
      },
      async hSet(key: string, fields: Record<string, string>) {
        hashWrite = { key, fields };
      },
      exec: async () => {
        if (!writes) throw new Error('No queued writes');
        if (
          keys.some((key, index) => this.versions.get(key) !== snapshot[index])
        ) {
          this.conflicts++;
          return this.abortWithNull ? null : [];
        }
        for (const [key, value] of Object.entries(writes))
          this.write(key, value);
        if (!hashWrite) return ['OK'];
        const { key, fields } = hashWrite;
        const hash = this.hashes.get(key) ?? new Map<string, string>();
        const added = Object.keys(fields).filter(
          (field) => !hash.has(field)
        ).length;
        for (const [field, value] of Object.entries(fields))
          hash.set(field, value);
        this.hashes.set(key, hash);
        this.versions.set(key, (this.versions.get(key) ?? 0) + 1);
        return this.omitMSetReply ? [added] : ['OK', added];
      },
      async discard() {},
    };
  }
}
