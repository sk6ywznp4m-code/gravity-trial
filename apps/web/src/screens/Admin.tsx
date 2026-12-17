import {
  ADMIN_PERIODS,
  ADMIN_USER_SORTS,
  AI_USAGE_KINDS,
  type AdminAiLimitsInput,
  type AdminOverviewDto,
  type AdminSettingsDto,
  type AdminUserDetailDto,
  type AdminUserRow,
  type AdminUsersDto,
  type AiUsageKind,
} from "@form/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Area, AreaChart, Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PageHeader, Screen } from "../components/Shell";
import { Badge, Button, Card, CenterSpinner, Chip, ErrorState, NumberInput, SectionTitle, Segmented, Sheet, TextInput, useToast } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { dateTime, fmt, formatDate, timeAgo } from "../lib/format";

/**
 * Админ-панель: статистика использования («как Google Analytics»), пользователи и управление.
 * Доступна только администраторам (сервер проверяет права на каждом запросе).
 */

type Tab = "overview" | "users" | "settings";

const tooltipStyle = { background: "var(--c-card-2)", border: "none", borderRadius: 12, color: "var(--c-ink)", fontSize: 12 };
const axisTick = { fill: "var(--c-ink-3)", fontSize: 10 };

function Kpi({ label, value, sub, testId }: { label: string; value: ReactNode; sub?: ReactNode; testId?: string }) {
  return (
    <Card className="!p-3.5" testId={testId}>
      <div className="text-[11px] font-medium text-ink-3">{label}</div>
      <div className="num mt-1 text-[24px] font-bold leading-none">{value}</div>
      {sub && <div className="mt-1 text-[11px] text-ink-3">{sub}</div>}
    </Card>
  );
}

function duration(sec: number | null | undefined, t: (k: string) => string): string {
  if (sec == null) return "—";
  if (sec < 60) return `${sec} ${t("admin.sec")}`;
  return `${fmt(sec / 60, 1)} ${t("admin.min")}`;
}

