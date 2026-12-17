/**
 * Запись маршрута и «возврат к старту» (этап 4д): геометрия и фильтрация точек GPS.
 * Всё считается на устройстве; модуль общий для Mini App и будущих iOS/Android-приложений.
 * Маршрут не влияет на норму калорий (активность уже учтена шагами/уровнем активности — без двойного учёта).
 */

export const ROUTE_ACTIVITIES = ["walk", "run", "bike"] as const;
export type RouteActivity = (typeof ROUTE_ACTIVITIES)[number];

export interface GeoPoint {
  lat: number;
  lon: number;
  /** Высота над уровнем моря, м; null — устройство не сообщает. */
  alt: number | null;
  /** Время, мс (Unix). */
  t: number;
  /** Точность по горизонтали, м. */
  acc?: number | null;
}

/** Маршрут: отрезки между паузами (расстояние между отрезками не считается). */
export type RouteSegments = GeoPoint[][];

const R = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Расстояние между точками по поверхности Земли, м. */
export function haversineM(a: Pick<GeoPoint, "lat" | "lon">, b: Pick<GeoPoint, "lat" | "lon">): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Направление из a в b, градусы от севера по часовой (0–360). */
export function bearingDeg(a: Pick<GeoPoint, "lat" | "lon">, b: Pick<GeoPoint, "lat" | "lon">): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export type CompassPoint = (typeof COMPASS_POINTS)[number];
export const compassPoint = (bearing: number): CompassPoint => COMPASS_POINTS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]!;

/** Предел скорости для отсева «прыжков» GPS, м/с (с запасом). */
export const MAX_SPEED_MS: Record<RouteActivity, number> = { walk: 4.5, run: 9, bike: 25 };
/** Точки хуже этой точности не записываются, м. */
export const MAX_ACCURACY_M = 50;
/** Минимальный шаг между записанными точками (меньше — дрожание GPS), м. */
export const MIN_STEP_M = 4;

export type PointVerdict = "keep" | "inaccurate" | "jitter" | "jump" | "stale";

/** Брать ли новую точку после последней записанной. */
export function judgePoint(prev: GeoPoint | null, next: GeoPoint, activity: RouteActivity): PointVerdict {
  if (next.acc != null && next.acc > MAX_ACCURACY_M) return "inaccurate";
  if (!prev) return "keep";
  const dt = (next.t - prev.t) / 1000;
  if (dt <= 0) return "stale";
  const d = haversineM(prev, next);
  if (d < MIN_STEP_M) return "jitter";
  // Скорость с поправкой на погрешность обеих точек: большая ошибка не должна давать «прыжок».
  const slack = Math.max(0, (prev.acc ?? 0) + (next.acc ?? 0));
  if (Math.max(0, d - slack) / dt > MAX_SPEED_MS[activity]) return "jump";
  return "keep";
}

export function pathDistanceM(points: GeoPoint[]): number {
  let s = 0;
  for (let i = 1; i < points.length; i++) s += haversineM(points[i - 1]!, points[i]!);
  return s;
}

export const routeDistanceM = (segs: RouteSegments): number => segs.reduce((s, seg) => s + pathDistanceM(seg), 0);

/**
 * Набор высоты с гистерезисом: колебания высоты GPS меньше порога не считаются подъёмом.
 * Точки без высоты пропускаются.
 */
export function elevationGainM(points: GeoPoint[], thresholdM = 4): number {
  let gain = 0;
  let ref: number | null = null;
  for (const p of points) {
    if (p.alt == null || !Number.isFinite(p.alt)) continue;
    if (ref === null) {
      ref = p.alt;
      continue;
    }
    if (p.alt - ref >= thresholdM) {
      gain += p.alt - ref;
      ref = p.alt;
    } else if (ref - p.alt >= thresholdM) {
      ref = p.alt;
    }
  }
  return gain;
}

export interface KmMarker {
  km: number;
  lat: number;
  lon: number;
  /** Время прохождения отметки, мс. */
  t: number;
}

/** Километровые отметки по пути (с интерполяцией между точками). */
export function kmMarkers(segs: RouteSegments, stepM = 1000): KmMarker[] {
  const out: KmMarker[] = [];
  let total = 0;
  let next = stepM;
  for (const seg of segs) {
    for (let i = 1; i < seg.length; i++) {
      const a = seg[i - 1]!;
      const b = seg[i]!;
      const d = haversineM(a, b);
      while (d > 0 && total + d >= next) {
        const f = (next - total) / d;
        out.push({ km: Math.round(next / stepM), lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, t: Math.round(a.t + (b.t - a.t) * f) });
        next += stepM;
      }
      total += d;
    }
  }
  return out;
}

