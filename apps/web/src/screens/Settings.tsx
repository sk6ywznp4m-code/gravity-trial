import { EXERCISE_FIGURES, RELEASES, THEMES, type MeDto, type PreferencesInput } from "@form/shared";
import { ChevronLeft, ChevronRight, Download, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PageHeader, Screen } from "../components/Shell";
import { Badge, Button, Card, CenterSpinner, IconButton, NumberInput, SectionTitle, Segmented, Sheet, TextInput, Toggle, useToast } from "../components/ui";
import { api, ApiError, setToken } from "../lib/api";
import { fmt } from "../lib/format";
import { AiConsentSheet } from "../components/ai";
import { BODY_PHOTOS_CONSENT_VERSION } from "../components/BodyPhoto";
import { useSaveIntro, WhatsNewSheet } from "../components/Intro";
import { keys, useAiStatus, usePlanPreview, useProfile, useRecalculateTargets, useSetManualTargets, useTarget } from "../lib/queries";
import type { Route } from "../lib/router";
import { useMe, useSession } from "../lib/session";
import { bindBackButton } from "../lib/telegram";
import { Onboarding } from "./onboarding/Onboarding";
import { CONSENT_VERSION } from "./onboarding/Consent";

function Row({ label, value, onClick, testId }: { label: ReactNode; value?: ReactNode; onClick?: () => void; testId?: string }) {
  return (
    <button onClick={onClick} data-testid={testId} className="flex w-full items-center justify-between gap-3 border-b border-line/60 py-3.5 text-left last:border-0">
      <span className="text-[15px]">{label}</span>
      <span className="flex items-center gap-1 text-[14px] text-ink-3">
        {value}
        {onClick && <ChevronRight className="size-4" />}
      </span>
    </button>
  );
}

function useBack(onBack: () => void) {
  useEffect(() => bindBackButton(onBack), [onBack]);
}

