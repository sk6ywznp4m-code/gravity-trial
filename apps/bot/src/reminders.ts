import { GrammyError, InlineKeyboard } from "grammy";
import type { DueReminder, FormApi } from "./api-client.js";

/**
 * Отправка напоминаний. Раз в минуту бот спрашивает у API, что пора отправить (API сам учитывает часовой пояс,
 * выбранное время, тихие часы и не выдаёт одно напоминание дважды), отправляет и сообщает результат.
 */
export type SendFn = (chatId: number, text: string, keyboard: InlineKeyboard | undefined) => Promise<unknown>;

/** Пользователь заблокировал бота, удалил аккаунт или ни разу не открывал чат — писать ему бессмысленно. */
export function isUnreachable(err: unknown): boolean {
  if (!(err instanceof GrammyError)) return false;
  if (err.error_code === 403) return true;
  return err.error_code === 400 && /chat not found|user not found/i.test(err.description);
}

function keyboardFor(webAppUrl: string, r: DueReminder): InlineKeyboard | undefined {
  if (!webAppUrl.startsWith("https://")) return undefined;
  const url = r.route ? `${webAppUrl.replace(/\/$/, "")}/#/${r.route}` : webAppUrl;
  return new InlineKeyboard().webApp(r.buttonText, url);
}

const pause = (ms: number) => new Promise((res) => setTimeout(res, ms));

export function createReminderTick(opts: { api: FormApi; send: SendFn; webAppUrl: string; delayMs?: number; log?: (msg: string) => void }) {
  let running = false;
  const log = opts.log ?? ((m: string) => console.error(m));
  /** Один проход. Параллельные проходы не запускаются (если предыдущий ещё идёт — пропуск). */
  return async function tick(): Promise<{ sent: number; failed: number; skipped: boolean }> {
    if (running) return { sent: 0, failed: 0, skipped: true };
    running = true;
    let sent = 0;
    let failed = 0;
    try {
      const items = await opts.api.dueReminders();
      for (const r of items) {
        try {
          await opts.send(r.telegramId, r.text, keyboardFor(opts.webAppUrl, r));
          sent++;
          await opts.api.reportReminder(r.deliveryId, "sent").catch((e: Error) => log(`reminder report failed: ${e.message}`));
        } catch (err) {
          failed++;
          const blocked = isUnreachable(err);
          const message = err instanceof Error ? err.message : String(err);
          await opts.api.reportReminder(r.deliveryId, blocked ? "blocked" : "failed", message).catch((e: Error) => log(`reminder report failed: ${e.message}`));
          if (!blocked) log(`reminder send failed (${r.type}): ${message}`);
        }
        // Не превышаем лимиты Telegram на рассылку (~30 сообщений в секунду).
        if (opts.delayMs !== 0) await pause(opts.delayMs ?? 50);
      }
    } catch (err) {
      log(`reminders: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      running = false;
    }
    return { sent, failed, skipped: false };
  };
}

/** Запуск по расписанию: раз в минуту, первый проход — сразу. Возвращает функцию остановки. */
export function startReminderLoop(tick: () => Promise<unknown>, intervalMs = 60_000): () => void {
  void tick();
  const id = setInterval(() => void tick(), intervalMs);
  return () => clearInterval(id);
}
