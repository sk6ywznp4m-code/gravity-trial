/**
 * Проверка Telegram Mini App initData.
 * Алгоритм: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 *
 *   secret_key = HMAC_SHA256(key="WebAppData", data=bot_token)
 *   hash       = hex(HMAC_SHA256(key=secret_key, data=data_check_string))
 *
 * data_check_string — все поля, кроме hash, отсортированные по ключу, в формате key=value через \n.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  photo_url?: string;
}

export interface ValidatedInitData {
  user: TelegramUser;
  authDate: Date;
  queryId?: string;
  startParam?: string;
}

export class TelegramAuthError extends Error {
  constructor(
    public readonly reason: "missing_hash" | "bad_signature" | "expired" | "missing_user" | "malformed" | "future_date",
  ) {
    super(`Telegram initData rejected: ${reason}`);
  }
}

export function computeInitDataHash(params: URLSearchParams, botToken: string): string {
  const pairs: string[] = [];
  for (const [k, v] of params) if (k !== "hash") pairs.push(`${k}=${v}`);
  pairs.sort();
  const dataCheckString = pairs.join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  return createHmac("sha256", secret).update(dataCheckString).digest("hex");
}

export function validateInitData(
  initData: string,
  botToken: string,
  opts: { maxAgeSeconds: number; now?: Date },
): ValidatedInitData {
  if (!botToken) throw new TelegramAuthError("bad_signature");
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(initData);
  } catch {
    throw new TelegramAuthError("malformed");
  }
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) throw new TelegramAuthError("missing_hash");

  const expected = computeInitDataHash(params, botToken);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(hash.toLowerCase(), "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new TelegramAuthError("bad_signature");

  const authDateSec = Number(params.get("auth_date"));
  if (!Number.isFinite(authDateSec) || authDateSec <= 0) throw new TelegramAuthError("malformed");
  const nowSec = Math.floor((opts.now ?? new Date()).getTime() / 1000);
  if (authDateSec - nowSec > 60) throw new TelegramAuthError("future_date");
  if (nowSec - authDateSec > opts.maxAgeSeconds) throw new TelegramAuthError("expired");

  const userRaw = params.get("user");
  if (!userRaw) throw new TelegramAuthError("missing_user");
  let user: TelegramUser;
  try {
    user = JSON.parse(userRaw) as TelegramUser;
  } catch {
    throw new TelegramAuthError("malformed");
  }
  if (!Number.isSafeInteger(user.id) || user.id <= 0) throw new TelegramAuthError("missing_user");

  return {
    user,
    authDate: new Date(authDateSec * 1000),
    queryId: params.get("query_id") ?? undefined,
    startParam: params.get("start_param") ?? undefined,
  };
}

/** Для тестов: собрать корректно подписанную initData. */
export function signInitDataForTest(fields: Record<string, string>, botToken: string): string {
  const params = new URLSearchParams(fields);
  params.set("hash", computeInitDataHash(params, botToken));
  return params.toString();
}
