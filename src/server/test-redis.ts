import type { RedisStorage } from './redis.ts';

export class MemoryRedis implements RedisStorage {
  private data = new Map<string, string>();
  private versions = new Map<string, number>();
  abortWithNull = false;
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

  async watch(...keys: string[]) {
    const snapshot = keys.map((key) => this.versions.get(key));
    let writes: Record<string, string> | undefined;
    return {
      async multi() {},
      async mSet(values: Record<string, string>) {
        writes = values;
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
        return ['OK'];
      },
      async discard() {},
    };
  }
}
