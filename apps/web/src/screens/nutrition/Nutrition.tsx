import { MEAL_TYPES, addDays, type MealItemDto, type MealType, type RecognitionDto } from "@form/shared";
import { Camera, ChevronLeft, ChevronRight, Mic, Plus, Repeat, Type } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DevAiBadge, aiErrorText, useAiGate } from "../../components/ai";
import { MacroBar, MacroLine } from "../../components/nutrition-viz";
import { PageHeader, Screen } from "../../components/Shell";
import { WaterCard } from "../../components/WaterCard";
import { Badge, Card, CenterSpinner, ErrorState, IconButton, SectionTitle, Segmented, Spinner, cx, useToast } from "../../components/ui";
import { ApiError } from "../../lib/api";
import { fmt, formatDate } from "../../lib/format";
import { compressImage } from "../../lib/media";
import { useDiary, useRecognition, useRecognize, useRepeatMeal, useStats } from "../../lib/queries";
import { AddFoodSheet, EditItemSheet } from "./AddFood";
import { RecognitionSheet, TextRecognizeSheet, VoiceSheet } from "./Recognize";

/** Приём пищи по умолчанию — по текущему времени суток. */
function mealByTime(): MealType {
  const h = new Date().getHours();
  if (h < 11) return "breakfast";
  if (h < 16) return "lunch";
  if (h < 21) return "dinner";
  return "snack";
}

/** Черновик из бота: Mini App открывается со ссылкой ?recognition=<id>. Параметр читается один раз и убирается. */
function takeRecognitionParam(): string | null {
  const fromSearch = new URLSearchParams(window.location.search).get("recognition");
  const fromHash = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("recognition");
  const id = fromSearch ?? fromHash;
  if (id) {
    const url = new URL(window.location.href);
    url.searchParams.delete("recognition");
    url.hash = url.hash.split("?")[0] ?? "";
    window.history.replaceState(null, "", url.toString());
  }
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

function DateStrip({ date, today, onChange }: { date: string; today: string; onChange: (d: string) => void }) {
  const { t } = useTranslation();
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(date > addDays(today, -3) ? today : addDays(date, 3), i - 6)), [date, today]);
  return (
    <div className="mb-4 flex items-center gap-1">
      <IconButton label="prev" className="size-9 shrink-0" onClick={() => onChange(addDays(date, -1))}>
        <ChevronLeft className="size-4" />
      </IconButton>
      <div className="flex flex-1 justify-between gap-1">
        {days.map((d) => {
          const active = d === date;
          const wd = new Intl.DateTimeFormat(document.documentElement.lang === "en" ? "en-US" : "ru-RU", { weekday: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
          return (
            <button
              key={d}
              disabled={d > today}
              onClick={() => onChange(d)}
              data-testid={`day-${d}`}
              className={cx("flex h-14 flex-1 flex-col items-center justify-center rounded-2xl transition disabled:opacity-30", active ? "bg-accent text-accent-ink" : "bg-card text-ink-2")}
            >
              <span className="text-[10px] uppercase">{d === today ? t("common.today").slice(0, 3) : wd}</span>
              <span className="num text-[16px] font-bold">{Number(d.slice(8))}</span>
            </button>
          );
        })}
      </div>
      <IconButton label="next" className="size-9 shrink-0" disabled={date >= today} onClick={() => onChange(addDays(date, 1))}>
        <ChevronRight className="size-4" />
      </IconButton>
    </div>
  );
}

function Stats({ today }: { today: string }) {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<"week" | "month">("week");
  const from = addDays(today, period === "week" ? -6 : -29);
  const { data } = useStats(from, today);
  if (!data) return null;
  const chart = data.days.map((d) => ({ date: formatDate(d.date, { day: "numeric" }), kcal: d.totals.kcal }));
  const pct = data.target && data.average.kcal ? Math.round((data.average.kcal / data.target.kcal) * 100) : null;
  return (
    <Card testId="nutrition-stats">
      <Segmented
        value={period}
        onChange={setPeriod}
        options={[
          { value: "week", label: t("nutrition.week") },
          { value: "month", label: t("nutrition.month") },
        ]}
      />
      <div className="mt-4 h-36">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chart} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
            <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fill: "var(--c-ink-3)", fontSize: 10 }} interval={period === "week" ? 0 : 4} />
            <YAxis hide domain={[0, (max: number) => Math.max(max, data.target?.kcal ?? 0) * 1.1]} />
            <Tooltip
              cursor={{ fill: "var(--c-card-2)" }}
              contentStyle={{ background: "var(--c-card-2)", border: "none", borderRadius: 12, color: "var(--c-ink)" }}
              formatter={(v) => [`${fmt(Number(v))} ${t("common.kcal")}`, ""]}
            />
            {data.target && <ReferenceLine y={data.target.kcal} stroke="var(--c-ink-3)" strokeDasharray="4 4" />}
            <Bar dataKey="kcal" fill="var(--c-accent)" radius={[6, 6, 6, 6]} maxBarSize={22} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 flex items-end justify-between">
        <div>
          <div className="text-[12px] text-ink-3">{t("nutrition.avg")}</div>
          <div className="num text-[22px] font-bold">
            {fmt(data.average.kcal)} <span className="text-[13px] font-medium text-ink-3">{t("common.kcal")}</span>
          </div>
          <MacroLine p={data.average.proteinG} f={data.average.fatG} c={data.average.carbsG} />
        </div>
        <div className="text-right text-[12px] text-ink-3">
          {pct != null && (
            <div className="num text-[18px] font-bold text-ink">
              {pct}% <span className="text-[12px] font-normal text-ink-3">{t("nutrition.vsTarget")}</span>
            </div>
          )}
          {t("nutrition.loggedDays", { n: data.average.loggedDays })}
        </div>
      </div>
    </Card>
  );
}

