import { MEAL_TYPES, type MealType, type Nutrients, type RecognitionDto, type RecognitionItemDto } from "@form/shared";
import { Mic, Square } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { DevAiBadge, aiErrorText } from "../../components/ai";
import { MacroLine } from "../../components/nutrition-viz";
import { Badge, Button, Chip, Label, NumberInput, Sheet, Spinner, cx, useToast } from "../../components/ui";
import { fmt } from "../../lib/format";
import { blobToBase64, useVoiceRecorder } from "../../lib/media";
import { useConfirmRecognition, useDiscardRecognition, useRecognize } from "../../lib/queries";

/** Предпросмотр для изменённых граммов: пропорционально расчёту сервера. Итог при сохранении считает сервер. */
function scale(n: Nutrients | null, from: number, to: number): Nutrients | null {
  if (!n || from <= 0) return null;
  const k = to / from;
  return { kcal: n.kcal * k, proteinG: n.proteinG * k, fatG: n.fatG * k, carbsG: n.carbsG * k };
}

export function TextRecognizeSheet({ open, onClose, onResult }: { open: boolean; onClose: () => void; onResult: (r: RecognitionDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [text, setText] = useState("");
  const recognize = useRecognize();
  const submit = async () => {
    try {
      const { recognition } = await recognize.mutateAsync({ kind: "text", text: text.trim() });
      setText("");
      onResult(recognition);
    } catch (e) {
      toast(aiErrorText(t, e), "error");
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("recognize.textTitle")} testId="recognize-text-sheet">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, 600))}
        placeholder={t("recognize.textPlaceholder")}
        rows={4}
        data-testid="recognize-text-input"
        className="w-full resize-none rounded-2xl border border-line bg-card p-4 text-[16px] text-ink outline-none placeholder:text-ink-3 focus:border-accent"
      />
      <p className="mt-2 text-[12px] text-ink-3">{t("recognize.textHint")}</p>
      <Button block className="mt-4" disabled={text.trim().length < 2} loading={recognize.isPending} onClick={() => void submit()} data-testid="recognize-text-submit">
        {recognize.isPending ? t("recognize.working") : t("recognize.recognize")}
      </Button>
    </Sheet>
  );
}

