import {
  WEIGHT_STATES,
  gramsInProductBasis,
  nutrientsForPortion,
  per100gSchema,
  type FoodDto,
  type MealItemDto,
  type MealType,
  type WeightState,
} from "@form/shared";
import { Heart, Search, Plus, ChevronLeft } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MacroLine } from "../../components/nutrition-viz";
import { Badge, Button, Checkbox, Chip, Label, NumberInput, Segmented, Sheet, Spinner, TextInput, cx, useToast } from "../../components/ui";
import { ApiError, newIdempotencyKey } from "../../lib/api";
import { fmt } from "../../lib/format";
import {
  useAddMealItem,
  useCreateFood,
  useDeleteMealItem,
  useFoodList,
  useFoodSearch,
  useToggleFavorite,
  useUpdateMealItem,
} from "../../lib/queries";

type Tab = "search" | "recent" | "favorites" | "mine" | "manual";

function nowHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function FoodRow({ f, onPick }: { f: FoodDto; onPick: (f: FoodDto) => void }) {
  const { t } = useTranslation();
  return (
    <button onClick={() => onPick(f)} className="flex w-full items-center gap-3 border-b border-line/60 py-3 text-left last:border-0" data-testid="food-row">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-medium">
          {f.nameRu}
          {f.brand ? <span className="text-ink-3"> · {f.brand}</span> : null}
        </div>
        <div className="mt-0.5 flex items-center gap-2">
          <MacroLine p={f.per100g.proteinG} f={f.per100g.fatG} c={f.per100g.carbsG} />
          {f.state !== "as_sold" && <span className="text-[11px] text-ink-3">· {t(`weightState.${f.state}`)}</span>}
        </div>
      </div>
      <div className="num shrink-0 text-right">
        <div className="text-[15px] font-semibold">{fmt(f.per100g.kcal)}</div>
        <div className="text-[11px] text-ink-3">{t("nutrition.per100")}</div>
      </div>
      {f.isFavorite && <Heart className="size-4 shrink-0 fill-accent text-accent" />}
    </button>
  );
}