export function SettingsScreen({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useTranslation();
  const me = useMe();
  const { setMe, logout } = useSession();
  const toast = useToast();
  const target = useTarget();
  const [deleting, setDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const saveIntro = useSaveIntro();
  useBack(() => navigate("home"));

  const savePrefs = async (p: PreferencesInput) => {
    setMe({ ...me, preferences: { ...me.preferences, ...p } }); // оптимистично
    try {
      setMe(await api<MeDto>("/me/preferences", { method: "PATCH", body: p }));
    } catch {
      toast(t("common.error"), "error");
    }
  };

  const qc = useQueryClient();
  const aiStatus = useAiStatus().data;
  const [aiConsentOpen, setAiConsentOpen] = useState(false);
  /** Включение — через шторку с текстом согласия (там назван поставщик ИИ); отключение — сразу. */
  const setAiConsent = async (granted: boolean) => {
    if (granted) {
      if (aiStatus?.enabled) setAiConsentOpen(true);
      else toast(t("ai.notConfigured"), "error");
      return;
    }
    const version = aiStatus?.consentVersion ?? me.consents.ai_processing?.version ?? CONSENT_VERSION;
    setMe(await api<MeDto>("/consents", { method: "POST", body: { consents: [{ type: "ai_processing", granted: false, version }] } }));
    void qc.invalidateQueries({ queryKey: keys.aiStatus });
  };

  const setHealthConsent = async (granted: boolean) => {
    setMe(await api<MeDto>("/consents", { method: "POST", body: { consents: [{ type: "health_data", granted, version: CONSENT_VERSION }] } }));
  };

  const exportData = async () => {
    const data = await api<unknown>("/account/export");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "form-ai-export.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const deleteAccount = async () => {
    setBusy(true);
    try {
      await api("/account", { method: "DELETE", body: { confirm: "DELETE" } });
      localStorage.clear();
      setToken(null);
      toast(t("settings.deleted"));
      logout();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    } finally {
      setBusy(false);
    }
  };

  const tg = target.data?.target;
  return (
    <Screen testId="settings-screen" className="!pb-12">
      <div className="mb-2">
        <IconButton label={t("common.back")} onClick={() => navigate("home")} className="size-9">
          <ChevronLeft className="size-5" />
        </IconButton>
      </div>
      <PageHeader title={t("settings.title")} subtitle={me.isDemo ? t("settings.demo") : me.telegramUsername ? `@${me.telegramUsername}` : undefined} />

      <SectionTitle>{t("settings.profile")}</SectionTitle>
      <Card className="!py-1">
        <Row testId="edit-profile" label={t("settings.editProfile")} value={me.displayName} onClick={() => navigate("settings/profile")} />
        <Row
          testId="edit-targets"
          label={t("settings.targets")}
          value={
            tg ? (
              <span className="num">
                {fmt(tg.kcal)} {t("common.kcal")} · {tg.isManual ? t("settings.targetsManual") : t("settings.targetsAuto")}
              </span>
            ) : undefined
          }
          onClick={() => navigate("settings/targets")}
        />
        <Row
          testId="open-reminders"
          label={t("reminders.row")}
          onClick={() => navigate("settings/reminders")}
        />
        <Row label={t("settings.plan")} value={<Badge>{me.plan === "pro" ? "PRO" : t("settings.free")}</Badge>} />
      </Card>

      <SectionTitle>{t("settings.appearance")}</SectionTitle>
      <Card>
        <div className="mb-2 text-[13px] text-ink-3">{t("settings.theme")}</div>
        <Segmented value={me.preferences.theme} onChange={(v) => void savePrefs({ theme: v })} options={THEMES.map((x) => ({ value: x, label: t(`settings.themes.${x}`) }))} />
        <div className="mb-2 mt-4 text-[13px] text-ink-3">{t("settings.language")}</div>
        <Segmented
          value={me.preferences.locale}
          onChange={(v) => void savePrefs({ locale: v })}
          options={[
            { value: "ru", label: "Русский" },
            { value: "en", label: "English" },
          ]}
        />
        <div className="mb-2 mt-4 text-[13px] text-ink-3">{t("technique.figure")}</div>
        <Segmented
          value={me.preferences.exerciseFigure}
          onChange={(v) => void savePrefs({ exerciseFigure: v })}
          options={EXERCISE_FIGURES.map((x) => ({ value: x, label: t(`technique.figures.${x}`) }))}
        />
        <div className="mt-2">
          <Toggle testId="toggle-animations" label={t("settings.animations")} checked={me.preferences.animationsEnabled} onChange={(v) => void savePrefs({ animationsEnabled: v })} />
          <Toggle label={t("settings.haptics")} checked={me.preferences.hapticsEnabled} onChange={(v) => void savePrefs({ hapticsEnabled: v })} />
          <Toggle testId="toggle-water" label={t("settings.waterOnHome")} checked={me.preferences.waterTrackingEnabled} onChange={(v) => void savePrefs({ waterTrackingEnabled: v })} />
        </div>
      </Card>

      <SectionTitle>{t("settings.privacy")}</SectionTitle>
      <Card className="!py-1">
        <Toggle testId="toggle-ai-consent" label={t("settings.aiConsent")} checked={aiStatus ? aiStatus.consentGiven : Boolean(me.consents.ai_processing?.granted)} onChange={(v) => void setAiConsent(v)} />
        <Toggle label={t("settings.healthConsent")} checked={Boolean(me.consents.health_data?.granted)} onChange={(v) => void setHealthConsent(v)} />
        <Toggle
          testId="toggle-body-photos"
          label={t("settings.bodyPhotosConsent")}
          checked={Boolean(me.consents.body_photos?.granted)}
          onChange={(v) => void api<MeDto>("/consents", { method: "POST", body: { consents: [{ type: "body_photos", granted: v, version: BODY_PHOTOS_CONSENT_VERSION }] } }).then(setMe)}
        />
        {me.consents.health_data?.granted && <p className="-mt-1 pb-2 text-[12px] text-ink-3">{t("settings.revokeHealth")}</p>}
        <Toggle testId="toggle-analytics" label={t("settings.analytics")} checked={me.preferences.analyticsEnabled} onChange={(v) => void savePrefs({ analyticsEnabled: v })} />
        <p className="-mt-1 pb-2 text-[12px] text-ink-3">{t("settings.analyticsHint")}</p>
        <Row label={<span className="flex items-center gap-2"><Download className="size-4" /> {t("settings.export")}</span>} onClick={() => void exportData()} testId="export-data" />
        <Row label={<span className="flex items-center gap-2 text-danger"><Trash2 className="size-4" /> {t("settings.deleteAccount")}</span>} onClick={() => setDeleting(true)} testId="delete-account" />
      </Card>
      <AiConsentSheet open={aiConsentOpen} onClose={() => setAiConsentOpen(false)} onGranted={() => setAiConsentOpen(false)} />

      <SectionTitle>{t("intro.settingsTitle")}</SectionTitle>
      <Card className="!py-1">
        <Row
          label={t("intro.replayTour")}
          onClick={() => {
            void saveIntro({ tourDone: false });
            navigate("home");
          }}
          testId="replay-tour"
        />
        <Row label={t("intro.whatsNew.title")} onClick={() => setWhatsNewOpen(true)} testId="open-whats-new" />
      </Card>
      <WhatsNewSheet open={whatsNewOpen} ids={RELEASES.map((r) => r.id)} onClose={() => setWhatsNewOpen(false)} />

      {me.isAdmin && (
        <>
          <SectionTitle>{t("admin.title")}</SectionTitle>
          <Card className="!py-1">
            <Row label={t("admin.open")} onClick={() => navigate("admin")} testId="open-admin" />
          </Card>
        </>
      )}

      <SectionTitle>{t("settings.about")}</SectionTitle>
      <p className="px-1 text-[13px] text-ink-3">{t("settings.disclaimer")}</p>
      <p className="mt-1 px-1 text-[12px] text-ink-3">Fit AI · v0.1.0</p>

      <Sheet open={deleting} onClose={() => setDeleting(false)} title={t("settings.deleteAccount")}>
        <p className="text-[14px] text-ink-2">{t("settings.deleteConfirm")}</p>
        <TextInput className="mt-3" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="DELETE" data-testid="delete-confirm-input" />
        <Button variant="danger" block className="mt-4" disabled={confirmText !== "DELETE"} loading={busy} onClick={() => void deleteAccount()} data-testid="delete-confirm">
          {t("settings.deleteAccount")}
        </Button>
      </Sheet>
    </Screen>
  );
}

export function ProfileEditScreen({ navigate }: { navigate: (r: Route) => void }) {
  const { data, isLoading } = useProfile();
  if (isLoading || !data) return <CenterSpinner />;
  return <Onboarding mode="edit" initial={data} onFinished={() => navigate("settings")} />;
}

export function TargetsScreen({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { data } = useTarget();
  const preview = usePlanPreview();
  const setManual = useSetManualTargets();
  const recalc = useRecalculateTargets();
  const current = data?.target;
  const [kcal, setKcal] = useState<number | null>(null);
  const [p, setP] = useState<number | null>(null);
  const [f, setF] = useState<number | null>(null);
  const [c, setC] = useState<number | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  useBack(() => navigate("settings"));

  // Поля заполняются из сохранённой нормы один раз — повторная загрузка не затирает ввод пользователя.
  const [initialized, setInitialized] = useState(false);
  useEffect(() => {
    if (current && !initialized) {
      setInitialized(true);
      setKcal((v) => v ?? current.kcal);
      setP((v) => v ?? current.proteinG);
      setF((v) => v ?? current.fatG);
      setC((v) => v ?? current.carbsG);
    }
  }, [current, initialized]);

  const fromMacros = Math.round((p ?? 0) * 4 + (f ?? 0) * 9 + (c ?? 0) * 4);
  const ok = kcal != null && p != null && f != null && c != null && kcal >= 800;

  const save = async () => {
    if (!ok) return;
    try {
      const res = await setManual.mutateAsync({ kcal: Math.round(kcal), proteinG: Math.round(p), fatG: Math.round(f), carbsG: Math.round(c) });
      const w: string[] = [];
      if (res.check.issues.includes("below_floor")) w.push(t("settings.checkBelowFloor"));
      if (res.check.issues.includes("macro_mismatch")) w.push(t("settings.checkMismatch", { v: res.check.macroKcalDiff }));
      if (res.check.issues.includes("protein_too_low")) w.push(t("settings.checkProtein"));
      setWarnings(w);
      toast(t("nutrition.saved"));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };

  const plan = preview.data?.plan;
  return (
    <Screen testId="targets-screen" className="!pb-12">
      <div className="mb-2">
        <IconButton label={t("common.back")} onClick={() => navigate("settings")} className="size-9">
          <ChevronLeft className="size-5" />
        </IconButton>
      </div>
      <PageHeader title={t("settings.targets")} subtitle={current ? (current.isManual ? t("settings.targetsManual") : t("settings.targetsAuto")) : undefined} />
      <Card>
        <NumberInput testId="t-kcal" label={t("common.kcal")} value={kcal} onChange={setKcal} min={800} max={7000} />
        <div className="mt-3 grid grid-cols-3 gap-2">
          <NumberInput testId="t-p" label={t("macros.protein")} unit={t("common.g")} value={p} onChange={setP} />
          <NumberInput label={t("macros.fat")} unit={t("common.g")} value={f} onChange={setF} />
          <NumberInput label={t("macros.carbs")} unit={t("common.g")} value={c} onChange={setC} />
        </div>
        <p className="num mt-2 text-[12px] text-ink-3">{t("settings.fromMacros", { v: fromMacros })}</p>
        {warnings.map((w) => (
          <p key={w} className="mt-2 rounded-xl bg-warn/10 p-2.5 text-[12px] text-warn" data-testid="target-warning">
            {w}
          </p>
        ))}
        <Button block className="mt-4" onClick={() => void save()} disabled={!ok} loading={setManual.isPending} data-testid="t-save">
          {t("common.save")}
        </Button>
        <Button
          variant="secondary"
          block
          className="mt-2"
          loading={recalc.isPending}
          data-testid="t-recalc"
          onClick={() => {
            if (window.confirm(t("settings.recalcConfirm"))) recalc.mutate(undefined, { onSuccess: () => toast(t("nutrition.saved")) });
          }}
        >
          {t("settings.recalc")}
        </Button>
      </Card>

      {plan && (
        <>
          <SectionTitle>{t("settings.howCalculated")}</SectionTitle>
          <Card className="!py-1">
            <Row label={t("settings.bmr")} value={<span className="num">{fmt(plan.breakdown.bmr)} {t("common.kcal")}</span>} />
            <Row label={t("settings.activity")} value={<span className="num">× {plan.breakdown.activityFactor}</span>} />
            <Row label={t("settings.training")} value={<span className="num">+{fmt(plan.breakdown.trainingKcal)} {t("common.kcal")}</span>} />
            <Row label={t("settings.tdee")} value={<span className="num">{fmt(plan.breakdown.tdee)} {t("common.kcal")}</span>} />
            <Row label={t("settings.adjustment")} value={<span className="num">{plan.goalAdjustmentKcal > 0 ? "+" : ""}{fmt(plan.goalAdjustmentKcal)} {t("common.kcal")}</span>} />
          </Card>
          <p className="mt-2 px-1 text-[12px] text-ink-3">{t("settings.formula")}</p>
        </>
      )}
    </Screen>
  );
}
