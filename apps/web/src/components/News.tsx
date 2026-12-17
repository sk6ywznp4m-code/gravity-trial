import type { NewsItemDto } from "@form/shared";
import { Newspaper, Play } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { timeAgo } from "../lib/format";
import { haptic, openExternal } from "../lib/telegram";
import { Button, Sheet, cx } from "./ui";

/** Картинка из ленты источника; без неё или при ошибке — нейтральная заглушка. Referer не передаётся. */
function NewsImage({ src, className, video }: { src: string | null; className?: string; video?: boolean }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className={cx("relative shrink-0 overflow-hidden bg-card-2", className)}>
      {src && !broken ? (
        <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-full object-cover" />
      ) : (
        <div className="grid size-full place-items-center text-ink-3">
          <Newspaper className="size-6" />
        </div>
      )}
      {video && (
        <div className="absolute inset-0 grid place-items-center bg-black/20">
          <span className="grid size-10 place-items-center rounded-full bg-black/60 text-white">
            <Play className="ml-0.5 size-5 fill-white" />
          </span>
        </div>
      )}
    </div>
  );
}

function Meta({ item }: { item: NewsItemDto }) {
  const { t } = useTranslation();
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-ink-3">
      <span className="font-medium text-ink-2">{item.source}</span>
      <span>· {timeAgo(item.publishedAt)}</span>
      <span>· {t(`news.topics.${item.topic}`)}</span>
      {item.lang === "en" && <span className="rounded bg-card-2 px-1 font-semibold">EN</span>}
    </div>
  );
}

/**
 * Карточка новости. Статья открывается на сайте источника, видео — во встроенном плеере YouTube
 * (загружается только после нажатия, через youtube-nocookie).
 */
export function NewsCard({ item, onPlay, compact }: { item: NewsItemDto; onPlay: (item: NewsItemDto) => void; compact?: boolean }) {
  const open = () => {
    haptic.tap();
    if (item.kind === "video" && item.videoId) onPlay(item);
    else openExternal(item.url);
  };
  const video = item.kind === "video" && !!item.videoId;
  if (compact) {
    return (
      <button type="button" onClick={open} className="flex w-full gap-3 py-2.5 text-left active:opacity-70" data-testid="news-item">
        <NewsImage src={item.imageUrl} video={video} className="h-16 w-24 rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="line-clamp-3 text-[14px] font-semibold leading-snug">{item.title}</div>
          <Meta item={item} />
        </div>
      </button>
    );
  }
  return (
    <button type="button" onClick={open} className="block w-full overflow-hidden rounded-[var(--radius-card)] bg-card text-left shadow-sm active:scale-[0.99]" data-testid="news-item">
      {(item.imageUrl || video) && <NewsImage src={item.imageUrl} video={video} className="aspect-[16/9] w-full" />}
      <div className="p-4">
        <div className="text-[16px] font-bold leading-snug">{item.title}</div>
        {item.summary && <p className="mt-1.5 line-clamp-3 text-[14px] leading-snug text-ink-2">{item.summary}</p>}
        <Meta item={item} />
      </div>
    </button>
  );
}

/** Плеер ролика: iframe youtube-nocookie появляется только при открытии шторки. */
export function VideoSheet({ item, onClose }: { item: NewsItemDto | null; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Sheet open={!!item} onClose={onClose} title={item?.source} testId="news-video">
      {item?.videoId && (
        <div className="space-y-3 pb-2">
          <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${item.videoId}?autoplay=1&playsinline=1&rel=0`}
              title={item.title}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="size-full"
            />
          </div>
          <div className="text-[15px] font-semibold leading-snug">{item.title}</div>
          <Button variant="secondary" className="w-full" onClick={() => openExternal(item.url)}>
            {t("news.openSource")}
          </Button>
        </div>
      )}
    </Sheet>
  );
}