/** Выбор порции с мгновенным пересчётом КБЖУ (тот же код, что на сервере). */
function PortionEditor({ food, date, mealType, onBack, onDone }: { food: FoodDto; date: string; mealType: MealType; onBack: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const add = useAddMealItem();
  const fav = useToggleFavorite();
  const [grams, setGrams] = useState<number | null>(100);
  const [state, setState] = useState<WeightState>(food.state === "raw" && food.cookedYield ? "cooked" : food.state);
  const [time, setTime] = useState(nowHHMM());
  const [isFav, setIsFav] = useState(food.isFavorite);
  // Ключ идемпотентности живёт столько же, сколько экран: двойной тап не создаст дубль.
  const [idemKey] = useState(newIdempotencyKey);

  const n = useMemo(
    () => (grams && grams > 0 ? nutrientsForPortion(food.per100g, gramsInProductBasis(grams, state, food.state, food.cookedYield)) : null),
    [grams, state, food],
  );
  const states = food.cookedYield ? WEIGHT_STATES.filter((s) => s !== "as_sold") : [food.state];

  const submit = async () => {
    if (!grams) return;
    try {
      await add.mutateAsync({ input: { date, mealType, foodId: food.id, grams, weightState: state, time }, key: idemKey });
      toast(t("nutrition.saved"));
      onDone();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };

  return (
    <div data-testid="portion-editor">
      <button onClick={onBack} className="mb-3 flex items-center gap-1 text-[14px] text-ink-3">
        <ChevronLeft className="size-4" /> {t("common.back")}
      </button>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[18px] font-semibold leading-snug">{food.nameRu}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
            <Badge>{t(`sources.${food.source}`)}</Badge>
            <span>
              {fmt(food.per100g.kcal)} {t("common.kcal")} {t("nutrition.per100")}
            </span>
          </div>
        </div>
        <button
          aria-label={isFav ? t("nutrition.unfavorite") : t("nutrition.favorite")}
          onClick={() => {
            setIsFav(!isFav);
            fav.mutate({ id: food.id, favorite: !isFav });
          }}
          className="grid size-10 shrink-0 place-items-center rounded-full bg-card"
        >
          <Heart className={cx("size-5", isFav ? "fill-accent text-accent" : "text-ink-3")} />
        </button>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <NumberInput testId="portion-grams" label={t("nutrition.portion")} unit={t("common.g")} value={grams} onChange={setGrams} min={1} max={5000} step={0.1} />
        <label className="block">
          <Label>{t("nutrition.time")}</Label>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="num h-12 w-full rounded-2xl border border-line bg-card px-4 text-[17px] font-semibold text-ink outline-none focus:border-accent" />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {[50, 100, 150, 200, 250].map((g) => (
          <Chip key={g} active={grams === g} onClick={() => setGrams(g)}>
            {g}
          </Chip>
        ))}
      </div>
      {states.length > 1 && (
        <>
          <Label>
            <span className="mt-4 block">{t("nutrition.weightState")}</span>
          </Label>
          <Segmented value={state} onChange={setState} options={states.map((s) => ({ value: s, label: t(`weightState.${s}`) }))} />
        </>
      )}

      <div className="mt-5 rounded-[20px] bg-card p-4" data-testid="portion-total">
        <div className="text-[12px] text-ink-3">{t("nutrition.total")}</div>
        <div className="num mt-1 text-[32px] font-bold leading-none">
          {fmt(n?.kcal ?? 0)} <span className="text-[14px] font-medium text-ink-3">{t("common.kcal")}</span>
        </div>
        {n && <MacroLine className="mt-2 block text-[13px]" p={n.proteinG} f={n.fatG} c={n.carbsG} />}
      </div>
      <Button block className="mt-5" onClick={submit} loading={add.isPending} disabled={!grams} data-testid="portion-add">
        {t("nutrition.addToDiary")}
      </Button>
    </div>
  );
}

function ManualEntry({ date, mealType, onDone }: { date: string; mealType: MealType; onDone: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const add = useAddMealItem();
  const [name, setName] = useState("");
  const [grams, setGrams] = useState<number | null>(null);
  const [kcal, setKcal] = useState<number | null>(null);
  const [p, setP] = useState<number | null>(null);
  const [f, setF] = useState<number | null>(null);
  const [c, setC] = useState<number | null>(null);
  const [approx, setApprox] = useState(true);
  const [idemKey] = useState(newIdempotencyKey);
  const ok = name.trim() && grams && kcal != null;

  const submit = async () => {
    if (!ok) return;
    try {
      await add.mutateAsync({
        input: {
          date,
          mealType,
          grams: grams!,
          weightState: "as_sold",
          time: nowHHMM(),
          manual: { name: name.trim(), kcal: kcal!, proteinG: p ?? 0, fatG: f ?? 0, carbsG: c ?? 0, isApproximate: approx },
        },
        key: idemKey,
      });
      toast(t("nutrition.saved"));
      onDone();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };

  return (
    <div className="space-y-3" data-testid="manual-entry">
      <TextInput data-testid="manual-name" label={t("nutrition.manualName")} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
      <div className="grid grid-cols-2 gap-3">
        <NumberInput testId="manual-grams" label={t("nutrition.portion")} unit={t("common.g")} value={grams} onChange={setGrams} step={0.1} />
        <NumberInput testId="manual-kcal" label={t("common.kcal")} value={kcal} onChange={setKcal} step={0.1} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <NumberInput label={t("macros.protein")} unit={t("common.g")} value={p} onChange={setP} step={0.1} />
        <NumberInput label={t("macros.fat")} unit={t("common.g")} value={f} onChange={setF} step={0.1} />
        <NumberInput label={t("macros.carbs")} unit={t("common.g")} value={c} onChange={setC} step={0.1} />
      </div>
      <Checkbox checked={approx} onChange={setApprox}>
        {t("nutrition.manualApprox")}
      </Checkbox>
      <Button block onClick={submit} disabled={!ok} loading={add.isPending} data-testid="manual-add">
        {t("nutrition.addToDiary")}
      </Button>
    </div>
  );
}

function CreateProduct({ initialName, onCreated, onBack }: { initialName: string; onCreated: (f: FoodDto) => void; onBack: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const create = useCreateFood();
  const [name, setName] = useState(initialName);
  const [brand, setBrand] = useState("");
  const [barcode, setBarcode] = useState("");
  const [kcal, setKcal] = useState<number | null>(null);
  const [p, setP] = useState<number | null>(null);
  const [f, setF] = useState<number | null>(null);
  const [c, setC] = useState<number | null>(null);
  const [state, setState] = useState<WeightState>("as_sold");
  const [yieldF, setYieldF] = useState<number | null>(null);
  const per100 = { kcal: kcal ?? 0, proteinG: p ?? 0, fatG: f ?? 0, carbsG: c ?? 0 };
  const valid = per100gSchema.safeParse(per100).success;
  const ok = name.trim() && kcal != null && valid;

  const submit = async () => {
    try {
      const food = await create.mutateAsync({
        nameRu: name.trim(),
        brand: brand.trim() || null,
        barcode: /^\d{8,14}$/.test(barcode) ? barcode : null,
        per100g: per100,
        state,
        cookedYield: state === "raw" ? yieldF : null,
        source: "label",
      });
      onCreated(food);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };

  return (
    <div className="space-y-3" data-testid="create-product">
      <button onClick={onBack} className="flex items-center gap-1 text-[14px] text-ink-3">
        <ChevronLeft className="size-4" /> {t("common.back")}
      </button>
      <TextInput data-testid="product-name" label={t("nutrition.productName")} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
      <div className="grid grid-cols-2 gap-3">
        <TextInput label={t("nutrition.brand")} value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={80} />
        <TextInput label={t("nutrition.barcode")} inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value.replace(/\D/g, ""))} maxLength={14} />
      </div>
      <Label hint={t("nutrition.per100")}>{t("nutrition.fromLabel")}</Label>
      <div className="grid grid-cols-2 gap-2">
        <NumberInput testId="product-kcal" label={t("common.kcal")} value={kcal} onChange={setKcal} step={0.1} />
        <NumberInput testId="product-p" label={t("macros.protein")} unit={t("common.g")} value={p} onChange={setP} step={0.1} />
        <NumberInput label={t("macros.fat")} unit={t("common.g")} value={f} onChange={setF} step={0.1} />
        <NumberInput label={t("macros.carbs")} unit={t("common.g")} value={c} onChange={setC} step={0.1} />
      </div>
      {!valid && <p className="text-[13px] text-danger">{t("nutrition.sumMismatch")}</p>}
      <Label>{t("nutrition.productState")}</Label>
      <Segmented value={state} onChange={setState} options={WEIGHT_STATES.map((s) => ({ value: s, label: t(`weightState.${s}`) }))} />
      {state === "raw" && <NumberInput label={t("nutrition.cookedYield")} hint={t("nutrition.cookedYieldHint")} value={yieldF} onChange={setYieldF} step={0.1} min={0.2} max={5} />}
      <Button block onClick={submit} disabled={!ok} loading={create.isPending} data-testid="product-save">
        {t("common.save")}
      </Button>
    </div>
  );
}

export function AddFoodSheet({ open, onClose, date, mealType }: { open: boolean; onClose: () => void; date: string; mealType: MealType }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("search");
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [picked, setPicked] = useState<FoodDto | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(q), 150);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => {
    if (!open) {
      setPicked(null);
      setCreating(false);
      setQ("");
      setTab("search");
    }
  }, [open]);

  const search = useFoodSearch(debounced);
  const recent = useFoodList("recent");
  const favorites = useFoodList("favorites");
  const mine = useFoodList("custom");
  const list = tab === "search" ? search : tab === "recent" ? recent : tab === "favorites" ? favorites : mine;

  return (
    <Sheet open={open} onClose={onClose} title={t("nutrition.addTo", { meal: t(`meals.${mealType}`) })} testId="add-food-sheet">
      {picked ? (
        <PortionEditor food={picked} date={date} mealType={mealType} onBack={() => setPicked(null)} onDone={onClose} />
      ) : creating ? (
        <CreateProduct initialName={q} onBack={() => setCreating(false)} onCreated={(f) => (setCreating(false), setPicked(f))} />
      ) : (
        <>
          <div className="no-scrollbar -mx-5 mb-4 flex gap-2 overflow-x-auto px-5">
            {(["search", "recent", "favorites", "mine", "manual"] as Tab[]).map((x) => (
              <Chip key={x} testId={`addtab-${x}`} active={tab === x} onClick={() => setTab(x)}>
                {t(`nutrition.tabs.${x}`)}
              </Chip>
            ))}
          </div>
          {tab === "manual" ? (
            <ManualEntry date={date} mealType={mealType} onDone={onClose} />
          ) : (
            <>
              {tab === "search" && (
                <div className="mb-2 flex h-12 items-center gap-2 rounded-2xl border border-line bg-card px-4 focus-within:border-accent">
                  <Search className="size-4 text-ink-3" />
                  <input
                    data-testid="food-search"
                    autoFocus
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder={t("nutrition.search")}
                    className="h-full flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-ink-3"
                  />
                  {search.isFetching && <Spinner className="size-4" />}
                </div>
              )}
              <div className="min-h-[200px]">
                {list.data?.items.map((f) => <FoodRow key={f.id} f={f} onPick={setPicked} />)}
                {list.data && list.data.items.length === 0 && (tab !== "search" || debounced.length >= 2) && (
                  <p className="py-6 text-center text-[14px] text-ink-3">{t("nutrition.nothingFound")}</p>
                )}
              </div>
              <Button variant="secondary" block className="mt-3" onClick={() => setCreating(true)} data-testid="create-product-open">
                <Plus className="size-4" /> {t("nutrition.createProduct")}
              </Button>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Редактирование записи: граммовка (с пересчётом), приём пищи, время, удаление. */
export function EditItemSheet({ item, onClose }: { item: MealItemDto | null; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const update = useUpdateMealItem();
  const del = useDeleteMealItem();
  const [grams, setGrams] = useState<number | null>(item?.grams ?? null);
  const [meal, setMeal] = useState<MealType>(item?.mealType ?? "breakfast");
  const [time, setTime] = useState(item?.localTime ?? "12:00");
  useEffect(() => {
    if (item) {
      setGrams(item.grams);
      setMeal(item.mealType);
      setTime(item.localTime);
    }
  }, [item]);
  if (!item) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;
  // Предпросмотр: пропорционально текущей записи (сервер пересчитает точно по снимку на 100 г).
  const k = grams && item.grams ? grams / item.grams : 0;
  const preview = { kcal: item.kcal * k, p: item.proteinG * k, f: item.fatG * k, c: item.carbsG * k };

  const save = async () => {
    try {
      await update.mutateAsync({
        id: item.id,
        patch: {
          ...(grams && grams !== item.grams ? { grams } : {}),
          ...(meal !== item.mealType ? { mealType: meal } : {}),
          ...(time !== item.localTime ? { time } : {}),
        },
      });
      toast(t("nutrition.saved"));
      onClose();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t("common.error"), "error");
    }
  };
  const remove = async () => {
    await del.mutateAsync(item.id);
    toast(t("nutrition.deleted"));
    onClose();
  };

  return (
    <Sheet open={Boolean(item)} onClose={onClose} title={item.name} testId="edit-item-sheet">
      <div className="mb-3 flex flex-wrap gap-2">
        <Badge>{t(`sources.${item.source}`)}</Badge>
        {item.isApproximate && <Badge tone="warn">{t("common.approx")}</Badge>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <NumberInput testId="edit-grams" label={t("nutrition.portion")} unit={t("common.g")} value={grams} onChange={setGrams} step={0.1} min={1} />
        <label className="block">
          <Label>{t("nutrition.time")}</Label>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="num h-12 w-full rounded-2xl border border-line bg-card px-4 text-[17px] font-semibold text-ink outline-none focus:border-accent" />
        </label>
      </div>
      <div className="no-scrollbar -mx-5 mt-4 flex gap-2 overflow-x-auto px-5">
        {(["breakfast", "lunch", "dinner", "snack", "drink"] as MealType[]).map((m) => (
          <Chip key={m} active={meal === m} onClick={() => setMeal(m)}>
            {t(`meals.${m}`)}
          </Chip>
        ))}
      </div>
      <div className="mt-4 rounded-[20px] bg-card p-4">
        <div className="num text-[28px] font-bold">
          {fmt(preview.kcal)} <span className="text-[14px] font-medium text-ink-3">{t("common.kcal")}</span>
        </div>
        <MacroLine p={preview.p} f={preview.f} c={preview.c} />
      </div>
      <div className="mt-5 flex gap-3">
        <Button variant="danger" onClick={remove} loading={del.isPending} data-testid="edit-delete">
          {t("common.delete")}
        </Button>
        <Button block onClick={save} loading={update.isPending} disabled={!grams} data-testid="edit-save">
          {t("common.save")}
        </Button>
      </div>
    </Sheet>
  );
}
