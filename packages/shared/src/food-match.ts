/**
 * Сопоставление названия еды (от ИИ или из поиска) с продуктами справочника.
 *
 * Поисковый текст продукта: «основное название | английское | синонимы # уточнения из скобок».
 * Слова состояния («жареный», «сырой», «cooked») не обязательны: состояние учитывается отдельно,
 * а совпадение такого слова лишь немного повышает оценку. Окончания русских слов не мешают совпадению.
 */

/** Нормализация: нижний регистр, ё → е, без знаков препинания. */
export function normalizeFoodText(s: string): string {
  return s.toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

const NAME_SEP = " | ";
const QUAL_SEP = " # ";

export function buildFoodSearchText(f: { nameRu: string; nameEn?: string | null; brand?: string | null; aliases?: readonly string[] }): string {
  const quals: string[] = [];
  const core = (s: string) =>
    normalizeFoodText(
      s.replace(/\(([^)]*)\)/g, (_, q: string) => {
        quals.push(q);
        return " ";
      }),
    );
  const names = [core(f.nameRu), f.nameEn ? core(f.nameEn) : "", ...(f.aliases ?? []).map(normalizeFoodText)].filter(Boolean);
  if (f.brand) quals.push(f.brand);
  const q = normalizeFoodText(quals.join(" "));
  return [...new Set(names)].join(NAME_SEP) + (q ? QUAL_SEP + q : "");
}

const STOP_WORDS = new Set(["с", "со", "и", "в", "во", "на", "по", "из", "без", "для", "под", "от", "к", "или", "with", "and", "in", "of", "the", "a", "on", "or"]);
const END = "(ый|ий|ой|ая|ое|ые|ую|ых|ой)";
const STATE_RE = new RegExp(
  `^((от)?варе?н{1,2}${END}|(от)?варн${END}|жаре?н{1,2}${END}|запече?н{1,2}${END}|туше?н{1,2}${END}|пече?н{1,2}${END}|сыр${END}|свеж${END}|` +
    `приготовлен{1,2}${END}|готов${END}|гриль|гриле|cooked|raw|boiled|fried|roasted|grilled|baked|stewed|fresh|steamed|braised|broiled)$`,
);
const isState = (w: string) => STATE_RE.test(w);
const isStop = (w: string) => STOP_WORDS.has(w) || w.length < 2;

function stem(w: string): string {
  return w.length > 5 ? w.slice(0, -2) : w.length > 3 ? w.slice(0, -1) : w;
}

/** Похожесть двух слов: 1 — совпадают, 0.85 — отличаются окончанием, 0 — разные. */
function wordMatch(q: string, n: string): number {
  if (q === n) return 1;
  const sq = stem(q);
  const sn = stem(n);
  if (sq.length < 3 || sn.length < 3) return 0;
  // Разные окончания одного слова; по короткой основе (3 буквы) — только при равных основах («рис» / «риса»).
  if (sq === sn || (sq.length >= 4 && n.startsWith(sq) && n.length - sq.length <= 3) || (sn.length >= 4 && q.startsWith(sn) && q.length - sn.length <= 3)) return 0.85;
  return 0;
}

/** Обязательные слова запроса (без служебных и слов состояния) и слова состояния. */
export function foodQueryWords(query: string): { required: string[]; state: string[] } {
  const words = normalizeFoodText(query).split(" ").filter((w) => !isStop(w));
  const required = words.filter((w) => !isState(w));
  return { required: required.length ? required : words, state: words.filter(isState) };
}

/** Основы слов запроса для предварительного отбора кандидатов в БД (поиск подстроки). */
export function foodQueryStems(query: string): string[] {
  return [...new Set(foodQueryWords(query).required.map((w) => (stem(w).length >= 3 ? stem(w) : w)))];
}

export interface FoodMatchScore {
  /** Доля обязательных слов запроса, найденных в названии: 1 — точное совпадение. */
  coverage: number;
  /** Итоговая оценка для сортировки (больше — лучше). */
  score: number;
}

