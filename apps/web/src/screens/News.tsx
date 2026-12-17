import { NEWS_FILTERS, type NewsFilter, type NewsItemDto } from "@form/shared";
import { Newspaper } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { NewsCard, VideoSheet } from "../components/News";
import { PageHeader, Screen } from "../components/Shell";
import { Button, Card, CenterSpinner, Chip, ErrorState, SectionTitle, Toggle } from "../components/ui";
import { useNews } from "../lib/queries";

const LS_TOPIC = "fitai.news.topic";
const LS_OWN = "fitai.news.ownLanguage";

function readTopic(): NewsFilter {
  const v = localStorage.getItem(LS_TOPIC);
  return (NEWS_FILTERS as readonly string[]).includes(v ?? "") ? (v as NewsFilter) : "all";
}

/** Лента новостей спорта и науки о теле: фильтр по видам спорта, статьи и видео из открытых источников. */
export function NewsScreen() {
  const { t } = useTranslation();
  const [topic, setTopicState] = useState<NewsFilter>(readTopic);
  const [own, setOwnState] = useState(() => localStorage.getItem(LS_OWN) === "1");
  const [playing, setPlaying] = useState<NewsItemDto | null>(null);
  const q = useNews(topic, own);

  const setTopic = (v: NewsFilter) => {
    setTopicState(v);
    localStorage.setItem(LS_TOPIC, v);
  };
  const setOwn = (v: boolean) => {
    setOwnState(v);
    localStorage.setItem(LS_OWN, v ? "1" : "0");
  };
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Screen testId="news-screen">
      <PageHeader title={t("news.title")} />
      <p className="-mt-2 mb-3 px-1 text-[13px] text-ink-3">{t("news.subtitle")}</p>
      <div className="-mx-4 mb-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" data-testid="news-topics">
        {NEWS_FILTERS.map((f) => (
          <Chip key={f} active={f === topic} onClick={() => setTopic(f)} testId={`news-topic-${f}`}>
            {f === "all" ? t("news.all") : t(`news.topics.${f}`)}
          </Chip>
        ))}
      </div>
      <Card className="mb-3 !py-0">
        <Toggle checked={own} onChange={setOwn} label={t("news.ownLanguage")} testId="news-own-language" />
      </Card>

      {q.isLoading ? (
        <CenterSpinner />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 py-8 text-center" testId="news-empty">
          <Newspaper className="size-8 text-ink-3" />
          <div className="text-[15px] font-semibold">{t("news.empty")}</div>
          <p className="text-[13px] text-ink-3">{t("news.emptyHint")}</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((n) => (
            <NewsCard key={n.id} item={n} onPlay={setPlaying} />
          ))}
          {q.hasNextPage && (
            <Button variant="secondary" block loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} data-testid="news-more">
              {t("news.more")}
            </Button>
          )}
        </div>
      )}
      <p className="mt-4 px-1 text-[11px] leading-snug text-ink-3">{t("news.disclaimer")}</p>
      <VideoSheet item={playing} onClose={() => setPlaying(null)} />
    </Screen>
  );
}

/** Блок «Новости» на главной: три свежие новости и переход ко всей ленте. */
export function HomeNews({ onOpenAll }: { onOpenAll: () => void }) {
  const { t } = useTranslation();
  const [playing, setPlaying] = useState<NewsItemDto | null>(null);
  const q = useNews("all", false, 3);
  const items = q.data?.pages[0]?.items ?? [];
  if (q.isLoading || q.error || items.length === 0) return null;
  return (
    <>
      <SectionTitle
        action={
          <button onClick={onOpenAll} className="text-[14px] font-semibold text-accent" data-testid="home-news-all">
            {t("news.all")}
          </button>
        }
      >
        {t("news.title")}
      </SectionTitle>
      <Card className="!py-1" testId="home-news">
        <div className="divide-y divide-line/60">
          {items.map((n) => (
            <NewsCard key={n.id} item={n} onPlay={setPlaying} compact />
          ))}
        </div>
      </Card>
      <VideoSheet item={playing} onClose={() => setPlaying(null)} />
    </>
  );
}
