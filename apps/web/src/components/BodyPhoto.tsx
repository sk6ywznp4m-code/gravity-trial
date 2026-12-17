import { BODY_VIEWS, type BodyAssessmentDto, type BodyView, type MeDto } from "@form/shared";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, ScanLine, ShieldCheck } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../lib/api";
import { fmt } from "../lib/format";
import { compressImage } from "../lib/media";
import { useAddMeasurement } from "../lib/queries";
import { useSession } from "../lib/session";
import { DevAiBadge, aiErrorText, useAiGate } from "./ai";
import { Badge, Button, Card, Chip, Sheet, Spinner, useToast } from "./ui";

/** Версия текста согласия на обработку фото тела. */
export const BODY_PHOTOS_CONSENT_VERSION = "2026-12";

function BodyConsentSheet({ open, onClose, onGranted }: { open: boolean; onClose: () => void; onGranted: () => void }) {
  const { t } = useTranslation();
  const { setMe } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const grant = async () => {
    setBusy(true);
    try {
      setMe(await api<MeDto>("/consents", { method: "POST", body: { consents: [{ type: "body_photos", granted: true, version: BODY_PHOTOS_CONSENT_VERSION }] } }));
      onGranted();
    } catch {
      toast(t("common.error"), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("bodyPhoto.consentTitle")} testId="body-consent-sheet">
      <div className="flex gap-3 rounded-2xl bg-accent/10 p-4">
        <ShieldCheck className="size-5 shrink-0 text-accent" />
        <p className="text-[14px] leading-snug text-ink-2">{t("bodyPhoto.consentLead")}</p>
      </div>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[14px] text-ink-2">
        {t("bodyPhoto.consentItems")
          .split("|")
          .map((s) => (
            <li key={s}>{s}</li>
          ))}
      </ul>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button onClick={() => void grant()} loading={busy} data-testid="body-consent-agree">
          {t("ai.consentAgree")}
        </Button>
      </div>
    </Sheet>
  );
}

function ResultView({ a, onSave, saving, saved, onRetry }: { a: BodyAssessmentDto; onSave: () => void; saving: boolean; saved: boolean; onRetry: () => void }) {
  const { t } = useTranslation();
  if (!a.isBodyVisible || !a.bodyFatPct) {
    return (
      <div data-testid="body-result-invalid">
        <p className="text-[14px] text-ink-2">{a.note ?? t("bodyPhoto.notVisible")}</p>
        <Button block className="mt-4" onClick={onRetry}>
          {t("bodyPhoto.retry")}
        </Button>
      </div>
    );
  }
  const isDev = a.note?.startsWith("DEV") ?? false;
  return (
    <div data-testid="body-result">
      <div className="flex items-end justify-between">
        <div>
          <div className="text-[12px] text-ink-3">{t("bodyPhoto.fatLabel")}</div>
          <div className="num text-[40px] font-bold leading-none" data-testid="body-fat-mid">
            ≈{fmt(a.bodyFatPct.mid, 1)}
            <span className="text-[20px]">%</span>
          </div>
          <div className="num mt-1 text-[13px] text-ink-2" data-testid="body-fat-range">
            {t("bodyPhoto.range", { low: fmt(a.bodyFatPct.low, 1), high: fmt(a.bodyFatPct.high, 1) })}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          {a.category && <Badge tone="accent">{t(`bodyPhoto.categories.${a.category}`)}</Badge>}
          <span className="text-[11px] text-ink-3">{t("bodyPhoto.confidence", { v: Math.round(a.confidence * 100) })}</span>
          {isDev && <DevAiBadge />}
        </div>
      </div>

      {a.composition && (
        <p className="num mt-3 rounded-2xl bg-card-2 p-3 text-[13px] text-ink-2" data-testid="body-composition">
          {t("bodyPhoto.composition", { fat: fmt(a.composition.fatMassKg, 1), lean: fmt(a.composition.leanMassKg, 1), weight: fmt(a.composition.weightKg, 1) })}
        </p>
      )}

      {a.warnings.filter((w) => w !== "low_confidence").length > 0 && (
        <div className="mt-3 flex gap-3 rounded-2xl bg-warn/10 p-3" data-testid="body-warning">
          <AlertTriangle className="size-5 shrink-0 text-warn" />
          <p className="text-[13px] leading-snug text-ink-2">{t("bodyPhoto.warnLow")}</p>
        </div>
      )}
      {a.warnings.includes("low_confidence") && <p className="mt-2 text-[12px] text-ink-3">{t("bodyPhoto.warnConfidence")}</p>}

      {a.observations.length > 0 && (
        <>
          <div className="mt-4 text-[13px] font-semibold">{t("bodyPhoto.observations")}</div>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px] text-ink-2" data-testid="body-observations">
            {a.observations.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </>
      )}
      {a.focusAreas.length > 0 && (
        <>
          <div className="mt-4 text-[13px] font-semibold">{t("bodyPhoto.focus")}</div>
          <div className="mt-2 flex flex-wrap gap-2" data-testid="body-focus">
            {a.focusAreas.map((f) => (
              <Badge key={f}>{t(`workouts.groups.${f}`)}</Badge>
            ))}
          </div>
        </>
      )}

      <p className="mt-4 text-[11px] leading-snug text-ink-3">{t("bodyPhoto.disclaimer")}</p>
      <div className="mt-4 grid gap-2">
        <Button block onClick={onSave} loading={saving} disabled={saved} data-testid="body-save">
          {saved ? t("bodyPhoto.saved") : t("bodyPhoto.save", { v: fmt(a.bodyFatPct.mid, 1) })}
        </Button>
        <Button block variant="secondary" onClick={onRetry} data-testid="body-retry">
          {t("bodyPhoto.another")}
        </Button>
      </div>
    </div>
  );
}

/** Карточка «Оценка тела по фото» (раздел «Прогресс»). */
export function BodyPhotoCard({ today }: { today: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { me } = useSession();
  const gate = useAiGate();
  const input = useRef<HTMLInputElement>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [tipsOpen, setTipsOpen] = useState(false);
  const [view, setView] = useState<BodyView>("front");
  const [result, setResult] = useState<BodyAssessmentDto | null>(null);
  const [saved, setSaved] = useState(false);
  const addMeasurement = useAddMeasurement();
  const assess = useMutation({
    mutationFn: (v: { image: string; view: BodyView }) => api<{ assessment: BodyAssessmentDto }>("/body/assess", { method: "POST", body: v }),
  });

  const start = () =>
    gate.run(() => {
      if (!me?.consents.body_photos?.granted) setConsentOpen(true);
      else setTipsOpen(true);
    });

  const onFile = async (file: File | undefined) => {
    if (input.current) input.current.value = "";
    if (!file) return;
    setTipsOpen(false);
    try {
      const image = await compressImage(file).catch(() => {
        throw new Error("bad_image");
      });
      const r = await assess.mutateAsync({ image, view });
      setSaved(false);
      setResult(r.assessment);
    } catch (e) {
      if (e instanceof ApiError && e.code === "body_photos_consent_required") setConsentOpen(true);
      else toast(aiErrorText(t, e), "error");
    }
  };

  const save = async () => {
    if (!result?.bodyFatPct) return;
    try {
      await addMeasurement.mutateAsync({ date: today, bodyFatPct: result.bodyFatPct.mid, bodyFatSource: "ai_photo" });
      setSaved(true);
      toast(t("bodyPhoto.saved"));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };

  return (
    <Card testId="body-photo-card">
      <div className="flex items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/15">
          {assess.isPending ? <Spinner className="size-5" /> : <ScanLine className="size-5 text-accent" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">{t("bodyPhoto.title")}</div>
          <p className="mt-1 text-[13px] leading-snug text-ink-2">{assess.isPending ? t("bodyPhoto.analyzing") : t("bodyPhoto.lead")}</p>
        </div>
      </div>
      <Button block className="mt-3" onClick={start} loading={assess.isPending} data-testid="body-photo-start">
        {t("bodyPhoto.start")}
      </Button>
      {gate.status?.enabled === false && <p className="mt-2 text-[11px] text-ink-3">{t("ai.notConfigured")}</p>}
      <input ref={input} type="file" accept="image/*" className="hidden" data-testid="body-photo-input" onChange={(e) => void onFile(e.target.files?.[0])} />

      <BodyConsentSheet
        open={consentOpen}
        onClose={() => setConsentOpen(false)}
        onGranted={() => {
          setConsentOpen(false);
          setTipsOpen(true);
        }}
      />

      <Sheet open={tipsOpen} onClose={() => setTipsOpen(false)} title={t("bodyPhoto.tipsTitle")} testId="body-tips-sheet">
        <div className="flex flex-wrap gap-2">
          {BODY_VIEWS.map((v) => (
            <Chip key={v} active={view === v} onClick={() => setView(v)} testId={`body-view-${v}`}>
              {t(`bodyPhoto.views.${v}`)}
            </Chip>
          ))}
        </div>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[14px] text-ink-2">
          {t("bodyPhoto.tips")
            .split("|")
            .map((s) => (
              <li key={s}>{s}</li>
            ))}
        </ul>
        <p className="mt-3 text-[12px] text-ink-3">{t("bodyPhoto.notStored")}</p>
        <Button block className="mt-4" onClick={() => input.current?.click()} data-testid="body-pick-photo">
          {t("bodyPhoto.pick")}
        </Button>
      </Sheet>

      <Sheet open={result !== null} onClose={() => setResult(null)} title={t("bodyPhoto.resultTitle")} testId="body-result-sheet">
        {result && (
          <ResultView
            a={result}
            onSave={() => void save()}
            saving={addMeasurement.isPending}
            saved={saved}
            onRetry={() => {
              setResult(null);
              setTipsOpen(true);
            }}
          />
        )}
      </Sheet>
      {gate.sheet}
    </Card>
  );
}
