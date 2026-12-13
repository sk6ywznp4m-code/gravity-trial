import {
  EQUIPMENT,
  FITNESS_LEVELS,
  GOAL_TYPES,
  HEALTH_FLAGS,
  JOB_ACTIVITY,
  TRAINING_TIMES,
  WEEKDAYS,
  onboardingSchema,
  type MeDto,
  type NutritionTargetDto,
  type OnboardingInput,
  type ProfileDto,
} from "@form/shared";
import { AnimatePresence, motion } from "motion/react";
import { ChevronLeft, Target, TrendingDown, TrendingUp, Activity, Dumbbell, Scale, Heart } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Card, Chip, IconButton, Label, NumberInput, TextInput, cx, useToast } from "../../components/ui";
import { api, ApiError } from "../../lib/api";
import { fmt } from "../../lib/format";
import { useSession } from "../../lib/session";
import { haptic, systemTimeZone, bindBackButton } from "../../lib/telegram";
import { ConsentStep } from "./Consent";
import { CONSENT_VERSION } from "./Consent";

type Draft = Partial<OnboardingInput>;
const DRAFT_KEY = "form.onboarding.draft";

const GOAL_ICONS: Record<string, typeof Target> = {
  muscle_gain: TrendingUp,
  fat_loss: TrendingDown,
  recomposition: Scale,
  maintenance: Target,
  strength: Dumbbell,
  general_fitness: Activity,
};

const STEPS = ["name", "goal", "body", "target", "activity", "schedule", "food", "health"] as const;
type Step = (typeof STEPS)[number];

function requiredOk(step: Step, d: Draft): boolean {
  switch (step) {
    case "name":
      return Boolean(d.displayName?.trim());
    case "goal":
      return Boolean(d.goal);
    case "body":
      return Boolean(d.sex && d.ageYears && d.ageYears >= 18 && d.ageYears <= 100 && d.heightCm && d.weightKg);
    case "activity":
      return Boolean(d.fitnessLevel && d.jobActivity);
    case "schedule":
      return d.trainingDaysPerWeek != null;
    default:
      return true;
  }
}

function TagInput({ value, onChange, placeholder, label }: { value: string[]; onChange: (v: string[]) => void; placeholder: string; label: string }) {
  const [text, setText] = useState("");
  const add = () => {
    const v = text.trim();
    if (v && !value.includes(v) && value.length < 30) onChange([...value, v]);
    setText("");
  };
  return (
    <div>
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-2">
        {value.map((v) => (
          <button key={v} type="button" onClick={() => onChange(value.filter((x) => x !== v))} className="h-9 rounded-full bg-card-2 px-3 text-[14px] text-ink">
            {v} ×
          </button>
        ))}
      </div>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
        placeholder={placeholder}
        className="mt-2 h-12 w-full rounded-2xl border border-line bg-card px-4 text-[16px] text-ink outline-none placeholder:text-ink-3 focus:border-accent"
      />
    </div>
  );
}

function StepTitle({ children }: { children: ReactNode }) {
  return <h1 className="mb-6 text-[28px] font-bold leading-tight tracking-tight">{children}</h1>;
}

