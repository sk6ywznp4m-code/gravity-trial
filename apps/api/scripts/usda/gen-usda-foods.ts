/**
 * Генератор справочника продуктов из USDA SR28 (National Nutrient Database, Standard Reference, release 28;
 * общественное достояние). Значения на 100 г берутся из таблицы USDA по номеру NDB — вручную не пишутся.
 *
 * Запуск (из apps/api):
 *   pnpm tsx scripts/usda/gen-usda-foods.ts <путь к ABBREV-таблице SR28 в CSV> [--list]
 * CSV: «;»-разделитель, десятичная запятая, кодировка latin-1, колонки NDB_No;Shrt_Desc;Water_(g);Energ_Kcal;…
 * Результат: src/data/usda-foods.ts. С --list печатает сверочную таблицу «ключ → описание USDA → значения».
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { REFERENCE_FOODS } from "../../src/data/reference-foods.js";

const here = dirname(fileURLToPath(import.meta.url));
const csvPath = process.argv[2];
if (!csvPath) throw new Error("Укажите путь к CSV-таблице SR28");
const list = process.argv.includes("--list");

type Per100 = { kcal: number; p: number; f: number; c: number };
const num = (s: string | undefined) => (s && s.trim() ? Number(s.replace(",", ".")) : 0);

// ── Таблица USDA ──
const lines = new TextDecoder("latin1").decode(readFileSync(csvPath)).split(/\r?\n/).filter(Boolean);
const header = lines[0]!.split(";");
const col = (prefix: string) => {
  const i = header.findIndex((h) => h.startsWith(prefix));
  if (i < 0) throw new Error(`Нет колонки ${prefix}`);
  return i;
};
const [iNdb, iDesc, iKcal, iP, iF, iC] = ["NDB_No", "Shrt_Desc", "Energ_Kcal", "Protein", "Lipid_Tot", "Carbohydrt"].map(col) as number[];
const usda = new Map<string, { desc: string } & Per100>();
for (const line of lines.slice(1)) {
  const v = line.split(";");
  usda.set(v[iNdb!]!.padStart(5, "0"), { desc: v[iDesc!]!, kcal: num(v[iKcal!]), p: num(v[iP!]), f: num(v[iF!]), c: num(v[iC!]) });
}

const refs = new Map(REFERENCE_FOODS.map(([key, , , kcal, p, f, c]) => [key, { kcal, p, f, c }]));
const round = (x: Per100): Per100 => ({ kcal: Math.round(x.kcal), p: Math.round(x.p * 10) / 10, f: Math.round(x.f * 10) / 10, c: Math.round(x.c * 10) / 10 });
const aliasesOf = (s: string | undefined) => (s ?? "").split(",").map((a) => a.trim()).filter(Boolean);

// ── Каталог ──
const STATES = { r: "raw", c: "cooked", s: "as_sold" } as const;
type Row = { key: string; ndb: string | null; nameRu: string; nameEn: string; aliases: string[]; v: Per100; state: string; yield: number | null };
const rows: Row[] = [];
const refAliases: Record<string, string[]> = {};
const keys = new Set<string>();
const report: string[] = [];

function ingredient(token: string): { v: Per100; grams: number; label: string } {
  const parts = token.split(":");
  const grams = Number(parts.at(-1));
  if (!(grams > 0)) throw new Error(`Неверная масса: ${token}`);
  if (parts[0] === "water") return { v: { kcal: 0, p: 0, f: 0, c: 0 }, grams, label: "вода" };
  if (parts[0] === "ref") {
    const v = refs.get(parts[1]!);
    if (!v) throw new Error(`Нет продукта ref:${parts[1]}`);
    return { v, grams, label: `ref:${parts[1]}` };
  }
  const u = usda.get(parts[0]!);
  if (!u) throw new Error(`Нет NDB ${parts[0]}`);
  return { v: u, grams, label: u.desc };
}

for (const raw of readFileSync(join(here, "catalog.txt"), "utf8").split("\n")) {
  const line = raw.trim();
  if (!line || line.startsWith("#")) continue;
  const f = line.split("|").map((s) => s.trim());
  if (f[0] === "@ref") {
    if (!refs.has(f[1]!)) throw new Error(`Нет продукта ref:${f[1]}`);
    refAliases[f[1]!] = aliasesOf(f[2]);
    continue;
  }
  if (f[0]!.startsWith("=")) {
    // Блюдо: сумма ингредиентов, делённая на массу готового блюда.
    const [key, nameRu, nameEn, aliases, recipe] = [f[0]!.slice(1), f[1]!, f[2]!, f[3], f[4]!];
    const [list, factor] = recipe.split("*");
    const parts = list!.split(",").map((t) => ingredient(t.trim()));
    const total = parts.reduce((a, x) => ({ kcal: a.kcal + (x.v.kcal * x.grams) / 100, p: a.p + (x.v.p * x.grams) / 100, f: a.f + (x.v.f * x.grams) / 100, c: a.c + (x.v.c * x.grams) / 100 }), { kcal: 0, p: 0, f: 0, c: 0 });
    const mass = parts.reduce((a, x) => a + x.grams, 0) * (factor ? Number(factor) : 1);
    const v = round({ kcal: (total.kcal / mass) * 100, p: (total.p / mass) * 100, f: (total.f / mass) * 100, c: (total.c / mass) * 100 });
    if (keys.has(`dish:${key}`)) throw new Error(`Повтор ключа ${key}`);
    keys.add(`dish:${key}`);
    rows.push({ key: `dish:${key}`, ndb: null, nameRu, nameEn, aliases: aliasesOf(aliases), v, state: "as_sold", yield: null });
    report.push(`dish:${key.padEnd(24)} ${nameRu} | ${v.kcal} ${v.p}/${v.f}/${v.c} | ${parts.map((x) => `${x.grams}г ${x.label.slice(0, 28)}`).join("; ")}`);
    continue;
  }
  const [key, ndb, st, yld, nameRu, nameEn, aliases] = f as [string, string, keyof typeof STATES, string, string, string, string?];
  const u = usda.get(ndb);
  if (!u) throw new Error(`Нет NDB ${ndb} (${key})`);
  if (!STATES[st]) throw new Error(`Неверное состояние ${st} (${key})`);
  if (keys.has(`usda:${key}`)) throw new Error(`Повтор ключа ${key}`);
  keys.add(`usda:${key}`);
  const v = round(u);
  rows.push({ key: `usda:${key}`, ndb, nameRu, nameEn, aliases: aliasesOf(aliases), v, state: STATES[st], yield: yld ? Number(yld) : null });
  report.push(`usda:${key.padEnd(24)} ${ndb} ${u.desc.slice(0, 60)} | ${nameRu} | ${v.kcal} ${v.p}/${v.f}/${v.c}`);
}

const q = (s: string) => JSON.stringify(s);
const out = `// Сгенерировано scripts/usda/gen-usda-foods.ts из каталога scripts/usda/catalog.txt — не редактировать вручную.
// Источник значений: USDA SR28 (общественное достояние). Блюда (dish:) рассчитаны кодом из ингредиентов USDA — это оценка.
import type { WeightState } from "@form/shared";

/** [externalKey, NDB или null для блюда, nameRu, nameEn, синонимы, ккал, белки, жиры, углеводы, состояние, выход при варке] */
export type UsdaFood = [string, string | null, string, string, string[], number, number, number, number, WeightState, number | null];

export const USDA_FOODS: UsdaFood[] = [
${rows.map((r) => `  [${q(r.key)}, ${r.ndb ? q(r.ndb) : "null"}, ${q(r.nameRu)}, ${q(r.nameEn)}, [${r.aliases.map(q).join(", ")}], ${r.v.kcal}, ${r.v.p}, ${r.v.f}, ${r.v.c}, ${q(r.state)}, ${r.yield ?? "null"}],`).join("\n")}
];

/** Синонимы к позициям базового справочника (ключ без префикса ref:). */
export const REFERENCE_ALIASES: Record<string, string[]> = {
${Object.entries(refAliases).map(([k, a]) => `  ${k}: [${a.map(q).join(", ")}],`).join("\n")}
};
`;
writeFileSync(join(here, "../../src/data/usda-foods.ts"), out);
if (list) process.stdout.write(report.join("\n") + "\n");
process.stdout.write(`usda-foods.ts: ${rows.length} позиций, синонимы к ${Object.keys(refAliases).length} продуктам справочника\n`);
