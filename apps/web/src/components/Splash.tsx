import type { ReactNode } from "react";

/**
 * Заставка Fit AI: вертикальный постер бренда на весь экран, снизу — содержимое (спиннер или кнопки входа).
 * Такая же разметка стоит в index.html, чтобы заставка появлялась ещё до загрузки скриптов.
 */
export function Splash({ children, testId }: { children?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="fixed inset-0 z-[70] flex justify-center bg-bg">
      <div className="relative h-full w-full max-w-[560px] overflow-hidden">
        <img src="/brand/splash.webp" alt="" className="absolute inset-0 size-full object-cover object-top" draggable={false} />
        <div className="absolute inset-x-0 bottom-0 h-[45%] bg-linear-to-t from-[#070b10] via-[#070b10]/85 to-transparent" />
        <div className="pb-safe absolute inset-x-0 bottom-0 flex flex-col items-center px-6 pb-10 text-center text-white">{children}</div>
      </div>
    </div>
  );
}
