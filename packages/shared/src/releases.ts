/**
 * Список обновлений для окна «Что нового» (новые сверху). Тексты — в локалях веба (`whatsNew.items.<id>`),
 * здесь только идентификаторы и даты, чтобы логику могли использовать и будущие iOS/Android-приложения.
 * Новое обновление: добавить запись в начало массива и тексты в ru.ts/en.ts.
 */
export const RELEASES = [
  { id: "body-photo", date: "2026-12-15" },
  { id: "water", date: "2026-12-15" },
  { id: "food-search", date: "2026-12-15" },
  { id: "workouts-plus", date: "2026-12-15" },
  { id: "intro", date: "2026-12-14" },
  { id: "route", date: "2026-12-14" },
  { id: "news", date: "2026-12-14" },
  { id: "technique", date: "2026-12-14" },
  { id: "food-db", date: "2026-12-14" },
  { id: "home-scene", date: "2026-12-14" },
  { id: "goals", date: "2026-12-13" },
] as const;

export type ReleaseId = (typeof RELEASES)[number]["id"];
export const RELEASE_IDS = RELEASES.map((r) => r.id) as unknown as readonly [ReleaseId, ...ReleaseId[]];
export const LATEST_RELEASE: ReleaseId = RELEASES[0].id;

/**
 * Обновления, которых пользователь ещё не видел (новые сверху).
 * `seen` — последнее просмотренное; если его нет или оно неизвестно — последние `fallback` обновлений.
 */
export function unseenReleases(seen: string | null | undefined, fallback = 3): ReleaseId[] {
  const ids = RELEASES.map((r) => r.id);
  const idx = seen ? ids.indexOf(seen as ReleaseId) : -1;
  return idx === -1 ? ids.slice(0, fallback) : ids.slice(0, idx);
}

/** Что показать при открытии приложения: обучение новым пользователям, «Что нового» — после обновлений. */
export function introToShow(state: { tourDone: boolean; seenRelease: string | null }): "tour" | "whatsNew" | null {
  if (!state.tourDone) return "tour";
  return unseenReleases(state.seenRelease).length > 0 ? "whatsNew" : null;
}