/** Оценка совпадения запроса с продуктом по его поисковому тексту. */
export function foodMatchScore(query: string, searchText: string): FoodMatchScore {
  const { required, state } = foodQueryWords(query);
  if (!required.length) return { coverage: 0, score: 0 };
  const [namesPart = "", qualPart = ""] = searchText.split(QUAL_SEP.trim());
  const quals = qualPart.split(" ").filter(Boolean);
  let best: FoodMatchScore = { coverage: 0, score: 0 };
  for (const name of namesPart.split(NAME_SEP.trim())) {
    const words = name.trim().split(" ").filter(Boolean);
    const all = [...words, ...quals];
    const pool = all.filter((w) => !isState(w));
    const used = new Set<string>();
    let matched = 0;
    let quality = 0;
    for (const q of required) {
      let bestW = "";
      let bestM = 0;
      for (const w of pool) {
        const m = wordMatch(q, w);
        if (m > bestM) [bestW, bestM] = [w, m];
      }
      if (bestM > 0) {
        matched++;
        quality += bestM;
        used.add(bestW);
      }
    }
    if (!matched) continue;
    const stateBonus = state.filter((s) => all.some((w) => isState(w) && wordMatch(s, w) > 0)).length * 0.6;
    const extra = words.filter((w) => !isState(w) && !isStop(w) && !used.has(w)).length;
    const coverage = matched / required.length;
    const score = coverage * 10 + quality / required.length + stateBonus - extra * 0.6;
    if (score > best.score) best = { coverage, score };
  }
  return best;
}

/**
 * Быстрый поиск по началу слов: «кур гру» → «Куриная грудка», «греч» → «Гречка».
 * Каждое слово запроса должно быть началом какого-то слова названия (или уточнения); порядок слов не важен.
 * Выше — совпадения в начале названия, в том же порядке и без лишних слов. 0 — не подходит.
 */
export function foodPrefixScore(query: string, searchText: string): number {
  const qs = normalizeFoodText(query).split(" ").filter(Boolean);
  if (!qs.length) return 0;
  const [namesPart = "", qualPart = ""] = searchText.split(QUAL_SEP.trim());
  const quals = qualPart.split(" ").filter(Boolean);
  let best = 0;
  for (const name of namesPart.split(NAME_SEP.trim())) {
    const words = name.trim().split(" ").filter(Boolean);
    if (!words.length) continue;
    const pool = [...words, ...quals];
    const used = new Set<number>();
    let sum = 0;
    let ok = true;
    for (const [qi, q] of qs.entries()) {
      const idx = pool.findIndex((w, i) => !used.has(i) && w.startsWith(q));
      if (idx < 0) {
        ok = false;
        break;
      }
      used.add(idx);
      sum += idx < words.length ? 1 : 0.5; // в названии лучше, чем в уточнении
      if (idx === qi) sum += 0.3; // тот же порядок слов
      if (pool[idx] === q) sum += 0.2; // слово целиком
    }
    if (!ok) continue;
    const startBonus = words[0]!.startsWith(qs[0]!) ? 1.5 : 0;
    const extra = Math.max(0, words.filter((w) => !isStop(w)).length - qs.length);
    best = Math.max(best, (sum / qs.length) * 7 + startBonus - extra * 0.4);
  }
  return best;
}

export interface FoodCandidate {
  searchText: string;
  nameRu: string;
  state: "raw" | "cooked" | "as_sold";
  cookedYield: number | null;
  /** Собственный продукт пользователя — предпочтительнее справочного. */
  ownerId?: string | null;
}

/** Совместимо ли состояние продукта с состоянием порции (иначе сырое и варёное перепутаются). */
export function foodStateCompatible(f: Pick<FoodCandidate, "state" | "cookedYield">, state: FoodCandidate["state"]): boolean {
  return f.state === state || f.state === "as_sold" || state === "as_sold" || (f.cookedYield != null && f.cookedYield > 0);
}

/**
 * Лучшие совпадения для позиции: по русскому и английскому названию, с учётом состояния.
 * Отсортировано по убыванию оценки; несовместимые по состоянию продукты отброшены.
 */
export function rankFoodCandidates<T extends FoodCandidate>(
  items: readonly T[],
  query: { name: string; nameEn?: string | null; weightState: FoodCandidate["state"] },
): { item: T; coverage: number; score: number }[] {
  const out: { item: T; coverage: number; score: number }[] = [];
  for (const item of items) {
    if (!foodStateCompatible(item, query.weightState)) continue;
    const ru = foodMatchScore(query.name, item.searchText);
    const en = query.nameEn ? foodMatchScore(query.nameEn, item.searchText) : { coverage: 0, score: 0 };
    // Английское название — запасной вариант: ниже русского при равенстве.
    const m = ru.score >= en.score - 0.3 ? ru : { coverage: en.coverage, score: en.score - 0.3 };
    if (m.coverage <= 0) continue;
    // Состояние совпадает; готовая еда («как продаётся») подходит к приготовленной порции.
    const sameState = item.state === query.weightState || (item.state === "as_sold" && query.weightState === "cooked");
    const bonus = (item.ownerId ? 2 : 0) + (sameState ? 0.5 : 0);
    out.push({ item, coverage: m.coverage, score: m.score + bonus });
  }
  return out.sort((a, b) => b.score - a.score || a.item.nameRu.length - b.item.nameRu.length);
}