/** Темп, секунд на километр; null — слишком мало данных. */
export function paceSecPerKm(distanceM: number, movingS: number): number | null {
  if (distanceM < 50 || movingS < 10) return null;
  return movingS / (distanceM / 1000);
}

export interface RouteSummary {
  distanceM: number;
  /** Время в движении (без пауз), с. */
  movingS: number;
  elevationGainM: number;
  paceSecPerKm: number | null;
  avgSpeedKmh: number | null;
  points: number;
}

export function summarizeRoute(segs: RouteSegments): RouteSummary {
  const distanceM = routeDistanceM(segs);
  const movingS = segs.reduce((s, seg) => s + (seg.length > 1 ? (seg[seg.length - 1]!.t - seg[0]!.t) / 1000 : 0), 0);
  return {
    distanceM,
    movingS,
    elevationGainM: segs.reduce((s, seg) => s + elevationGainM(seg), 0),
    paceSecPerKm: paceSecPerKm(distanceM, movingS),
    avgSpeedKmh: movingS >= 10 && distanceM >= 50 ? distanceM / 1000 / (movingS / 3600) : null,
    points: segs.reduce((s, seg) => s + seg.length, 0),
  };
}

export interface Backtrack {
  /** До старта по прямой, м. */
  straightM: number;
  /** Направление на старт, градусы от севера. */
  bearing: number;
  /** До старта обратно по пройденному пути (от ближайшей точки пути), м. */
  alongPathM: number;
  /** Насколько вы сейчас в стороне от пройденного пути, м. */
  offPathM: number;
  /** Направление на ближайшую точку пути (куда вернуться на тропу), градусы; null — вы на пути. */
  toPathBearing: number | null;
}

/** «Возврат к старту»: сколько до старта по прямой и обратно по своему следу, куда идти. */
export function backtrack(segs: RouteSegments, current: Pick<GeoPoint, "lat" | "lon">): Backtrack | null {
  const path = segs.flat();
  if (path.length === 0) return null;
  const start = path[0]!;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < path.length; i++) {
    const d = haversineM(path[i]!, current);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const along = pathDistanceM(path.slice(0, best + 1));
  return {
    straightM: haversineM(current, start),
    bearing: bearingDeg(current, start),
    alongPathM: along + bestD,
    offPathM: bestD,
    toPathBearing: bestD > 25 ? bearingDeg(current, path[best]!) : null,
  };
}

/** Упрощение пути (Дуглас — Пекер) для хранения: точность `toleranceM`, концы сохраняются. */
export function simplifyPath(points: GeoPoint[], toleranceM = 3): GeoPoint[] {
  if (points.length < 3) return points.slice();
  const lat0 = rad(points[0]!.lat);
  const xy = points.map((p) => [rad(p.lon) * Math.cos(lat0) * R, rad(p.lat) * R] as const);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = xy[a]!;
    const [bx, by] = xy[b]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let idx = -1;
    let maxD = toleranceM;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i]!;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx >= 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

export interface Projected {
  x: number;
  y: number;
}

/**
 * Проекция координат на прямоугольник w×h (север сверху, масштаб одинаков по осям) — для схемы пути без карты.
 * Возвращает функцию проекции, чтобы так же рисовать отметки и текущее положение.
 */
export function fitProjection(points: Pick<GeoPoint, "lat" | "lon">[], w: number, h: number, pad = 16): (p: Pick<GeoPoint, "lat" | "lon">) => Projected {
  if (points.length === 0) return () => ({ x: w / 2, y: h / 2 });
  const lat0 = rad(points.reduce((s, p) => s + p.lat, 0) / points.length);
  const k = Math.cos(lat0);
  const xs = points.map((p) => p.lon * k);
  const ys = points.map((p) => p.lat);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  // Минимальный размер окна ~100 м, чтобы первые шаги не растягивались на весь экран.
  const minSpan = 100 / 111_320;
  const spanX = Math.max(maxX - minX, minSpan);
  const spanY = Math.max(maxY - minY, minSpan);
  const scale = Math.min((w - 2 * pad) / spanX, (h - 2 * pad) / spanY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return (p) => ({ x: w / 2 + (p.lon * k - cx) * scale, y: h / 2 - (p.lat - cy) * scale });
}
