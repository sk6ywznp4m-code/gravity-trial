import { describe, expect, it } from "vitest";
import {
  backtrack,
  bearingDeg,
  compassPoint,
  elevationGainM,
  fitProjection,
  haversineM,
  judgePoint,
  kmMarkers,
  paceSecPerKm,
  simplifyPath,
  summarizeRoute,
  type GeoPoint,
} from "../src/route.js";

// ~111,2 м на 0,001° широты
const P = (lat: number, lon: number, t: number, alt: number | null = null, acc = 5): GeoPoint => ({ lat, lon, t: t * 1000, alt, acc });
/** Прямая на север: n точек с шагом stepDeg, 1 точка в 10 с. */
const north = (n: number, stepDeg = 0.001, lat0 = 55.75, lon0 = 37.6) => Array.from({ length: n }, (_, i) => P(lat0 + i * stepDeg, lon0, i * 10));

describe("маршрут: геометрия", () => {
  it("расстояние и направление", () => {
    expect(haversineM({ lat: 55.75, lon: 37.6 }, { lat: 55.76, lon: 37.6 })).toBeCloseTo(1112, -1);
    // Москва — Санкт-Петербург ≈ 634 км
    expect(haversineM({ lat: 55.7558, lon: 37.6173 }, { lat: 59.9343, lon: 30.3351 }) / 1000).toBeCloseTo(634, -1);
    expect(bearingDeg({ lat: 55, lon: 37 }, { lat: 56, lon: 37 })).toBeCloseTo(0, 0);
    expect(bearingDeg({ lat: 55, lon: 37 }, { lat: 55, lon: 38 })).toBeCloseTo(90, 0);
    expect(compassPoint(0)).toBe("N");
    expect(compassPoint(350)).toBe("N");
    expect(compassPoint(225)).toBe("SW");
  });

  it("отсев шумных точек", () => {
    const a = P(55.75, 37.6, 0);
    expect(judgePoint(null, a, "walk")).toBe("keep");
    expect(judgePoint(a, P(55.75001, 37.6, 5), "walk")).toBe("jitter"); // ~1 м
    expect(judgePoint(a, P(55.7501, 37.6, 10), "walk")).toBe("keep"); // 11 м за 10 с
    expect(judgePoint(a, P(55.76, 37.6, 10), "walk")).toBe("jump"); // 1,1 км за 10 с пешком
    expect(judgePoint(a, P(55.7505, 37.6, 10), "bike")).toBe("keep"); // 55 м за 10 с на велосипеде
    expect(judgePoint(a, P(55.7501, 37.6, 10, null, 80), "walk")).toBe("inaccurate");
    expect(judgePoint(a, P(55.7501, 37.6, 0), "walk")).toBe("stale");
  });

  it("набор высоты не считает дрожание GPS", () => {
    const pts = [100, 102, 99, 101, 100, 110, 108, 120, 115, 130].map((alt, i) => P(55.75, 37.6, i, alt));
    // 100→110 (+10), 110→120 (+10), 115→130 (+15)
    expect(elevationGainM(pts)).toBe(35);
    expect(elevationGainM([P(55, 37, 0, null), P(55, 37, 1, null)])).toBe(0);
  });

  it("километровые отметки и итоги, паузы не добавляют расстояния", () => {
    const seg1 = north(10); // ~1 км
    const seg2 = north(10, 0.001, 55.8); // далеко, но после паузы
    const marks = kmMarkers([seg1, seg2]);
    expect(marks.map((m) => m.km)).toEqual([1, 2]); // 2 × ~1 км
    expect(marks[0]!.lat).toBeGreaterThan(55.75);
    const s = summarizeRoute([seg1, seg2]);
    expect(s.distanceM).toBeCloseTo(2 * 9 * 111.2, -1);
    expect(s.movingS).toBe(180);
    expect(s.paceSecPerKm).toBeCloseTo(180 / (s.distanceM / 1000), 5);
    expect(paceSecPerKm(10, 100)).toBeNull();
  });

  it("возврат к старту: по прямой, по следу, в стороне от пути", () => {
    // Путь: 1 км на север, затем 1 км на восток
    const up = north(10);
    const k = Math.cos((55.759 * Math.PI) / 180);
    const east = Array.from({ length: 10 }, (_, i) => P(55.759, 37.6 + (i * 0.001) / k, 100 + i * 10));
    const segs = [[...up, ...east.slice(1)]];
    const end = east[east.length - 1]!;
    const b = backtrack(segs, end)!;
    expect(b.straightM).toBeCloseTo(Math.hypot(1000.8, 1000.8), -1);
    expect(compassPoint(b.bearing)).toBe("SW");
    expect(b.alongPathM).toBeCloseTo(2001, -1);
    expect(b.offPathM).toBeCloseTo(0, 5);
    expect(b.toPathBearing).toBeNull();
    // Ушли на 200 м южнее середины восточного отрезка — показываем, куда вернуться на след
    const off = backtrack(segs, { lat: 55.759 - 0.0018, lon: 37.6 + 0.005 / k })!;
    expect(off.offPathM).toBeGreaterThan(150);
    expect(compassPoint(off.toPathBearing!)).toBe("N");
    expect(backtrack([], end)).toBeNull();
  });

  it("упрощение пути сохраняет форму и концы", () => {
    const line = north(50, 0.0001); // прямая из 50 точек
    const s = simplifyPath(line, 3);
    expect(s).toHaveLength(2);
    expect(s[0]).toBe(line[0]);
    expect(s[1]).toBe(line[49]);
    const corner = [...north(5), P(55.754, 37.605, 60)];
    expect(simplifyPath(corner, 3)).toHaveLength(3);
  });

  it("проекция: север сверху, всё в рамке", () => {
    const pts = north(10);
    const proj = fitProjection(pts, 300, 200, 10);
    const a = proj(pts[0]!);
    const b = proj(pts[9]!);
    expect(b.y).toBeLessThan(a.y);
    for (const p of pts.map(proj)) {
      expect(p.x).toBeGreaterThanOrEqual(10);
      expect(p.x).toBeLessThanOrEqual(290);
      expect(p.y).toBeGreaterThanOrEqual(10 - 1e-9);
      expect(p.y).toBeLessThanOrEqual(190 + 1e-9);
    }
  });
});
