import {
  ROUTE_ACTIVITIES,
  backtrack,
  compassPoint,
  fitProjection,
  kmMarkers,
  summarizeRoute,
  type GeoPoint,
  type RouteActivity,
  type RouteSegments,
  type RouteSummary,
} from "@form/shared";
import { Compass, Flag, MapPin, Navigation, Pause, Play, Square, Trash2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { PageHeader, Screen } from "../components/Shell";
import { Button, Card, Segmented, cx, useToast } from "../components/ui";
import { dateTime, fmt } from "../lib/format";
import { deleteSavedRoute, elapsedS, loadRouteHistory, useRouteRecorder, type GeoError, type SavedRoute } from "../lib/route-recorder";
import { haptic } from "../lib/telegram";

const W = 320;
const H = 220;

export function formatDuration(s: number): string {
  const t = Math.max(0, Math.round(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

const formatPace = (secPerKm: number | null) => (secPerKm == null || !Number.isFinite(secPerKm) ? "—" : formatDuration(secPerKm));
const km = (m: number) => fmt(m / 1000, m < 10_000 ? 2 : 1);

/** Схема пути без карты: север сверху, старт, километровые отметки, текущее положение и линия «к старту». */
function RouteMap({ segments, position, showBack }: { segments: RouteSegments; position: GeoPoint | null; showBack?: boolean }) {
  const { t } = useTranslation();
  const all = segments.flat();
  const proj = useMemo(() => fitProjection(position ? [...all, position] : all, W, H, 22), [all, position]);
  const marks = useMemo(() => kmMarkers(segments), [segments]);
  const start = all[0];
  const pos = position ? proj(position) : null;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-2xl bg-card-2" role="img" aria-label={t("route.mapLabel")} data-testid="route-map">
      <defs>
        <pattern id="route-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M20 0H0V20" fill="none" stroke="currentColor" strokeOpacity="0.06" />
        </pattern>
      </defs>
      <rect width={W} height={H} fill="url(#route-grid)" className="text-ink" />
      <g className="text-ink-3" fontSize="10" fontWeight="700" fill="currentColor">
        <path d={`M${W - 16} 22 l-5 10 h10 z`} />
        <text x={W - 16} y="44" textAnchor="middle">
          {t("route.northShort")}
        </text>
      </g>
      {showBack && pos && start && (
        <line x1={pos.x} y1={pos.y} x2={proj(start).x} y2={proj(start).y} stroke="var(--c-accent, #22d3ee)" strokeWidth="2" strokeDasharray="5 5" opacity="0.8" />
      )}
      {segments.map((seg, i) =>
        seg.length > 1 ? (
          <polyline
            key={i}
            points={seg.map((p) => `${proj(p).x.toFixed(1)},${proj(p).y.toFixed(1)}`).join(" ")}
            fill="none"
            stroke="var(--c-accent, #22d3ee)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null,
      )}
      {marks.map((m) => {
        const p = proj(m);
        return (
          <g key={m.km} data-testid="route-km-marker">
            <circle cx={p.x} cy={p.y} r="8" fill="white" stroke="var(--c-accent, #22d3ee)" strokeWidth="2" />
            <text x={p.x} y={p.y + 3.5} textAnchor="middle" fontSize="9" fontWeight="700" fill="#0f172a">
              {m.km}
            </text>
          </g>
        );
      })}
      {start && (
        <g>
          <circle cx={proj(start).x} cy={proj(start).y} r="7" fill="#22c55e" stroke="white" strokeWidth="2" />
          <text
            x={proj(start).x > W - 60 ? proj(start).x - 11 : proj(start).x + 11}
            y={proj(start).y + 3.5}
            textAnchor={proj(start).x > W - 60 ? "end" : "start"}
            fontSize="10" fontWeight="700" fill="#22c55e">
            {t("route.startShort")}
          </text>
        </g>
      )}
      {pos && (
        <g>
          <circle cx={pos.x} cy={pos.y} r="11" fill="#f97316" opacity="0.25" className="animate-pulse" />
          <circle cx={pos.x} cy={pos.y} r="6" fill="#f97316" stroke="white" strokeWidth="2" />
        </g>
      )}
    </svg>
  );
}

function Stat({ label, value, unit, testId }: { label: string; value: string; unit?: string; testId?: string }) {
  return (
    <div className="rounded-2xl bg-card-2 px-3 py-2.5" data-testid={testId}>
      <div className="text-[11px] font-medium text-ink-3">{label}</div>
      <div className="num mt-0.5 text-[22px] font-bold leading-none">
        {value}
        {unit && <span className="ml-1 text-[12px] font-medium text-ink-3">{unit}</span>}
      </div>
    </div>
  );
}

function SummaryStats({ s, activity }: { s: RouteSummary; activity: RouteActivity }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-2 gap-2">
      <Stat label={t("route.distance")} value={km(s.distanceM)} unit={t("route.km")} testId="route-distance" />
      <Stat label={t("route.time")} value={formatDuration(s.movingS)} testId="route-time" />
      {activity === "bike" ? (
        <Stat label={t("route.speed")} value={s.avgSpeedKmh == null ? "—" : fmt(s.avgSpeedKmh, 1)} unit={t("route.kmh")} />
      ) : (
        <Stat label={t("route.pace")} value={formatPace(s.paceSecPerKm)} unit={t("route.perKm")} />
      )}
      <Stat label={t("route.climb")} value={fmt(s.elevationGainM)} unit={t("route.m")} testId="route-climb" />
    </div>
  );
}

/** Направление экрана устройства по компасу (если пользователь включил). */
function useHeading(enabled: boolean): number | null {
  const [heading, setHeading] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const onIos = (e: DeviceOrientationEvent & { webkitCompassHeading?: number }) => {
      if (typeof e.webkitCompassHeading === "number") setHeading(e.webkitCompassHeading);
    };
    const onAbs = (e: DeviceOrientationEvent) => {
      if (e.absolute && typeof e.alpha === "number") setHeading((360 - e.alpha) % 360);
    };
    window.addEventListener("deviceorientation", onIos as EventListener);
    window.addEventListener("deviceorientationabsolute", onAbs as EventListener);
    return () => {
      window.removeEventListener("deviceorientation", onIos as EventListener);
      window.removeEventListener("deviceorientationabsolute", onAbs as EventListener);
    };
  }, [enabled]);
  return heading;
}

function BacktrackPanel({ segments, position }: { segments: RouteSegments; position: GeoPoint | null }) {
  const { t } = useTranslation();
  const [compassOn, setCompassOn] = useState(false);
  const heading = useHeading(compassOn);
  const b = position ? backtrack(segments, position) : null;

  const enableCompass = async () => {
    const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    try {
      if (DOE?.requestPermission && (await DOE.requestPermission()) !== "granted") return;
      setCompassOn(true);
    } catch {
      /* компас недоступен — остаётся стрелка относительно севера */
    }
  };

  if (!b) return <p className="text-[13px] text-ink-3">{t("route.waitingGps")}</p>;
  const rotation = heading == null ? b.bearing : b.bearing - heading;
  return (
    <div className="flex items-center gap-4" data-testid="route-backtrack">
      <div className="grid size-24 shrink-0 place-items-center rounded-full bg-card-2">
        <Navigation className="size-12 text-accent transition-transform duration-300" style={{ transform: `rotate(${rotation - 45}deg)` }} />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="text-[13px] text-ink-3">{t("route.toStartStraight")}</div>
        <div className="num text-[26px] font-bold leading-none" data-testid="route-back-straight">
          {b.straightM < 1000 ? `${fmt(b.straightM)} ${t("route.m")}` : `${km(b.straightM)} ${t("route.km")}`}
        </div>
        <div className="text-[13px] text-ink-2">
          {t(`route.dir.${compassPoint(b.bearing)}`)} · {t("route.alongPath", { v: km(b.alongPathM) })}
        </div>
        {b.toPathBearing != null && (
          <div className="text-[12px] text-warn">{t("route.offPath", { m: fmt(b.offPathM), dir: t(`route.dir.${compassPoint(b.toPathBearing)}`) })}</div>
        )}
        <button type="button" onClick={() => void enableCompass()} className="flex items-center gap-1 text-[12px] font-semibold text-accent">
          <Compass className="size-3.5" />
          {heading == null ? t(compassOn ? "route.compassWaiting" : "route.compassOn") : t("route.compassActive")}
        </button>
      </div>
    </div>
  );
}

function GpsStatus({ error, position }: { error: GeoError | null; position: GeoPoint | null }) {
  const { t } = useTranslation();
  if (error) return <p className="rounded-2xl bg-warn/10 p-3 text-[13px] text-warn" data-testid="route-gps-error">{t(`route.gpsError.${error}`)}</p>;
  if (!position) return <p className="text-[12px] text-ink-3">{t("route.waitingGps")}</p>;
  return <p className="text-[12px] text-ink-3">{t("route.accuracy", { m: fmt(position.acc ?? 0) })}</p>;
}

function Splits({ segments, startedAt }: { segments: RouteSegments; startedAt: number }) {
  const { t } = useTranslation();
  const marks = kmMarkers(segments);
  if (!marks.length) return null;
  const first = segments.flat()[0]?.t ?? startedAt;
  return (
    <div className="mt-3">
      <div className="mb-1 text-[13px] font-semibold">{t("route.splits")}</div>
      <div className="divide-y divide-line/60 rounded-2xl bg-card-2 px-3">
        {marks.map((m, i) => (
          <div key={m.km} className="num flex justify-between py-2 text-[14px]">
            <span className="text-ink-2">{t("route.kmN", { n: m.km })}</span>
            <span className="font-semibold">{formatDuration((m.t - (i ? marks[i - 1]!.t : first)) / 1000)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SavedRouteView({ route, onClose, onDelete }: { route: SavedRoute; onClose: () => void; onDelete: () => void }) {
  const { t } = useTranslation();
  return (
    <Card testId="route-summary">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <div className="text-[16px] font-bold">{t(`route.activities.${route.activity}`)}</div>
          <div className="text-[12px] text-ink-3">{dateTime(route.startedAt)}</div>
        </div>
        <Flag className="size-5 text-accent" />
      </div>
      <RouteMap segments={route.segments} position={null} />
      <div className="mt-3">
        <SummaryStats s={route.summary} activity={route.activity} />
      </div>
      <Splits segments={route.segments} startedAt={route.startedAt} />
      <div className="mt-4 flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={onClose} data-testid="route-summary-close">
          {t("common.done")}
        </Button>
        <Button variant="danger" onClick={onDelete} aria-label={t("route.delete")}>
          <Trash2 className="size-4" />
        </Button>
      </div>
    </Card>
  );
}

/** Запись маршрута и «возврат к старту» (этап 4д). Всё хранится только на этом устройстве. */
export function RouteScreen() {
  const { t } = useTranslation();
  const toast = useToast();
  const r = useRouteRecorder();
  const [activity, setActivity] = useState<RouteActivity>("walk");
  const [showBack, setShowBack] = useState(false);
  const [viewing, setViewing] = useState<SavedRoute | null>(null);
  const [history, setHistory] = useState<SavedRoute[]>(loadRouteHistory);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [, tick] = useState(0);

  const recording = r.rec?.status === "recording";
  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [recording]);

  const live = useMemo(() => (r.rec ? summarizeRoute(r.rec.segments) : null), [r.rec]);

  const finish = () => {
    haptic.success();
    const saved = r.finish();
    setConfirmFinish(false);
    setShowBack(false);
    setHistory(loadRouteHistory());
    if (saved && saved.summary.points >= 2) setViewing(saved);
    else toast(t("route.tooShort"), "error");
  };

  return (
    <Screen testId="route-screen">
      <PageHeader title={t("route.title")} />

      {r.rec ? (
        <>
          <Card className="space-y-3">
            <RouteMap segments={r.rec.segments} position={r.position} showBack={showBack} />
            <GpsStatus error={r.error} position={r.position} />
            <div className="grid grid-cols-2 gap-2">
              <Stat label={t("route.distance")} value={km(live!.distanceM)} unit={t("route.km")} testId="route-distance" />
              <Stat label={t("route.time")} value={formatDuration(elapsedS(r.rec))} testId="route-time" />
              {r.rec.activity === "bike" ? (
                <Stat label={t("route.speed")} value={live!.distanceM >= 50 && elapsedS(r.rec) >= 10 ? fmt(live!.distanceM / 1000 / (elapsedS(r.rec) / 3600), 1) : "—"} unit={t("route.kmh")} />
              ) : (
                <Stat label={t("route.pace")} value={formatPace(live!.distanceM >= 50 ? elapsedS(r.rec) / (live!.distanceM / 1000) : null)} unit={t("route.perKm")} />
              )}
              <Stat label={t("route.climb")} value={fmt(live!.elevationGainM)} unit={t("route.m")} testId="route-climb" />
            </div>
            <div className="flex gap-2">
              {recording ? (
                <Button variant="secondary" className="flex-1" onClick={r.pause} data-testid="route-pause">
                  <Pause className="size-4" />
                  {t("route.pause")}
                </Button>
              ) : (
                <Button className="flex-1" onClick={r.resume} data-testid="route-resume">
                  <Play className="size-4" />
                  {t("route.resume")}
                </Button>
              )}
              <Button variant="danger" onClick={() => setConfirmFinish(true)} data-testid="route-finish">
                <Square className="size-4" />
                {t("route.finish")}
              </Button>
            </div>
            {confirmFinish && (
              <div className="rounded-2xl bg-card-2 p-3" data-testid="route-finish-confirm">
                <p className="text-[14px]">{t("route.finishQuestion")}</p>
                <div className="mt-2 flex gap-2">
                  <Button className="flex-1" onClick={finish} data-testid="route-finish-save">
                    {t("route.save")}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      r.discard();
                      setConfirmFinish(false);
                    }}
                  >
                    {t("route.discard")}
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmFinish(false)}>
                    {t("common.cancel")}
                  </Button>
                </div>
              </div>
            )}
          </Card>

          <Card className="mt-3">
            <button type="button" onClick={() => setShowBack((v) => !v)} className="flex w-full items-center justify-between" data-testid="route-back-toggle">
              <span className="flex items-center gap-2 text-[15px] font-semibold">
                <Undo2 className="size-5 text-accent" />
                {t("route.backToStart")}
              </span>
              <span className="text-[13px] text-accent">{showBack ? t("route.hide") : t("route.show")}</span>
            </button>
            {showBack && (
              <div className="mt-3">
                <BacktrackPanel segments={r.rec.segments} position={r.position} />
              </div>
            )}
          </Card>
          <p className="mt-3 px-1 text-[12px] leading-snug text-ink-3">{t("route.keepOpen")}</p>
        </>
      ) : viewing ? (
        <SavedRouteView
          route={viewing}
          onClose={() => setViewing(null)}
          onDelete={() => {
            setHistory(deleteSavedRoute(viewing.id));
            setViewing(null);
          }}
        />
      ) : (
        <>
          <Card className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-accent/15">
                <MapPin className="size-6 text-accent" />
              </div>
              <p className="text-[14px] leading-snug text-ink-2">{t("route.intro")}</p>
            </div>
            <Segmented<RouteActivity> value={activity} onChange={setActivity} options={ROUTE_ACTIVITIES.map((a) => ({ value: a, label: t(`route.activities.${a}`) }))} />
            <Button block onClick={() => r.start(activity)} data-testid="route-start">
              <Play className="size-4" />
              {t("route.start")}
            </Button>
            <p className="text-[12px] leading-snug text-ink-3">{t("route.privacy")}</p>
          </Card>

          {history.length > 0 && (
            <>
              <h2 className="mb-2 mt-6 px-1 text-[17px] font-bold">{t("route.history")}</h2>
              <Card className="!py-1" testId="route-history">
                <div className="divide-y divide-line/60">
                  {history.map((h) => (
                    <button key={h.id} type="button" onClick={() => setViewing(h)} className="flex w-full items-center justify-between py-3 text-left" data-testid="route-history-item">
                      <div>
                        <div className="text-[15px] font-semibold">{t(`route.activities.${h.activity}`)}</div>
                        <div className="text-[12px] text-ink-3">{dateTime(h.startedAt, false)}</div>
                      </div>
                      <div className={cx("num text-right")}>
                        <div className="text-[15px] font-bold">
                          {km(h.summary.distanceM)} {t("route.km")}
                        </div>
                        <div className="text-[12px] text-ink-3">{formatDuration(h.summary.movingS)}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </Card>
            </>
          )}
        </>
      )}
    </Screen>
  );
}
