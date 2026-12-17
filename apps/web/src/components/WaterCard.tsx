import { WATER_ENTRY_MAX_ML, WATER_ENTRY_MIN_ML, WATER_PORTIONS_ML, type WaterDayDto } from "@form/shared";
import { motion } from "motion/react";
import { ChevronDown, Droplet, Plus, Undo2, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../lib/api";
import { fmt } from "../lib/format";
import { useAddWater, useDeleteWater, useWater } from "../lib/queries";
import { haptic } from "../lib/telegram";
import { Button, Card, IconButton, NumberInput, Sheet, cx, useToast } from "./ui";

const liters = (ml: number) => fmt(ml / 1000, 2);

/** Стаканы-индикатор: 8 делений, заполняются по доле нормы. */
function Glasses({ day }: { day: WaterDayDto }) {
  const pct = day.progress ? Math.min(100, day.progress.pct) : 0;
  return (
    <div className="mt-3 flex gap-1.5" aria-hidden>
      {Array.from({ length: 8 }, (_, i) => {
        const fill = Math.max(0, Math.min(1, pct / 12.5 - i));
        return (
          <div key={i} className="relative h-7 flex-1 overflow-hidden rounded-b-lg rounded-t-sm border border-accent/40 bg-card-2">
            <motion.div
              className="absolute inset-x-0 bottom-0 bg-accent/80"
              initial={false}
              animate={{ height: `${fill * 100}%` }}
              transition={{ type: "spring", stiffness: 160, damping: 22 }}
            />
          </div>
        );
      })}
    </div>
  );
}

export function WaterCard({ date, full = false }: { date: string; full?: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { data } = useWater(date);
  const add = useAddWater();
  const del = useDeleteWater();
  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState<number | null>(300);
  const [howOpen, setHowOpen] = useState(false);

  const onAdd = async (amountMl: number) => {
    try {
      const d = await add.mutateAsync({ date, amountMl });
      if (d.progress?.done && !(data?.progress?.done ?? false)) haptic.success();
      else haptic.tap();
      return true;
    } catch (e) {
      toast(e instanceof ApiError && e.code === "water_day_limit" ? t("water.dayLimit") : t("common.error"), "error");
      return false;
    }
  };
  const last = data?.entries.at(-1);
  const busy = add.isPending || del.isPending;

  return (
    <Card testId={full ? "water-card-full" : "water-card"}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/15">
            <Droplet className="size-5 text-accent" />
          </div>
          <div>
            <div className="text-[15px] font-semibold">{t("water.title")}</div>
            <div className="num text-[13px] text-ink-2" data-testid="water-total">
              {data?.targetMl ? t("water.of", { done: liters(data.totalMl), target: liters(data.targetMl) }) : `${liters(data?.totalMl ?? 0)} ${t("water.l")}`}
            </div>
          </div>
        </div>
        <div className="text-right text-[12px]">
          {data?.progress ? (
            data.progress.done ? (
              <span className="font-semibold text-accent" data-testid="water-done">
                {t("water.done")}
              </span>
            ) : (
              <span className="text-ink-3" data-testid="water-left">
                {t("water.left", { v: liters(data.progress.leftMl) })}
              </span>
            )
          ) : data && !data.targetMl ? (
            <span className="text-ink-3">{t("water.noTarget")}</span>
          ) : null}
        </div>
      </div>

      {data && <Glasses day={data} />}

      <div className="mt-3 flex gap-2">
        {WATER_PORTIONS_ML.map((ml) => (
          <button
            key={ml}
            disabled={busy}
            onClick={() => void onAdd(ml)}
            data-testid={`water-add-${ml}`}
            className="num flex h-10 flex-1 items-center justify-center gap-0.5 rounded-xl bg-card-2 text-[13px] font-semibold text-ink active:scale-95 disabled:opacity-50"
          >
            <Plus className="size-3 text-accent" />
            {ml}
          </button>
        ))}
        <IconButton label={t("water.custom")} className="size-10 shrink-0 rounded-xl bg-card-2" onClick={() => setCustomOpen(true)} data-testid="water-custom">
          <span className="text-[11px] font-semibold">{t("water.other")}</span>
        </IconButton>
      </div>
      {last && (
        <button
          disabled={busy}
          onClick={() => void del.mutateAsync(last.id).catch(() => toast(t("common.error"), "error"))}
          className="mt-2 flex items-center gap-1 text-[12px] text-ink-3 disabled:opacity-50"
          data-testid="water-undo"
        >
          <Undo2 className="size-3.5" />
          {t("water.undo", { v: last.amountMl })}
        </button>
      )}

      {full && data && (
        <>
          {data.entries.length > 0 && (
            <ul className="mt-3 border-t border-line/60 pt-2" data-testid="water-entries">
              {[...data.entries].reverse().map((e) => (
                <li key={e.id} className="flex items-center justify-between py-1.5 text-[13px]">
                  <span className="num text-ink-2">
                    {e.localTime} · <span className="font-semibold text-ink">{e.amountMl}</span> {t("water.ml")}
                  </span>
                  <button
                    aria-label={t("common.delete")}
                    onClick={() => void del.mutateAsync(e.id).catch(() => toast(t("common.error"), "error"))}
                    className="grid size-7 place-items-center rounded-full text-ink-3 active:bg-card-2"
                    data-testid="water-entry-delete"
                  >
                    <X className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button onClick={() => setHowOpen((v) => !v)} className="mt-2 flex items-center gap-1 text-[12px] font-medium text-accent" data-testid="water-how">
            {t("water.how")}
            <ChevronDown className={cx("size-3.5 transition", howOpen && "rotate-180")} />
          </button>
          {howOpen && (
            <p className="mt-2 text-[12px] leading-relaxed text-ink-3" data-testid="water-how-text">
              {data.baseMl
                ? t("water.howText", {
                    base: liters(data.baseMl),
                    bonus: data.workoutBonusMl > 0 ? t("water.bonus", { v: liters(data.workoutBonusMl) }) : "",
                  })
                : t("water.noTarget")}{" "}
              {t("water.disclaimer")}
            </p>
          )}
        </>
      )}

      <Sheet open={customOpen} onClose={() => setCustomOpen(false)} title={t("water.customTitle")} testId="water-custom-sheet">
        <NumberInput value={custom} onChange={setCustom} unit={t("water.ml")} min={WATER_ENTRY_MIN_ML} max={WATER_ENTRY_MAX_ML} testId="water-custom-input" />
        <p className="mt-2 text-[12px] text-ink-3">{t("water.customHint", { min: WATER_ENTRY_MIN_ML, max: WATER_ENTRY_MAX_ML })}</p>
        <Button
          block
          className="mt-4"
          loading={add.isPending}
          disabled={custom == null || !Number.isInteger(custom) || custom < WATER_ENTRY_MIN_ML || custom > WATER_ENTRY_MAX_ML}
          onClick={async () => {
            if (custom != null && (await onAdd(custom))) setCustomOpen(false);
          }}
          data-testid="water-custom-save"
        >
          {t("water.add")}
        </Button>
      </Sheet>
    </Card>
  );
}
