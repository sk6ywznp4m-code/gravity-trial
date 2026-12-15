import { MEASUREMENT_SOURCES, addDays, sevenDayAverage, type MeasurementDto, type MeasurementSource } from "@form/shared";
import { Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BodyPhotoCard } from "../components/BodyPhoto";
import { PageHeader, Screen } from "../components/Shell";
import { Button, Card, CenterSpinner, Chip, IconButton, Label, NumberInput, SectionTitle, Segmented, Sheet, TextInput, useToast } from "../components/ui";
import { ApiError } from "../lib/api";
import { fmt, formatDate, signed } from "../lib/format";
import { useAddMeasurement, useDeleteMeasurement, useMeasurements, useStats } from "../lib/queries";

type Period = "week" | "month" | "3m" | "6m" | "year" | "all";
const PERIOD_DAYS: Record<Period, number | null> = { week: 7, month: 30, "3m": 91, "6m": 182, year: 365, all: null };
type MetricKey = "weightKg" | "waistCm" | "bodyFatPct";

function MetricChart({ items, metric, unit, today }: { items: MeasurementDto[]; metric: MetricKey; unit: string; today: string }) {
  const { t } = useTranslation();
  const pts = items.filter((m) => m[metric] != null).map((m) => ({ date: m.date, value: m[metric] as number }));
  if (pts.length === 0) return <p className="py-8 text-center text-[14px] text-ink-3">{t("progress.notEnough")}</p>;
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  const avg = metric === "weightKg" ? sevenDayAverage(pts, today) : null;
  const values = pts.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max((max - min) * 0.2, 0.5);
  return (
    <>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div>
          <div className="text-[11px] text-ink-3">{t("progress.start")}</div>
          <div className="num text-[17px] font-bold">{fmt(first.value, 1)}</div>
        </div>
        <div>
          <div className="text-[11px] text-ink-3">{t("progress.current")}</div>
          <div className="num text-[17px] font-bold" data-testid="progress-current">
            {fmt(last.value, 1)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-ink-3">{t("progress.change")}</div>
          <div className="num text-[17px] font-bold">
            {signed(Math.round((last.value - first.value) * 10) / 10)} <span className="text-[11px] text-ink-3">{unit}</span>
          </div>
        </div>
      </div>
      <div className="mt-4 h-44">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={pts.map((p) => ({ ...p, label: formatDate(p.date) }))} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
            <defs>
              <linearGradient id={`g-${metric}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="var(--c-accent)" stopOpacity={0.35} />
                <stop offset="1" stopColor="var(--c-accent)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--c-ink-3)", fontSize: 10 }} minTickGap={24} />
            <YAxis hide domain={[min - pad, max + pad]} />
            <Tooltip
              contentStyle={{ background: "var(--c-card-2)", border: "none", borderRadius: 12, color: "var(--c-ink)" }}
              formatter={(v) => [`${fmt(Number(v), 1)} ${unit}`, ""]}
            />
            <Area type="monotone" dataKey="value" stroke="var(--c-accent)" strokeWidth={2.5} fill={`url(#g-${metric})`} dot={{ r: 2.5, fill: "var(--c-accent)" }} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {metric === "weightKg" && (
        <p className="mt-2 text-[12px] text-ink-3">
          {t("progress.avg7")}: {avg != null ? `${fmt(avg, 1)} ${unit}` : t("progress.notEnough")}
        </p>
      )}
    </>
  );
}

function AddMeasurementSheet({ open, onClose, today }: { open: boolean; onClose: () => void; today: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const add = useAddMeasurement();
  const [date, setDate] = useState(today);
  const [weight, setWeight] = useState<number | null>(null);
  const [waist, setWaist] = useState<number | null>(null);
  const [fat, setFat] = useState<number | null>(null);
  const [src, setSrc] = useState<Exclude<MeasurementSource, "calculated">>("self_reported");
  const [note, setNote] = useState("");
  const ok = weight != null || waist != null || fat != null;
  const submit = async () => {
    try {
      await add.mutateAsync({ date, weightKg: weight, waistCm: waist, bodyFatPct: fat, bodyFatSource: fat != null ? src : null, note: note || null });
      toast(t("nutrition.saved"));
      setWeight(null);
      setWaist(null);
      setFat(null);
      setNote("");
      onClose();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("progress.addMeasurement")} testId="measurement-sheet">
      <div className="space-y-3">
        <label className="block">
          <Label>{t("progress.dateLabel")}</Label>
          <input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} className="h-12 w-full rounded-2xl border border-line bg-card px-4 text-[16px] text-ink outline-none" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <NumberInput testId="m-weight" label={t("progress.weight")} unit={t("common.kg")} value={weight} onChange={setWeight} step={0.1} min={30} max={350} />
          <NumberInput testId="m-waist" label={t("progress.waist")} unit={t("common.cm")} value={waist} onChange={setWaist} step={0.5} min={40} max={250} />
        </div>
        <NumberInput label={t("progress.bodyFat")} unit="%" value={fat} onChange={setFat} step={0.1} min={3} max={60} />
        {fat != null && (
          <>
            <Label>{t("progress.bodyFatSource")}</Label>
            <div className="flex flex-wrap gap-2">
              {MEASUREMENT_SOURCES.filter((s) => s !== "calculated" && s !== "ai_photo").map((s) => (
                <Chip key={s} active={src === s} onClick={() => setSrc(s as Exclude<MeasurementSource, "calculated">)}>
                  {t(`sources.${s}`)}
                </Chip>
              ))}
            </div>
          </>
        )}
        <TextInput label={t("progress.note")} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        <Button block onClick={submit} disabled={!ok} loading={add.isPending} data-testid="m-save">
          {t("common.save")}
        </Button>
      </div>
    </Sheet>
  );
}

export function ProgressScreen({ today }: { today: string }) {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<Period>("month");
  const [metric, setMetric] = useState<MetricKey>("weightKg");
  const [adding, setAdding] = useState(false);
  const { data, isLoading } = useMeasurements();
  const del = useDeleteMeasurement();
  const days = PERIOD_DAYS[period];
  const from = days ? addDays(today, -(days - 1)) : (data?.items[0]?.date ?? addDays(today, -30));
  const stats = useStats(from < addDays(today, -399) ? addDays(today, -399) : from, today);
  const items = useMemo(() => (data?.items ?? []).filter((m) => !days || m.date >= from), [data, days, from]);
  const units: Record<MetricKey, string> = { weightKg: t("common.kg"), waistCm: t("common.cm"), bodyFatPct: "%" };

  return (
    <Screen testId="progress-screen">
      <PageHeader
        title={t("progress.title")}
        right={
          <IconButton label={t("progress.addMeasurement")} className="bg-accent text-accent-ink" onClick={() => setAdding(true)} data-testid="add-measurement">
            <Plus className="size-5" />
          </IconButton>
        }
      />
      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4">
        {(Object.keys(PERIOD_DAYS) as Period[]).map((p) => (
          <Chip key={p} active={period === p} onClick={() => setPeriod(p)}>
            {t(`progress.periods.${p}`)}
          </Chip>
        ))}
      </div>
      {isLoading ? (
        <CenterSpinner />
      ) : (
        <Card>
          <Segmented
            value={metric}
            onChange={setMetric}
            options={[
              { value: "weightKg", label: t("progress.weight") },
              { value: "waistCm", label: t("progress.waist") },
              { value: "bodyFatPct", label: t("progress.bodyFat") },
            ]}
          />
          <div className="mt-4">
            <MetricChart items={items} metric={metric} unit={units[metric]} today={today} />
          </div>
          {metric === "bodyFatPct" && <p className="mt-2 text-[11px] text-ink-3">{t("progress.estimateNote")}</p>}
        </Card>
      )}

      <div className="mt-3">
        <BodyPhotoCard today={today} />
      </div>

      <SectionTitle>{t("progress.calories")}</SectionTitle>
      <Card>
        {stats.data && (
          <div className="h-36">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.data.days.map((d) => ({ label: formatDate(d.date), kcal: d.totals.kcal || null }))}>
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--c-ink-3)", fontSize: 10 }} minTickGap={24} />
                <Tooltip contentStyle={{ background: "var(--c-card-2)", border: "none", borderRadius: 12 }} formatter={(v) => [`${fmt(Number(v))} ${t("common.kcal")}`, ""]} />
                <Area type="monotone" dataKey="kcal" connectNulls stroke="var(--c-protein)" fill="var(--c-protein)" fillOpacity={0.12} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
        {stats.data && (
          <p className="mt-2 text-[12px] text-ink-3">
            {t("nutrition.avg")}: <span className="num font-semibold text-ink">{fmt(stats.data.average.kcal)}</span> {t("common.kcal")} · {t("nutrition.loggedDays", { n: stats.data.average.loggedDays })}
          </p>
        )}
      </Card>

      <SectionTitle>{t("progress.history")}</SectionTitle>
      <Card className="!p-0">
        <ul>
          {[...(data?.items ?? [])].reverse().slice(0, 50).map((m) => (
            <li key={m.id} className="flex items-center gap-3 border-b border-line/60 px-4 py-3 last:border-0" data-testid="measurement-row">
              <div className="w-16 text-[13px] text-ink-3">{formatDate(m.date)}</div>
              <div className="num flex-1 text-[14px]">
                {[m.weightKg != null && `${fmt(m.weightKg, 1)} ${t("common.kg")}`, m.waistCm != null && `${fmt(m.waistCm, 1)} ${t("common.cm")}`, m.bodyFatPct != null && `${fmt(m.bodyFatPct, 1)}%`]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              <IconButton label={t("common.delete")} className="size-8 bg-transparent text-ink-3" onClick={() => del.mutate(m.id)}>
                <Trash2 className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      </Card>
      <AddMeasurementSheet open={adding} onClose={() => setAdding(false)} today={today} />
    </Screen>
  );
}
