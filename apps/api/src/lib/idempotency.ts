import { createHash } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Db } from "../db.js";
import { Prisma } from "../db.js";
import { AppError } from "./errors.js";

const KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;

/**
 * Защита от повторных операций. Клиент отправляет заголовок Idempotency-Key;
 * повтор с тем же ключом и телом возвращает сохранённый ответ, а не создаёт дубль.
 * Без заголовка операция выполняется как обычно.
 */
export async function withIdempotency<T>(
  db: Db,
  req: FastifyRequest,
  reply: FastifyReply,
  userId: string,
  statusCode: number,
  fn: () => Promise<T>,
): Promise<T> {
  const key = req.headers["idempotency-key"];
  if (typeof key !== "string" || key.length === 0) return fn();
  if (!KEY_RE.test(key)) throw new AppError(400, "bad_idempotency_key", "Idempotency-Key must be 8–128 chars [A-Za-z0-9_-]");

  const route = `${req.method} ${req.routeOptions.url ?? req.url}`;
  const requestHash = createHash("sha256").update(JSON.stringify(req.body ?? null)).digest("hex");

  const existing = await db.idempotencyKey.findUnique({ where: { userId_key: { userId, key } } });
  if (existing) {
    if (existing.route !== route || existing.requestHash !== requestHash) {
      throw new AppError(422, "idempotency_key_reused", "Idempotency-Key was already used with a different request");
    }
    reply.header("idempotent-replay", "true");
    reply.code(existing.statusCode);
    return existing.responseBody as T;
  }

  const result = await fn();
  try {
    await db.idempotencyKey.create({
      data: { userId, key, route, requestHash, statusCode, responseBody: JSON.parse(JSON.stringify(result ?? null)) },
    });
  } catch (e) {
    // Параллельный запрос с тем же ключом успел записать ответ — это не ошибка операции.
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
  }
  return result;
}
