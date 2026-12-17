import type { Redis } from "ioredis";

/** Хранилище обработанных update_id — защита от повторной обработки при ретраях Telegram. */
export interface DedupStore {
  /** true — update видим впервые и его нужно обработать. */
  claim(updateId: number): Promise<boolean>;
}

export class RedisDedupStore implements DedupStore {
  constructor(
    private readonly redis: Redis,
    private readonly ttlSeconds = 86_400,
  ) {}
  async claim(updateId: number): Promise<boolean> {
    const res = await this.redis.set(`form:tg:update:${updateId}`, "1", "EX", this.ttlSeconds, "NX");
    return res === "OK";
  }
}

/** Резервный вариант для локальной разработки и тестов (один процесс). */
export class MemoryDedupStore implements DedupStore {
  private readonly seen = new Map<number, number>();
  constructor(private readonly max = 10_000) {}
  async claim(updateId: number): Promise<boolean> {
    if (this.seen.has(updateId)) return false;
    this.seen.set(updateId, Date.now());
    if (this.seen.size > this.max) {
      const oldest = this.seen.keys().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
    return true;
  }
}