/** Одна величина по дням — одна диаграмма (без второй оси). */
function DayChart({ data, dataKey, kind, unit, testId }: { data: { label: string; v: number }[]; dataKey: "v"; kind: "area" | "bar"; unit: string; testId?: string }) {
  return (
    <div className="h-36" data-testid={testId}>
      <ResponsiveContainer width="100%" height="100%">
        {kind === "area" ? (
          <AreaChart data={data} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} minTickGap={20} />
            <YAxis hide allowDecimals={false} />
            <Tooltip cursor={{ stroke: "var(--c-ink-3)", strokeDasharray: "3 3" }} contentStyle={tooltipStyle} formatter={(v) => [`${fmt(Number(v), 1)} ${unit}`, ""]} />
            <Area type="monotone" dataKey={dataKey} stroke="var(--c-accent)" fill="var(--c-accent)" fillOpacity={0.14} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
          </AreaChart>
        ) : (
          <BarChart data={data} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} minTickGap={20} />
            <YAxis hide allowDecimals={false} />
            <Tooltip cursor={{ fill: "var(--c-card-2)" }} contentStyle={tooltipStyle} formatter={(v) => [`${fmt(Number(v), 1)} ${unit}`, ""]} />
            <Bar dataKey={dataKey} fill="var(--c-accent)" radius={[4, 4, 0, 0]} maxBarSize={18} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

/** Строка таблицы с тонкой полосой доли. */
function ShareRow({ label, value, share, testId }: { label: string; value: ReactNode; share: number; testId?: string }) {
  return (
    <li className="py-2" data-testid={testId}>
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="truncate text-ink">{label}</span>
        <span className="num shrink-0 text-ink-2">{value}</span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-card-2">
        <div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.max(2, Math.min(100, share * 100))}%` }} />
      </div>
    </li>
  );
}

function Overview() {
  const { t } = useTranslation();
  const [days, setDays] = useState<number>(30);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["admin", "overview", days],
    queryFn: () => api<AdminOverviewDto>(`/admin/overview?days=${days}`),
    placeholderData: keepPreviousData,
  });
  if (isLoading) return <CenterSpinner />;
  if (error || !data) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const o = data.totals;
  const series = (k: "activeUsers" | "activeMinutes" | "newUsers") => data.days.map((d) => ({ label: formatDate(d.date), v: d[k] }));
  const maxScreen = Math.max(0.1, ...data.screens.map((s) => s.minutes));
  const maxFeature = Math.max(1, ...data.features.map((f) => f.count));
  const maxPlatform = Math.max(1, ...data.platforms.map((p) => p.sessions));
  const pct = (r: { rate: number | null; eligible: number }) => (r.rate == null ? "—" : `${fmt(r.rate, 1)}%`);

  return (
    <div data-testid="admin-overview">
      <div className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4">
        {ADMIN_PERIODS.map((p) => (
          <Chip key={p} active={days === p} onClick={() => setDays(p)} testId={`admin-period-${p}`}>
            {t(`admin.periods.${p}`)}
          </Chip>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Kpi testId="kpi-users" label={t("admin.kpi.users")} value={fmt(o.users)} sub={t("admin.kpi.newUsers", { n: o.newUsers })} />
        <Kpi testId="kpi-dau" label={t("admin.kpi.dau")} value={fmt(o.dau)} sub={`${t("admin.kpi.wau")}: ${o.wau} · ${t("admin.kpi.mau")}: ${o.mau}`} />
        <Kpi label={t("admin.kpi.sessions")} value={fmt(o.sessions)} sub={`${t("admin.kpi.avgSession")}: ${duration(o.avgSessionSec, t)}`} />
        <Kpi testId="kpi-time" label={t("admin.kpi.perDay")} value={o.avgMinutesPerActiveDay == null ? "—" : `${fmt(o.avgMinutesPerActiveDay, 1)} ${t("admin.min")}`} sub={`Σ ${fmt(o.activeMinutes, 1)} ${t("admin.min")}`} />
      </div>
      <p className="mt-2 px-1 text-[11px] text-ink-3">
        {t("admin.kpi.onboarded", { n: o.onboarded })} · {t("admin.kpi.blocked", { n: o.blocked })}
      </p>
      {o.sessions === 0 && <p className="mt-2 rounded-2xl bg-card-2 p-3 text-[12px] text-ink-2">{t("admin.noData")}</p>}

      <SectionTitle>{t("admin.charts.active")}</SectionTitle>
      <Card>
        <DayChart testId="chart-active" data={series("activeUsers")} dataKey="v" kind="area" unit="" />
      </Card>
      <SectionTitle>{t("admin.charts.minutes")}</SectionTitle>
      <Card>
        <DayChart data={series("activeMinutes")} dataKey="v" kind="bar" unit={t("admin.min")} />
      </Card>
      <SectionTitle>{t("admin.charts.newUsers")}</SectionTitle>
      <Card>
        <DayChart data={series("newUsers")} dataKey="v" kind="bar" unit="" />
      </Card>

      <SectionTitle>{t("admin.retention")}</SectionTitle>
      <div className="grid grid-cols-3 gap-3" data-testid="admin-retention">
        <Kpi label="D1" value={pct(data.retention.d1)} sub={`${data.retention.d1.returned}/${data.retention.d1.eligible}`} />
        <Kpi label="D7" value={pct(data.retention.d7)} sub={`${data.retention.d7.returned}/${data.retention.d7.eligible}`} />
        <Kpi label="D30" value={pct(data.retention.d30)} sub={`${data.retention.d30.returned}/${data.retention.d30.eligible}`} />
      </div>
      <p className="mt-2 px-1 text-[11px] text-ink-3">{t("admin.retentionHint")}</p>

      <SectionTitle>{t("admin.screensTitle")}</SectionTitle>
      <Card className="!py-2">
        {data.screens.length === 0 ? (
          <p className="py-2 text-[13px] text-ink-3">—</p>
        ) : (
          <ul data-testid="admin-screens">
            {data.screens.slice(0, 12).map((s) => (
              <ShareRow
                key={s.screen}
                label={t(`admin.screens.${s.screen}`, { defaultValue: s.screen })}
                value={`${fmt(s.minutes, 1)} ${t("admin.min")} · ${s.views} ${t("admin.views")}`}
                share={s.minutes / maxScreen}
              />
            ))}
          </ul>
        )}
      </Card>

      <SectionTitle>{t("admin.featuresTitle")}</SectionTitle>
      <Card className="!py-2">
        <ul data-testid="admin-features">
          {data.features.map((f) => (
            <ShareRow key={f.key} label={t(`admin.features.${f.key}`, { defaultValue: f.key })} value={fmt(f.count)} share={f.count / maxFeature} />
          ))}
        </ul>
      </Card>

      <SectionTitle>{t("admin.aiTitle")}</SectionTitle>
      <Card className="!py-1">
        <ul>
          {data.ai.map((a) => (
            <li key={a.kind} className="flex items-baseline justify-between border-b border-line/60 py-2.5 text-[13px] last:border-0">
              <span>{t(`admin.aiKinds.${a.kind}`)}</span>
              <span className="num text-ink-2">
                {fmt(a.requests)} · {fmt(a.inputTokens + a.outputTokens)} {t("admin.tokens")}
              </span>
            </li>
          ))}
        </ul>
      </Card>

      {data.platforms.length > 0 && (
        <>
          <SectionTitle>{t("admin.platformsTitle")}</SectionTitle>
          <Card className="!py-2">
            <ul>
              {data.platforms.map((p) => (
                <ShareRow key={p.platform} label={p.platform} value={fmt(p.sessions)} share={p.sessions / maxPlatform} />
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}

function UserBadges({ u }: { u: AdminUserRow }) {
  const { t } = useTranslation();
  return (
    <>
      {u.isAdmin && <Badge tone="accent">{t("admin.badges.admin")}</Badge>}
      {u.blocked && <Badge tone="warn">{t("admin.badges.blocked")}</Badge>}
      {u.isDemo && <Badge>{t("admin.badges.demo")}</Badge>}
      {!u.onboarded && <Badge>{t("admin.badges.notOnboarded")}</Badge>}
    </>
  );
}

function UserSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const { data } = useQuery({ queryKey: ["admin", "user", id], queryFn: () => api<AdminUserDetailDto>(`/admin/users/${id}`), enabled: Boolean(id) });
  const act = useMutation({
    mutationFn: (v: { path: "block" | "role"; body: unknown }) => api<AdminUserDetailDto>(`/admin/users/${id}/${v.path}`, { method: "POST", body: v.body }),
    onSuccess: (d) => {
      qc.setQueryData(["admin", "user", id], d);
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
      toast(t("admin.user.done"));
    },
    onError: (e) => toast(e instanceof ApiError ? t(`admin.errors.${e.code}`, { defaultValue: e.message }) : t("common.error"), "error"),
  });
  const u = data?.user;
  const maxScreen = Math.max(0.1, ...(data?.screens.map((s) => s.minutes) ?? [1]));
  return (
    <Sheet open={id !== null} onClose={onClose} title={u?.name ?? t("admin.user.title")} testId="admin-user-sheet">
      {!data || !u ? (
        <CenterSpinner />
      ) : (
        <div>
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-3">
            {u.username && <span>@{u.username}</span>}
            {u.telegramId && <span className="num">ID {u.telegramId}</span>}
            <UserBadges u={u} />
          </div>
          <div className="mt-2 space-y-0.5 text-[12px] text-ink-3">
            <div>{t("admin.user.joined", { v: dateTime(u.createdAt, false) })}</div>
            <div>{u.lastSeenAt ? t("admin.lastSeen", { v: timeAgo(u.lastSeenAt) }) : t("admin.never")}</div>
            <div>{t("admin.user.tz", { v: u.timeZone })}</div>
            {u.goal && <div>{t("admin.user.goal", { v: t(`goals.${u.goal}`) })}</div>}
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            <Kpi label={t("admin.min")} value={fmt(u.activeMinutes, 1)} />
            <Kpi label={t("admin.kpi.sessions")} value={fmt(u.sessions)} />
            <Kpi label={t("admin.days")} value={fmt(u.activeDays)} />
          </div>

          <div className="mt-4 text-[13px] font-semibold">{t("admin.user.activity")}</div>
          <DayChart data={data.days.map((d) => ({ label: formatDate(d.date), v: d.minutes }))} dataKey="v" kind="bar" unit={t("admin.min")} testId="admin-user-chart" />

          {data.screens.length > 0 && (
            <>
              <div className="mt-3 text-[13px] font-semibold">{t("admin.screensTitle")}</div>
              <ul>
                {data.screens.slice(0, 8).map((s) => (
                  <ShareRow key={s.screen} label={t(`admin.screens.${s.screen}`, { defaultValue: s.screen })} value={`${fmt(s.minutes, 1)} ${t("admin.min")}`} share={s.minutes / maxScreen} />
                ))}
              </ul>
            </>
          )}

          <div className="mt-3 text-[13px] font-semibold">{t("admin.featuresTitle")}</div>
          <ul className="mt-1 grid grid-cols-2 gap-x-4 text-[12px]" data-testid="admin-user-features">
            {data.features.map((f) => (
              <li key={f.key} className="flex justify-between py-1">
                <span className="text-ink-3">{t(`admin.features.${f.key}`)}</span>
                <span className="num">{f.count}</span>
              </li>
            ))}
            {data.ai.map((a) => (
              <li key={a.kind} className="flex justify-between py-1">
                <span className="text-ink-3">{t(`admin.aiKinds.${a.kind}`)}</span>
                <span className="num">{a.requests}</span>
              </li>
            ))}
          </ul>

          <div className="mt-3 text-[13px] font-semibold">{t("admin.user.consents")}</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {data.consents.map((c) => (
              <Badge key={c.type} tone={c.granted ? "accent" : "muted"}>
                {c.granted ? "✓" : "✕"} {t(`admin.consentTypes.${c.type}`, { defaultValue: c.type })}
              </Badge>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-ink-3">{t("admin.user.privacy")}</p>

          <div className="mt-4 space-y-2">
            {u.blocked ? (
              <>
                {u.blockedReason && <p className="text-[12px] text-warn">{t("admin.user.blockedBecause", { v: u.blockedReason })}</p>}
                <Button block variant="secondary" loading={act.isPending} onClick={() => act.mutate({ path: "block", body: { blocked: false } })} data-testid="admin-unblock">
                  {t("admin.user.unblock")}
                </Button>
              </>
            ) : (
              !u.isAdmin && (
                <>
                  <TextInput placeholder={t("admin.user.blockReason")} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} data-testid="admin-block-reason" />
                  <Button block variant="danger" loading={act.isPending} onClick={() => act.mutate({ path: "block", body: { blocked: true, reason: reason || null } })} data-testid="admin-block">
                    {t("admin.user.block")}
                  </Button>
                </>
              )
            )}
            {u.adminByEnv ? (
              <p className="text-[11px] text-ink-3">{t("admin.user.byEnv")}</p>
            ) : (
              <Button
                block
                variant="secondary"
                loading={act.isPending}
                onClick={() => act.mutate({ path: "role", body: { role: u.isAdmin ? "user" : "admin" } })}
                data-testid="admin-role"
              >
                {u.isAdmin ? t("admin.user.removeAdmin") : t("admin.user.makeAdmin")}
              </Button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function Users() {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<(typeof ADMIN_USER_SORTS)[number]>("last_seen");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const id = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [text]);
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "users", q, sort, page],
    queryFn: () => api<AdminUsersDto>(`/admin/users?sort=${sort}&page=${page}${q ? `&q=${encodeURIComponent(q)}` : ""}`),
    placeholderData: keepPreviousData,
  });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <div data-testid="admin-users">
      <label className="flex h-12 items-center gap-2 rounded-2xl border border-line bg-card px-4 focus-within:border-accent">
        <Search className="size-4 text-ink-3" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t("admin.search")} className="w-full bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-3" data-testid="admin-search" />
      </label>
      <Segmented
        className="mt-3"
        value={sort}
        onChange={(v) => {
          setSort(v);
          setPage(1);
        }}
        options={ADMIN_USER_SORTS.map((s) => ({ value: s, label: t(`admin.sort.${s}`) }))}
      />
      {isLoading || !data ? (
        <CenterSpinner />
      ) : (
        <>
          <p className="mt-3 px-1 text-[12px] text-ink-3">{t("admin.total", { n: data.total })}</p>
          <Card className="mt-2 !p-0">
            <ul>
              {data.items.map((u) => (
                <li key={u.id}>
                  <button onClick={() => setOpen(u.id)} className="w-full border-b border-line/60 px-4 py-3 text-left last:border-0" data-testid="admin-user-row">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-medium">{u.name}</span>
                      <UserBadges u={u} />
                    </div>
                    <div className="mt-0.5 flex justify-between gap-2 text-[12px] text-ink-3">
                      <span className="truncate">
                        {u.username ? `@${u.username} · ` : ""}
                        {u.lastSeenAt ? t("admin.lastSeen", { v: timeAgo(u.lastSeenAt) }) : t("admin.never")}
                      </span>
                      <span className="num shrink-0">{t("admin.rowStats", { min: fmt(u.activeMinutes, 1), days: u.activeDays, sessions: u.sessions })}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {pages > 1 && (
            <div className="mt-3 flex items-center justify-between">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                {t("admin.prev")}
              </Button>
              <span className="num text-[13px] text-ink-3">
                {page}/{pages}
              </span>
              <Button variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                {t("admin.next")}
              </Button>
            </div>
          )}
        </>
      )}
      <UserSheet id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function Manage() {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin", "settings"], queryFn: () => api<AdminSettingsDto>("/admin/settings") });
  const [draft, setDraft] = useState<AdminAiLimitsInput | null>(null);
  useEffect(() => {
    if (data && !draft) setDraft(Object.fromEntries(AI_USAGE_KINDS.map((k) => [k, data.aiLimits[k].override])) as AdminAiLimitsInput);
  }, [data, draft]);
  const save = useMutation({
    mutationFn: (v: AdminAiLimitsInput) => api<AdminSettingsDto>("/admin/settings/ai-limits", { method: "PUT", body: v }),
    onSuccess: (d) => {
      qc.setQueryData(["admin", "settings"], d);
      void qc.invalidateQueries({ queryKey: ["ai-status"] });
      toast(t("admin.limits.saved"));
    },
    onError: () => toast(t("common.error"), "error"),
  });
  if (!data || !draft) return <CenterSpinner />;
  return (
    <div data-testid="admin-manage">
      <Card>
        <div className="text-[15px] font-semibold">{t("admin.limits.title")}</div>
        <p className="mt-1 text-[12px] text-ink-3">{t("admin.limits.hint")}</p>
        <div className="mt-3 space-y-3">
          {AI_USAGE_KINDS.map((k: AiUsageKind) => (
            <NumberInput
              key={k}
              label={t(`admin.aiKinds.${k}`)}
              hint={t("admin.limits.env", { v: data.aiLimits[k].env })}
              value={draft[k]}
              onChange={(v) => setDraft({ ...draft, [k]: v == null ? null : Math.round(v) })}
              placeholder={String(data.aiLimits[k].env)}
              min={0}
              max={1000}
              testId={`admin-limit-${k}`}
            />
          ))}
        </div>
        <Button block className="mt-4" loading={save.isPending} onClick={() => save.mutate(draft)} data-testid="admin-limits-save">
          {t("admin.limits.save")}
        </Button>
      </Card>
    </div>
  );
}

export function AdminScreen() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("overview");
  return (
    <Screen testId="admin-screen">
      <PageHeader title={t("admin.title")} />
      <Segmented
        className="mb-4"
        value={tab}
        onChange={setTab}
        options={(["overview", "users", "settings"] as Tab[]).map((x) => ({ value: x, label: t(`admin.tabs.${x}`) }))}
      />
      {tab === "overview" && <Overview />}
      {tab === "users" && <Users />}
      {tab === "settings" && <Manage />}
    </Screen>
  );
}