export function VoiceSheet({ open, onClose, onResult }: { open: boolean; onClose: () => void; onResult: (r: RecognitionDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const rec = useVoiceRecorder(60);
  const recognize = useRecognize();
  const close = () => {
    rec.cancel();
    onClose();
  };
  const finish = async () => {
    const audio = await rec.stop();
    if (!audio) return;
    try {
      const { recognition } = await recognize.mutateAsync({ kind: "voice", audio: await blobToBase64(audio.blob), mimeType: audio.mimeType });
      onResult(recognition);
    } catch (e) {
      toast(aiErrorText(t, e), "error");
    }
  };
  const recording = rec.state === "recording";
  return (
    <Sheet open={open} onClose={close} title={t("recognize.voiceTitle")} testId="voice-sheet">
      <p className="text-[14px] text-ink-2">{t("recognize.voiceHint")}</p>
      <div className="flex flex-col items-center py-6">
        {recognize.isPending ? (
          <>
            <Spinner className="size-10" />
            <p className="mt-3 text-[14px] text-ink-3">{t("recognize.working")}</p>
          </>
        ) : rec.state === "unsupported" || rec.state === "denied" ? (
          <p className="rounded-2xl bg-card p-4 text-center text-[14px] text-ink-2">{t(rec.state === "denied" ? "recognize.voiceDenied" : "recognize.voiceUnsupported")}</p>
        ) : (
          <>
            <button
              onClick={() => (recording ? void finish() : void rec.start())}
              aria-label={recording ? t("recognize.voiceStop") : t("recognize.voiceStart")}
              className={cx("grid size-24 place-items-center rounded-full transition active:scale-95", recording ? "animate-pulse bg-danger text-white" : "bg-accent text-accent-ink")}
            >
              {recording ? <Square className="size-9" /> : <Mic className="size-10" />}
            </button>
            <p className="num mt-3 text-[15px] text-ink-2">{recording ? `0:${String(rec.seconds).padStart(2, "0")} / 1:00` : t("recognize.voiceStart")}</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

function ItemRow({
  item,
  include,
  grams,
  onToggle,
  onGrams,
}: {
  item: RecognitionItemDto;
  include: boolean;
  grams: number | null;
  onToggle: (v: boolean) => void;
  onGrams: (g: number | null) => void;
}) {
  const { t } = useTranslation();
  const n = scale(item.nutrients, item.grams, grams ?? 0);
  const usable = item.nutrients !== null;
  return (
    <div className={cx("rounded-2xl bg-card p-3", !include && "opacity-50")} data-testid="recognition-item">
      <div className="flex items-start gap-3">
        <button
          type="button"
          role="checkbox"
          aria-checked={include}
          disabled={!usable}
          onClick={() => onToggle(!include)}
          className={cx("mt-1 grid size-6 shrink-0 place-items-center rounded-lg border-2", include ? "border-accent bg-accent" : "border-line")}
        >
          {include && (
            <svg viewBox="0 0 16 16" className="size-4 text-accent-ink">
              <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-medium leading-snug">{item.name}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3">
            {!usable ? (
              <Badge tone="warn">{t("recognize.noData")}</Badge>
            ) : (
              <span>{item.basis === "components" ? t("recognize.fromComponents") : item.match ? t("recognize.fromDb") : t("recognize.aiEstimate")}</span>
            )}
            {item.isApproximate && usable && <Badge tone="warn">≈</Badge>}
            {item.confidence < 0.5 && <Badge>{t("recognize.confidenceLow")}</Badge>}
            <span>· {t(`weightState.${item.weightState}`)}</span>
          </div>
        </div>
        <div className="w-[104px] shrink-0">
          <NumberInput value={grams} onChange={onGrams} unit={t("common.g")} min={1} max={3000} testId={`recognition-grams-${item.index}`} />
        </div>
      </div>
      {item.components && item.components.length > 0 && (
        <div className="mt-1.5 pl-9 text-[11px] leading-snug text-ink-3" data-testid={`recognition-components-${item.index}`}>
          {item.components.map((c) => `${c.name} ${c.grams} ${t("common.g")}`).join(" · ")}
        </div>
      )}
      {n && include && (
        <div className="mt-2 flex items-center justify-between pl-9 text-[12px]">
          <span className="num font-semibold">
            {fmt(n.kcal)} {t("common.kcal")}
          </span>
          <MacroLine p={n.proteinG} f={n.fatG} c={n.carbsG} />
        </div>
      )}
    </div>
  );
}

/** Черновик распознавания: пользователь проверяет блюда и граммы и только потом сохраняет. */
export function RecognitionSheet({
  recognition,
  date,
  defaultMeal,
  onClose,
}: {
  recognition: RecognitionDto | null;
  date: string;
  defaultMeal: MealType;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirmRecognition();
  const discard = useDiscardRecognition();
  const [meal, setMeal] = useState<MealType>(defaultMeal);
  const [rows, setRows] = useState<Record<number, { include: boolean; grams: number | null }>>({});

  useEffect(() => {
    if (!recognition) return;
    setMeal(defaultMeal);
    setRows(Object.fromEntries(recognition.items.map((i) => [i.index, { include: i.nutrients !== null, grams: i.grams }])));
  }, [recognition, defaultMeal]);

  const total = useMemo(() => {
    if (!recognition) return null;
    const sum = { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 };
    for (const i of recognition.items) {
      const r = rows[i.index];
      const n = r?.include ? scale(i.nutrients, i.grams, r.grams ?? 0) : null;
      if (n) for (const k of Object.keys(sum) as (keyof Nutrients)[]) sum[k] += n[k];
    }
    return sum;
  }, [recognition, rows]);

  const chosen = recognition?.items.filter((i) => rows[i.index]?.include) ?? [];
  const valid = chosen.length > 0 && chosen.every((i) => {
    const g = rows[i.index]?.grams;
    return g != null && g >= 1 && g <= 3000;
  });
  const resolved = recognition ? recognition.status !== "pending" : false;

  const save = async () => {
    if (!recognition) return;
    try {
      await confirm.mutateAsync({
        id: recognition.id,
        input: {
          date,
          mealType: meal,
          items: recognition.items.map((i) => ({ index: i.index, include: Boolean(rows[i.index]?.include), grams: rows[i.index]?.grams ?? i.grams })),
        },
      });
      toast(t("recognize.saved"));
      onClose();
    } catch (e) {
      toast(aiErrorText(t, e), "error");
    }
  };

  const cancel = () => {
    if (recognition && !resolved) discard.mutate(recognition.id);
    onClose();
  };

  return (
    <Sheet
      open={recognition !== null}
      onClose={cancel}
      title={
        <span className="flex items-center gap-2">
          {t("recognize.reviewTitle")} {recognition?.isDevStub && <DevAiBadge />}
        </span>
      }
      testId="recognition-sheet"
    >
      {recognition && (
        <>
          {resolved ? (
            <p className="rounded-2xl bg-card p-4 text-[14px] text-ink-2">{t("recognize.alreadyResolved")}</p>
          ) : recognition.items.length === 0 ? (
            <p className="rounded-2xl bg-card p-4 text-[14px] text-ink-2">{recognition.note || t("recognize.nothing")}</p>
          ) : (
            <>
              <p className="mb-3 text-[13px] text-ink-3">{t("recognize.reviewLead")}</p>
              {recognition.inputText && recognition.kind !== "photo" && <p className="mb-3 rounded-2xl bg-card-2 px-4 py-2 text-[13px] italic text-ink-2">«{recognition.inputText}»</p>}
              <div className="space-y-2">
                {recognition.items.map((i) => (
                  <ItemRow
                    key={i.index}
                    item={i}
                    include={Boolean(rows[i.index]?.include)}
                    grams={rows[i.index]?.grams ?? null}
                    onToggle={(v) => setRows((r) => ({ ...r, [i.index]: { include: v, grams: r[i.index]?.grams ?? i.grams } }))}
                    onGrams={(g) => setRows((r) => ({ ...r, [i.index]: { include: r[i.index]?.include ?? true, grams: g } }))}
                  />
                ))}
              </div>
              <div className="mt-4">
                <Label>{t("recognize.meal")}</Label>
                <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
                  {MEAL_TYPES.map((m) => (
                    <Chip key={m} active={meal === m} onClick={() => setMeal(m)}>
                      {t(`meals.${m}`)}
                    </Chip>
                  ))}
                </div>
              </div>
              {total && (
                <div className="mt-4 flex items-end justify-between rounded-2xl bg-card p-4">
                  <div>
                    <div className="text-[12px] text-ink-3">{t("recognize.total")}</div>
                    <div className="num text-[24px] font-bold" data-testid="recognition-total">
                      {fmt(total.kcal)} <span className="text-[13px] font-medium text-ink-3">{t("common.kcal")}</span>
                    </div>
                  </div>
                  <MacroLine p={total.proteinG} f={total.fatG} c={total.carbsG} />
                </div>
              )}
              <div className="mt-4 grid grid-cols-[auto_1fr] gap-2">
                <Button variant="secondary" onClick={cancel}>
                  {t("recognize.discard")}
                </Button>
                <Button disabled={!valid} loading={confirm.isPending} onClick={() => void save()} data-testid="recognition-save">
                  {t("recognize.save")}
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
