import type { CoachMessageDto } from "@form/shared";
import { ArrowUp, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DevAiBadge, aiErrorText, useAiGate } from "../components/ai";
import { PageHeader, Screen } from "../components/Shell";
import { Button, Card, CenterSpinner, IconButton, cx, useToast } from "../components/ui";
import { useClearCoach, useCoachMessages, useSendCoachMessage } from "../lib/queries";

function Bubble({ m }: { m: Pick<CoachMessageDto, "role" | "text"> }) {
  const mine = m.role === "user";
  return (
    <div className={cx("flex", mine ? "justify-end" : "justify-start")}>
      <div
        data-testid={mine ? "coach-msg-user" : "coach-msg-assistant"}
        className={cx(
          "max-w-[85%] whitespace-pre-wrap rounded-3xl px-4 py-3 text-[15px] leading-snug [overflow-wrap:anywhere]",
          mine ? "rounded-br-md bg-accent text-accent-ink" : "rounded-bl-md bg-card text-ink",
        )}
      >
        {m.text}
      </div>
    </div>
  );
}

export function CoachScreen() {
  const { t } = useTranslation();
  const toast = useToast();
  const gate = useAiGate();
  const status = gate.status;
  const ready = Boolean(status?.enabled && status.consentGiven);
  const history = useCoachMessages(ready);
  const send = useSendCoachMessage();
  const clear = useClearCoach();
  const [text, setText] = useState("");
  const [pendingText, setPendingText] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const messages = history.data?.messages ?? [];

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, pendingText]);

  const submit = (value = text) => {
    const v = value.trim();
    if (!v || send.isPending) return;
    gate.run(async () => {
      setText("");
      setPendingText(v);
      try {
        await send.mutateAsync(v);
      } catch (e) {
        setText(v);
        toast(aiErrorText(t, e), "error");
      } finally {
        setPendingText(null);
      }
    });
  };

  const onClear = () => {
    if (window.confirm(t("coach.clearConfirm"))) clear.mutate();
  };

  const left = status ? status.limits.coach.limit - status.limits.coach.used : null;

  return (
    <Screen testId="coach-screen" className="!pb-[calc(var(--nav-h)+var(--safe-bottom)+96px)]">
      <PageHeader
        title={t("coach.title")}
        right={
          <>
            {status?.provider === "dev" && <DevAiBadge />}
            {messages.length > 0 && (
              <IconButton label={t("coach.clear")} onClick={onClear} className="size-9">
                <Trash2 className="size-4" />
              </IconButton>
            )}
          </>
        }
      />

      {!status ? (
        <CenterSpinner />
      ) : !status.enabled ? (
        <Card className="flex flex-col items-center py-8 text-center" testId="coach-not-connected">
          <div className="grid size-16 place-items-center rounded-3xl bg-card-2">
            <Sparkles className="size-7 text-ink-3" />
          </div>
          <p className="mt-3 max-w-sm text-[14px] text-ink-2">{t("coach.notConnected")}</p>
        </Card>
      ) : (
        <>
          {messages.length === 0 && !pendingText && (
            <>
              <Card className="flex flex-col items-center py-6 text-center">
                <div className="grid size-14 place-items-center rounded-3xl bg-accent/15">
                  <Sparkles className="size-6 text-accent" />
                </div>
                <p className="mt-3 max-w-sm text-[14px] text-ink-2">{t("coach.lead")}</p>
                {!status.consentGiven && (
                  <Button className="mt-4" onClick={() => gate.run(() => undefined)} data-testid="coach-enable">
                    {t("coach.enable")}
                  </Button>
                )}
              </Card>
              <div className="mt-5 px-1 text-[13px] font-semibold text-ink-3">{t("coach.examples")}</div>
              <div className="mt-2 space-y-2">
                {(["q1", "q2", "q3"] as const).map((q) => (
                  <button
                    key={q}
                    onClick={() => submit(t(`coach.${q}`))}
                    className="block w-full rounded-2xl rounded-bl-md bg-card px-4 py-3 text-left text-[14px] text-ink-2 active:scale-[0.99]"
                  >
                    {t(`coach.${q}`)}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="space-y-2" data-testid="coach-messages">
            {history.isLoading && ready && <CenterSpinner />}
            {messages.map((m) => (
              <Bubble key={m.id} m={m} />
            ))}
            {pendingText && (
              <>
                <Bubble m={{ role: "user", text: pendingText }} />
                <div className="flex items-center gap-2 px-2 text-[13px] text-ink-3">
                  <span className="flex gap-1">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="size-1.5 animate-bounce rounded-full bg-ink-3" style={{ animationDelay: `${i * 120}ms` }} />
                    ))}
                  </span>
                  {t("coach.thinking")}
                </div>
              </>
            )}
          </div>
          <p className="mt-4 px-1 text-[12px] text-ink-3">
            {t("coach.disclaimer")}
            {left != null && status.consentGiven && ` · ${t("coach.limit", { n: Math.max(0, left) })}`}
          </p>
          <div ref={bottom} />

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            className="fixed inset-x-0 z-30 border-t border-line/60 bg-bg/90 backdrop-blur-xl"
            style={{ bottom: "calc(var(--nav-h) + var(--safe-bottom))" }}
          >
            <div className="mx-auto flex max-w-[560px] items-end gap-2 px-4 py-2.5">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, 2000))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
                rows={1}
                placeholder={t("coach.placeholder")}
                data-testid="coach-input"
                className="max-h-32 min-h-11 flex-1 resize-none rounded-3xl border border-line bg-card px-4 py-2.5 text-[16px] text-ink outline-none placeholder:text-ink-3 focus:border-accent"
              />
              <IconButton
                label={t("coach.send")}
                type="submit"
                disabled={!text.trim() || send.isPending}
                data-testid="coach-send"
                className="size-11 shrink-0 bg-accent text-accent-ink disabled:opacity-40"
              >
                <ArrowUp className="size-5" />
              </IconButton>
            </div>
          </form>
        </>
      )}
      {gate.sheet}
    </Screen>
  );
}
