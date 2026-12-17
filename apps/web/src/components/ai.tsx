import type { MeDto } from "@form/shared";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Sparkles } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../lib/api";
import { keys, useAiStatus } from "../lib/queries";
import { useSession } from "../lib/session";
import { Badge, Button, Sheet, useToast } from "./ui";

const KNOWN_AI_ERRORS = [
  "ai_not_configured",
  "ai_consent_required",
  "ai_limit_reached",
  "ai_busy",
  "ai_timeout",
  "ai_rejected",
  "ai_bad_response",
  "ai_error",
  "ai_voice_unavailable",
  "voice_empty",
  "ai_empty_audio",
  "recognition_resolved",
  "no_nutrition_data",
  "bad_image",
] as const;

/** Понятный текст ошибки ИИ для пользователя. */
export function aiErrorText(t: TFunction, e: unknown): string {
  const code = e instanceof ApiError ? e.code : e instanceof Error ? e.message : "";
  if ((KNOWN_AI_ERRORS as readonly string[]).includes(code)) return t(`ai.errors.${code}`);
  if (code === "network_error") return t("common.networkError");
  return t("common.error");
}

/** Пометка тестового (ненастоящего) ИИ — показывается только в DEV-режиме. */
export function DevAiBadge() {
  const { t } = useTranslation();
  return (
    <span title={t("ai.devNote")}>
      <Badge tone="warn">{t("ai.devBadge")}</Badge>
    </span>
  );
}

export function AiConsentSheet({ open, onClose, onGranted }: { open: boolean; onClose: () => void; onGranted: () => void }) {
  const { t } = useTranslation();
  const { setMe } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const status = useAiStatus().data;
  const [busy, setBusy] = useState(false);
  const isDev = status?.provider === "dev";
  const vendors = status?.processors.join(", ") ?? "";
  const grant = async () => {
    if (!status?.consentVersion) return;
    setBusy(true);
    try {
      // Версия согласия = конкретный поставщик ИИ: при его смене согласие спрашивается заново.
      setMe(await api<MeDto>("/consents", { method: "POST", body: { consents: [{ type: "ai_processing", granted: true, version: status.consentVersion }] } }));
      await qc.invalidateQueries({ queryKey: keys.aiStatus });
      onGranted();
    } catch {
      toast(t("common.error"), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("ai.consentTitle")} testId="ai-consent-sheet">
      <div className="flex gap-3 rounded-2xl bg-accent/10 p-4">
        <Sparkles className="size-5 shrink-0 text-accent" />
        <p className="text-[14px] leading-snug text-ink-2" data-testid="ai-consent-lead">
          {isDev ? t("ai.consentLeadDev") : t("ai.consentLead", { vendors })}
        </p>
      </div>
      {status?.dataUsedForTraining && (
        <div className="mt-3 flex gap-3 rounded-2xl bg-warn/10 p-4" data-testid="ai-consent-training">
          <AlertTriangle className="size-5 shrink-0 text-warn" />
          <p className="text-[13px] leading-snug text-ink-2">{t("ai.consentTraining")}</p>
        </div>
      )}
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[14px] text-ink-2">
        {t("ai.consentItems")
          .split("|")
          .map((s) => (
            <li key={s}>{s}</li>
          ))}
      </ul>
      <p className="mt-3 text-[13px] text-ink-3">{t("ai.consentStorage")}</p>
      <p className="mt-1 text-[13px] text-ink-3">{t("ai.consentHealth")}</p>
      <p className="mt-1 text-[13px] text-ink-3">{t("ai.consentRevoke")}</p>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button onClick={() => void grant()} loading={busy} disabled={!status?.consentVersion} data-testid="ai-consent-agree">
          {t("ai.consentAgree")}
        </Button>
      </div>
    </Sheet>
  );
}

/**
 * Проверка перед действием с ИИ: подключён ли ИИ и есть ли согласие.
 * Без согласия показывает шторку и после согласия выполняет действие.
 */
export function useAiGate() {
  const { t } = useTranslation();
  const toast = useToast();
  const status = useAiStatus();
  const [consentOpen, setConsentOpen] = useState(false);
  const pending = useRef<(() => void) | null>(null);

  const run = useCallback(
    (action: () => void) => {
      const s = status.data;
      if (!s) {
        toast(t("common.loading"));
        return;
      }
      if (!s.enabled) {
        toast(t("ai.notConfigured"), "error");
        return;
      }
      if (!s.consentGiven) {
        pending.current = action;
        setConsentOpen(true);
        return;
      }
      action();
    },
    [status.data, t, toast],
  );

  const sheet = (
    <AiConsentSheet
      open={consentOpen}
      onClose={() => {
        pending.current = null;
        setConsentOpen(false);
      }}
      onGranted={() => {
        setConsentOpen(false);
        const a = pending.current;
        pending.current = null;
        a?.();
      }}
    />
  );
  return { status: status.data, run, sheet };
}