export function NutritionScreen({ today }: { today: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [date, setDate] = useState(today);
  const { data, isLoading, error, refetch } = useDiary(date);
  const [addFor, setAddFor] = useState<MealType | null>(null);
  const [editing, setEditing] = useState<MealItemDto | null>(null);
  const repeat = useRepeatMeal();
  const gate = useAiGate();
  const recognize = useRecognize();
  const photoInput = useRef<HTMLInputElement>(null);
  const [textOpen, setTextOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [draft, setDraft] = useState<RecognitionDto | null>(null);
  const [linkedId] = useState(takeRecognitionParam);
  const linked = useRecognition(linkedId);
  const photoBusy = recognize.isPending && recognize.variables?.kind === "photo";

  useEffect(() => {
    if (linked.data) setDraft(linked.data.recognition);
    else if (linked.error) toast(aiErrorText(t, linked.error), "error");
  }, [linked.data, linked.error, t, toast]);

  const onPhoto = async (file: File | undefined) => {
    if (photoInput.current) photoInput.current.value = "";
    if (!file) return;
    try {
      const image = await compressImage(file).catch(() => {
        throw new Error("bad_image");
      });
      const { recognition } = await recognize.mutateAsync({ kind: "photo", image });
      setDraft(recognition);
    } catch (e) {
      toast(aiErrorText(t, e), "error");
    }
  };

  const repeatYesterday = async (meal: MealType) => {
    try {
      await repeat.mutateAsync({ fromDate: addDays(date, -1), fromMealType: meal, toDate: date });
      toast(t("nutrition.repeated"));
    } catch (e) {
      toast(e instanceof ApiError && e.code === "nothing_to_repeat" ? t("nutrition.nothingToRepeat") : t("common.error"), "error");
    }
  };

  return (
    <Screen testId="nutrition-screen">
      <PageHeader title={t("nutrition.title")} subtitle={date === today ? t("common.today") : formatDate(date, { weekday: "long", day: "numeric", month: "long" })} />
      <DateStrip date={date} today={today} onChange={setDate} />

      {/* Быстрое добавление: фото, голос и текст распознаёт ИИ, результат — черновик для проверки. */}
      <input ref={photoInput} type="file" accept="image/*" capture="environment" className="hidden" data-testid="photo-input" onChange={(e) => void onPhoto(e.target.files?.[0])} />
      <div className="mb-4 grid grid-cols-4 gap-2">
        {[
          { icon: Camera, label: t("nutrition.quickPhoto"), id: "photo", onClick: () => gate.run(() => photoInput.current?.click()) },
          {
            icon: Mic,
            label: t("nutrition.quickVoice"),
            id: "voice",
            onClick: () => (gate.status?.enabled && !gate.status.voiceEnabled ? toast(t("ai.errors.ai_voice_unavailable"), "error") : gate.run(() => setVoiceOpen(true))),
          },
          { icon: Type, label: t("nutrition.quickText"), id: "text", onClick: () => gate.run(() => setTextOpen(true)) },
        ].map(({ icon: Icon, label, id, onClick }) => (
          <button
            key={id}
            onClick={onClick}
            disabled={photoBusy}
            data-testid={`quick-${id}`}
            className={cx("flex h-[68px] flex-col items-center justify-center gap-1 rounded-2xl bg-card active:scale-95", gate.status?.enabled === false || (id === "voice" && gate.status?.voiceEnabled === false) ? "text-ink-3 opacity-60" : "text-ink")}
          >
            {id === "photo" && photoBusy ? <Spinner className="size-5" /> : <Icon className="size-5" />}
            <span className="text-[11px]">{label}</span>
          </button>
        ))}
        <button
          onClick={() => setAddFor(mealByTime())}
          data-testid="quick-add"
          className="flex h-[68px] flex-col items-center justify-center gap-1 rounded-2xl bg-accent text-accent-ink active:scale-95"
        >
          <Plus className="size-5" />
          <span className="text-[11px] font-semibold">{t("nutrition.add")}</span>
        </button>
      </div>
      {gate.status?.enabled === false && <p className="-mt-2 mb-4 px-1 text-[11px] text-ink-3">{t("ai.notConfigured")}</p>}
      {gate.status?.provider === "dev" && (
        <p className="-mt-2 mb-4 flex items-center gap-2 px-1 text-[11px] text-ink-3">
          <DevAiBadge /> {t("ai.devNote")}
        </p>
      )}

      {isLoading ? (
        <CenterSpinner />
      ) : error || !data ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <>
          <Card testId="diary-summary">
            <div className="flex items-end justify-between">
              <div>
                <div className="num text-[32px] font-bold leading-none" data-testid="diary-total-kcal">
                  {fmt(data.totals.kcal)}
                </div>
                <div className="mt-1 text-[13px] text-ink-3">
                  {data.target ? `/ ${fmt(data.target.kcal)} ${t("common.kcal")}` : t("common.kcal")}
                </div>
              </div>
              {data.remaining && (
                <div className="text-right text-[13px] font-medium text-ink-2">
                  {data.remaining.kcal >= 0 ? t("nutrition.remaining", { v: fmt(data.remaining.kcal) }) : t("nutrition.overBy", { v: fmt(-data.remaining.kcal) })}
                </div>
              )}
            </div>
            {data.target && (
              <div className="mt-4 flex gap-4">
                <MacroBar label={t("macros.protein")} eaten={data.totals.proteinG} target={data.target.proteinG} color="var(--c-protein)" />
                <MacroBar label={t("macros.fat")} eaten={data.totals.fatG} target={data.target.fatG} color="var(--c-fat)" />
                <MacroBar label={t("macros.carbs")} eaten={data.totals.carbsG} target={data.target.carbsG} color="var(--c-carbs)" />
              </div>
            )}
          </Card>

          <div className="mt-3">
            <WaterCard date={date} full />
          </div>

          {MEAL_TYPES.map((m) => {
            const items = data.items.filter((i) => i.mealType === m);
            const tot = data.totalsByMeal[m];
            return (
              <section key={m} className="mt-3" data-testid={`meal-${m}`}>
                <Card className="!p-0">
                  <div className="flex items-center justify-between px-4 pb-2 pt-4">
                    <div>
                      <h3 className="text-[16px] font-semibold">{t(`meals.${m}`)}</h3>
                      <span className="num text-[12px] text-ink-3">
                        {fmt(tot.kcal)} {t("common.kcal")}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      {items.length === 0 && date > addDays(today, -400) && (
                        <IconButton label={t("nutrition.repeatYesterday")} className="size-9 bg-card-2" onClick={() => void repeatYesterday(m)}>
                          <Repeat className="size-4" />
                        </IconButton>
                      )}
                      <IconButton label={t("nutrition.add")} className="size-9 bg-accent text-accent-ink" onClick={() => setAddFor(m)} data-testid={`add-${m}`}>
                        <Plus className="size-4" />
                      </IconButton>
                    </div>
                  </div>
                  {items.length === 0 ? (
                    <p className="px-4 pb-4 text-[13px] text-ink-3">{t("nutrition.empty")}</p>
                  ) : (
                    <ul className="px-4 pb-2">
                      {items.map((i) => (
                        <li key={i.id}>
                          <button onClick={() => setEditing(i)} className="flex w-full items-center gap-3 border-t border-line/60 py-3 text-left" data-testid="diary-item">
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[15px]">{i.name}</div>
                              <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-3">
                                <span className="num">
                                  {fmt(i.grams, 1)} {t("common.g")} · {i.localTime}
                                </span>
                                {i.isApproximate && <Badge tone="warn">≈</Badge>}
                              </div>
                            </div>
                            <div className="num text-right">
                              <div className="text-[15px] font-semibold">{fmt(i.kcal)}</div>
                              <MacroLine p={i.proteinG} f={i.fatG} c={i.carbsG} className="text-[10px]" />
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </section>
            );
          })}
        </>
      )}

      <SectionTitle>{t("nutrition.stats")}</SectionTitle>
      <Stats today={today} />

      <AddFoodSheet open={addFor !== null} onClose={() => setAddFor(null)} date={date} mealType={addFor ?? "snack"} />
      <EditItemSheet item={editing} onClose={() => setEditing(null)} />
      <TextRecognizeSheet
        open={textOpen}
        onClose={() => setTextOpen(false)}
        onResult={(r) => {
          setTextOpen(false);
          setDraft(r);
        }}
      />
      <VoiceSheet
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        onResult={(r) => {
          setVoiceOpen(false);
          setDraft(r);
        }}
      />
      <RecognitionSheet recognition={draft} date={date} defaultMeal={mealByTime()} onClose={() => setDraft(null)} />
      {gate.sheet}
    </Screen>
  );
}