export function Onboarding({ mode, initial, onFinished }: { mode: "create" | "edit"; initial?: ProfileDto; onFinished: () => void }) {
  const { t } = useTranslation();
  const { me, setMe } = useSession();
  const toast = useToast();
  const qc = useQueryClient();

  const needConsent = mode === "create" && !(me?.consents.terms?.granted && me?.consents.privacy?.granted && me?.consents.age_confirmation?.granted);
  const [consentDone, setConsentDone] = useState(!needConsent);
  const [stepIdx, setStepIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<NutritionTargetDto | null>(null);
  // Обновлённый профиль применяется после экрана результата, иначе App сразу переключится на главную.
  const [pendingMe, setPendingMe] = useState<MeDto | null>(null);
  const healthAllowed = Boolean(me?.consents.health_data?.granted);

  const [d, setD] = useState<Draft>(() => {
    if (mode === "edit" && initial) {
      const { onboardingCompleted: _o, ...rest } = initial;
      return rest as Draft;
    }
    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) return JSON.parse(saved) as Draft;
    } catch {
      /* ignore */
    }
    return {
      displayName: me?.firstName ?? "",
      trainingDaysPerWeek: 3,
      sessionMinutes: 60,
      trainingTime: "flexible",
      preferredDays: [],
      equipment: [],
      allergies: [],
      intolerances: [],
      healthFlags: [],
      timeZone: systemTimeZone(),
    };
  });

  // Черновик анкеты переживает закрытие Mini App.
  useEffect(() => {
    if (mode === "create") localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  }, [d, mode]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }));
  const toggleIn = <T extends string>(arr: T[] | undefined, v: T) => (arr?.includes(v) ? arr.filter((x) => x !== v) : [...(arr ?? []), v]);

  const step = STEPS[stepIdx]!;
  const isLast = stepIdx === STEPS.length - 1;
  const back = useMemo(() => (stepIdx > 0 ? () => setStepIdx((i) => i - 1) : mode === "edit" ? onFinished : null), [stepIdx, mode, onFinished]);
  useEffect(() => (consentDone && !result ? bindBackButton(back) : undefined), [back, consentDone, result]);

  const submit = async () => {
    const payload = {
      ...d,
      healthFlags: healthAllowed ? (d.healthFlags ?? []) : [],
      injuriesNotes: healthAllowed ? d.injuriesNotes : undefined,
      discomfortExercises: healthAllowed ? d.discomfortExercises : undefined,
    };
    const parsed = onboardingSchema.safeParse(payload);
    if (!parsed.success) {
      toast(parsed.error.issues[0]?.message ?? t("common.error"), "error");
      return;
    }
    setBusy(true);
    try {
      if (mode === "create") {
        const res = await api<{ me: MeDto }>("/profile/onboarding", { method: "POST", body: parsed.data });
        localStorage.removeItem(DRAFT_KEY);
        const target = await api<{ target: NutritionTargetDto | null }>("/nutrition/targets");
        setPendingMe(res.me);
        setResult(target.target);
        haptic.success();
      } else {
        // В режиме редактирования отправляем только изменённые поля, без повторного создания замеров.
        const changed: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(parsed.data)) {
          if (JSON.stringify(v) !== JSON.stringify((initial as Record<string, unknown> | undefined)?.[k])) changed[k] = v;
        }
        if (Object.keys(changed).length > 0) await api("/profile", { method: "PATCH", body: changed });
        await qc.invalidateQueries();
        toast(t("nutrition.saved"));
        onFinished();
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    } finally {
      setBusy(false);
    }
  };

  const grantHealth = async () => {
    setMe(await api<MeDto>("/consents", { method: "POST", body: { consents: [{ type: "health_data", granted: true, version: CONSENT_VERSION }] } }));
  };

  if (!consentDone) {
    return (
      <div className="pt-safe pb-safe mx-auto min-h-full max-w-[560px] px-5">
        <ConsentStep onDone={() => setConsentDone(true)} />
      </div>
    );
  }

  if (result)
    return (
      <PlanResult
        target={result}
        onGo={() => {
          onFinished();
          if (pendingMe) setMe(pendingMe);
        }}
      />
    );

  return (
    <div className="pt-safe pb-safe mx-auto flex min-h-full max-w-[560px] flex-col px-5" data-testid="onboarding">
      <div className="mb-6 flex items-center gap-3">
        {back ? (
          <IconButton label={t("common.back")} onClick={back} className="size-9">
            <ChevronLeft className="size-5" />
          </IconButton>
        ) : (
          <div className="size-9" />
        )}
        <div className="flex flex-1 gap-1.5">
          {STEPS.map((s, i) => (
            <div key={s} className="h-1.5 flex-1 overflow-hidden rounded-full bg-card-2">
              <motion.div className="h-full bg-accent" initial={false} animate={{ width: i <= stepIdx ? "100%" : "0%" }} transition={{ duration: 0.3 }} />
            </div>
          ))}
        </div>
        <span className="num w-10 text-right text-[12px] text-ink-3">
          {stepIdx + 1}/{STEPS.length}
        </span>
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2 }} className="flex-1">
          {step === "name" && (
            <>
              <StepTitle>{t("onboarding.nameTitle")}</StepTitle>
              <TextInput data-testid="ob-name" autoFocus value={d.displayName ?? ""} maxLength={60} placeholder={t("onboarding.namePh")} onChange={(e) => set("displayName", e.target.value)} />
            </>
          )}

          {step === "goal" && (
            <>
              <StepTitle>{t("onboarding.goalTitle")}</StepTitle>
              <div className="space-y-2.5">
                {GOAL_TYPES.map((g) => {
                  const Icon = GOAL_ICONS[g] ?? Target;
                  const active = d.goal === g;
                  return (
                    <button
                      key={g}
                      data-testid={`goal-${g}`}
                      onClick={() => {
                        haptic.select();
                        set("goal", g);
                      }}
                      className={cx("flex w-full items-center gap-4 rounded-[20px] border-2 p-4 text-left transition", active ? "border-accent bg-accent/10" : "border-transparent bg-card")}
                    >
                      <span className={cx("grid size-11 shrink-0 place-items-center rounded-2xl", active ? "bg-accent text-accent-ink" : "bg-card-2 text-ink-2")}>
                        <Icon className="size-5" />
                      </span>
                      <span>
                        <span className="block text-[16px] font-semibold">{t(`goals.${g}`)}</span>
                        <span className="block text-[13px] text-ink-3">{t(`goalsHint.${g}`)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === "body" && (
            <>
              <StepTitle>{t("onboarding.bodyTitle")}</StepTitle>
              <Label>{t("onboarding.sex")}</Label>
              <div className="mb-5 flex gap-2">
                {(["male", "female"] as const).map((s) => (
                  <Chip key={s} testId={`sex-${s}`} active={d.sex === s} onClick={() => set("sex", s)}>
                    {t(`sex.${s}`)}
                  </Chip>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <NumberInput testId="ob-age" label={t("onboarding.age")} value={d.ageYears} onChange={(v) => set("ageYears", v ?? undefined)} min={18} max={100} />
                <NumberInput testId="ob-height" label={t("onboarding.height")} unit={t("common.cm")} value={d.heightCm} onChange={(v) => set("heightCm", v ?? undefined)} min={120} max={250} step={0.5} />
                <NumberInput testId="ob-weight" label={t("onboarding.weight")} unit={t("common.kg")} value={d.weightKg} onChange={(v) => set("weightKg", v ?? undefined)} min={30} max={350} step={0.1} />
                <NumberInput testId="ob-waist" label={t("onboarding.waist")} hint={t("common.optional")} unit={t("common.cm")} value={d.waistCm} onChange={(v) => set("waistCm", v)} min={40} max={250} step={0.5} />
              </div>
              <NumberInput
                className="mt-3"
                label={t("onboarding.bodyFat")}
                hint={t("onboarding.bodyFatHint")}
                unit="%"
                value={d.bodyFatPct}
                onChange={(v) => set("bodyFatPct", v)}
                min={3}
                max={60}
                step={0.1}
              />
              <details className="mt-4 rounded-2xl bg-card p-4">
                <summary className="cursor-pointer text-[14px] font-medium text-ink-2">{t("onboarding.moreMeasures")}</summary>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <NumberInput label={t("onboarding.chest")} value={d.chestCm} onChange={(v) => set("chestCm", v)} step={0.5} />
                  <NumberInput label={t("onboarding.arm")} value={d.armCm} onChange={(v) => set("armCm", v)} step={0.5} />
                  <NumberInput label={t("onboarding.hips")} value={d.hipsCm} onChange={(v) => set("hipsCm", v)} step={0.5} />
                </div>
              </details>
              {d.ageYears != null && d.ageYears < 18 && <p className="mt-3 text-[13px] text-danger">18+</p>}
            </>
          )}

          {step === "target" && (
            <>
              <StepTitle>{t("onboarding.targetTitle")}</StepTitle>
              <div className="grid grid-cols-2 gap-3">
                <NumberInput label={t("onboarding.targetWeight")} hint={t("common.optional")} unit={t("common.kg")} value={d.targetWeightKg} onChange={(v) => set("targetWeightKg", v)} min={30} max={350} step={0.1} />
                <NumberInput label={t("onboarding.targetFat")} hint={t("common.optional")} unit="%" value={d.targetBodyFatPct} onChange={(v) => set("targetBodyFatPct", v)} min={6} max={50} step={0.5} />
              </div>
            </>
          )}

          {step === "activity" && (
            <>
              <StepTitle>{t("onboarding.activityTitle")}</StepTitle>
              <Label>{t("onboarding.level")}</Label>
              <div className="mb-5 flex flex-wrap gap-2">
                {FITNESS_LEVELS.map((l) => (
                  <Chip key={l} testId={`level-${l}`} active={d.fitnessLevel === l} onClick={() => set("fitnessLevel", l)}>
                    {t(`levels.${l}`)}
                  </Chip>
                ))}
              </div>
              <Label>{t("onboarding.job")}</Label>
              <div className="mb-5 flex flex-wrap gap-2">
                {JOB_ACTIVITY.map((j) => (
                  <Chip key={j} testId={`job-${j}`} active={d.jobActivity === j} onClick={() => set("jobActivity", j)}>
                    {t(`job.${j}`)}
                  </Chip>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <NumberInput label={t("onboarding.steps")} hint={t("common.optional")} value={d.avgSteps} onChange={(v) => set("avgSteps", v == null ? null : Math.round(v))} max={60000} />
                <NumberInput label={t("onboarding.sleep")} hint={t("common.optional")} value={d.sleepHours} onChange={(v) => set("sleepHours", v)} min={3} max={14} step={0.5} />
              </div>
              <TextInput className="mt-3" label={t("onboarding.background")} placeholder={t("onboarding.backgroundPh")} value={d.sportsBackground ?? ""} maxLength={500} onChange={(e) => set("sportsBackground", e.target.value || null)} />
              <NumberInput className="mt-3" label={t("onboarding.experience")} hint={t("common.optional")} value={d.trainingExperienceMonths} onChange={(v) => set("trainingExperienceMonths", v == null ? null : Math.round(v))} />
            </>
          )}

          {step === "schedule" && (
            <>
              <StepTitle>{t("onboarding.scheduleTitle")}</StepTitle>
              <Label>{t("onboarding.perWeek")}</Label>
              <div className="mb-5 flex gap-2">
                {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                  <Chip key={n} testId={`perweek-${n}`} active={d.trainingDaysPerWeek === n} onClick={() => set("trainingDaysPerWeek", n)}>
                    {n}
                  </Chip>
                ))}
              </div>
              <Label>{t("onboarding.days")}</Label>
              <div className="mb-5 flex flex-wrap gap-2">
                {WEEKDAYS.map((w) => (
                  <Chip key={w} active={d.preferredDays?.includes(w)} onClick={() => set("preferredDays", toggleIn(d.preferredDays, w))}>
                    {t(`days.${w}`)}
                  </Chip>
                ))}
              </div>
              <Label>{t("onboarding.time")}</Label>
              <div className="mb-5 flex flex-wrap gap-2">
                {TRAINING_TIMES.map((x) => (
                  <Chip key={x} active={d.trainingTime === x} onClick={() => set("trainingTime", x)}>
                    {t(`trainingTime.${x}`)}
                  </Chip>
                ))}
              </div>
              <Label>{t("onboarding.duration")}</Label>
              <div className="mb-5 flex flex-wrap gap-2">
                {[30, 45, 60, 75, 90].map((m) => (
                  <Chip key={m} active={d.sessionMinutes === m} onClick={() => set("sessionMinutes", m)}>
                    {m} {t("common.min")}
                  </Chip>
                ))}
              </div>
              <Label>{t("onboarding.equipment")}</Label>
              <div className="flex flex-wrap gap-2">
                {EQUIPMENT.map((e) => (
                  <Chip key={e} active={d.equipment?.includes(e)} onClick={() => set("equipment", toggleIn(d.equipment, e))}>
                    {t(`equipment.${e}`)}
                  </Chip>
                ))}
              </div>
            </>
          )}

          {step === "food" && (
            <>
              <StepTitle>{t("onboarding.foodTitle")}</StepTitle>
              <TextInput label={t("onboarding.preferences")} placeholder={t("onboarding.preferencesPh")} value={d.foodPreferences ?? ""} maxLength={500} onChange={(e) => set("foodPreferences", e.target.value || null)} />
              <div className="mt-4 space-y-4">
                <TagInput label={t("onboarding.allergies")} placeholder={t("onboarding.tagsPh")} value={d.allergies ?? []} onChange={(v) => set("allergies", v)} />
                <TagInput label={t("onboarding.intolerances")} placeholder={t("onboarding.tagsPh")} value={d.intolerances ?? []} onChange={(v) => set("intolerances", v)} />
              </div>
            </>
          )}

          {step === "health" && (
            <>
              <StepTitle>
                <Heart className="mb-2 size-7 text-accent" />
                {t("onboarding.healthTitle")}
              </StepTitle>
              {!healthAllowed ? (
                <Card>
                  <p className="text-[14px] text-ink-2">{t("onboarding.healthNoConsent")}</p>
                  <Button variant="secondary" className="mt-3" onClick={grantHealth} data-testid="grant-health">
                    {t("onboarding.giveConsent")}
                  </Button>
                </Card>
              ) : (
                <>
                  <p className="mb-4 text-[14px] text-ink-2">{t("onboarding.healthLead")}</p>
                  <div className="mb-5 flex flex-wrap gap-2">
                    {HEALTH_FLAGS.map((h) => (
                      <Chip key={h} testId={`health-${h}`} active={d.healthFlags?.includes(h)} onClick={() => set("healthFlags", toggleIn(d.healthFlags, h))}>
                        {t(`health.${h}`)}
                      </Chip>
                    ))}
                  </div>
                  <TextInput label={t("onboarding.injuries")} value={d.injuriesNotes ?? ""} maxLength={500} onChange={(e) => set("injuriesNotes", e.target.value || null)} />
                  <TextInput className="mt-3" label={t("onboarding.discomfort")} value={d.discomfortExercises ?? ""} maxLength={500} onChange={(e) => set("discomfortExercises", e.target.value || null)} />
                </>
              )}
              <TextInput className="mt-5" label={t("onboarding.timezone")} value={d.timeZone ?? ""} onChange={(e) => set("timeZone", e.target.value)} />
            </>
          )}
        </motion.div>
      </AnimatePresence>

      <div className="sticky bottom-0 mt-6 flex gap-3 bg-bg pb-2 pt-3">
        {!requiredOk(step, d) ? null : !["name", "goal", "body", "activity"].includes(step) && !isLast ? (
          <Button variant="secondary" onClick={() => setStepIdx((i) => i + 1)} className="px-4">
            {t("common.skip")}
          </Button>
        ) : null}
        <Button
          block
          data-testid={isLast ? "ob-finish" : "ob-next"}
          disabled={!requiredOk(step, d)}
          loading={busy}
          onClick={() => (isLast ? void submit() : setStepIdx((i) => i + 1))}
        >
          {isLast ? (mode === "create" ? t("onboarding.finish") : t("common.save")) : t("common.next")}
        </Button>
      </div>
    </div>
  );
}

function PlanResult({ target, onGo }: { target: NutritionTargetDto | null; onGo: () => void }) {
  const { t } = useTranslation();
  if (!target) return null;
  const rows = [
    { k: "macros.protein", v: target.proteinG, c: "var(--c-protein)" },
    { k: "macros.fat", v: target.fatG, c: "var(--c-fat)" },
    { k: "macros.carbs", v: target.carbsG, c: "var(--c-carbs)" },
  ];
  return (
    <div className="pt-safe pb-safe mx-auto flex min-h-full max-w-[560px] flex-col px-5" data-testid="plan-result">
      <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="mt-8 flex flex-col items-center text-center">
        <div className="grid size-16 place-items-center rounded-3xl bg-accent text-accent-ink">
          <Target className="size-8" />
        </div>
        <h1 className="mt-5 text-[30px] font-bold tracking-tight">{t("onboarding.resultTitle")}</h1>
        <p className="mt-2 max-w-sm text-[14px] text-ink-2">{t("onboarding.resultLead")}</p>
        <div className="num mt-8 text-[64px] font-bold leading-none" data-testid="result-kcal">
          {fmt(target.kcal)}
        </div>
        <div className="text-[14px] text-ink-3">{t("common.kcal")} / день</div>
      </motion.div>
      <div className="mt-8 grid grid-cols-3 gap-3">
        {rows.map((r, i) => (
          <motion.div key={r.k} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.15 + i * 0.08 }} className="rounded-[20px] bg-card p-4 text-center">
            <div className="mx-auto mb-2 h-1.5 w-8 rounded-full" style={{ background: r.c }} />
            <div className="num text-[24px] font-bold">{r.v}</div>
            <div className="text-[12px] text-ink-3">
              {t(r.k)}, {t("common.g")}
            </div>
          </motion.div>
        ))}
      </div>
      {target.requiresMedicalReview && <p className="mt-4 rounded-2xl bg-warn/10 p-4 text-[13px] text-warn">{t("home.medicalReview")}</p>}
      <div className="mt-auto pt-8">
        <Button block onClick={onGo} data-testid="result-go">
          {t("onboarding.resultGo")}
        </Button>
      </div>
    </div>
  );
}
