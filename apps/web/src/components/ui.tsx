import { AnimatePresence, motion } from "motion/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { Loader2, X } from "lucide-react";
import { haptic } from "../lib/telegram";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Card({ className, children, onClick, testId }: { className?: string; children: ReactNode; onClick?: () => void; testId?: string }) {
  const Comp = onClick ? motion.button : motion.div;
  return (
    <Comp
      data-testid={testId}
      onClick={onClick}
      whileTap={onClick ? { scale: 0.985 } : undefined}
      className={cx("block w-full rounded-[var(--radius-card)] bg-card p-4 text-left", className)}
    >
      {children}
    </Comp>
  );
}

type BtnVariant = "primary" | "secondary" | "ghost" | "danger";
export function Button({
  variant = "primary",
  loading,
  className,
  children,
  block,
  onClick,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; loading?: boolean; block?: boolean }) {
  const styles: Record<BtnVariant, string> = {
    primary: "bg-accent text-accent-ink",
    secondary: "bg-card-2 text-ink",
    ghost: "bg-transparent text-ink-2",
    danger: "bg-danger/15 text-danger",
  };
  return (
    <button
      {...rest}
      onClick={(e) => {
        haptic.tap();
        onClick?.(e);
      }}
      disabled={rest.disabled || loading}
      className={cx(
        "inline-flex h-12 items-center justify-center gap-2 rounded-2xl px-5 text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-40",
        styles[variant],
        block && "w-full",
        className,
      )}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function IconButton({ className, children, label, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      aria-label={label}
      title={label}
      {...rest}
      className={cx("grid size-10 place-items-center rounded-full bg-card text-ink transition active:scale-95", className)}
    >
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("size-6 animate-spin text-ink-3", className)} />;
}

export function CenterSpinner() {
  return (
    <div className="grid min-h-[40vh] place-items-center">
      <Spinner />
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cx("relative flex rounded-2xl bg-card-2 p-1", className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === value}
          onClick={() => {
            haptic.select();
            onChange(o.value);
          }}
          className={cx("relative z-10 h-9 flex-1 rounded-xl px-2 text-[13px] font-medium transition", o.value === value ? "text-ink" : "text-ink-3")}
        >
          {o.value === value && (
            <motion.span layoutId={`seg-${id}`} className="absolute inset-0 -z-10 rounded-xl bg-card shadow-sm" transition={{ type: "spring", stiffness: 500, damping: 40 }} />
          )}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({ active, children, onClick, testId }: { active?: boolean; children: ReactNode; onClick?: () => void; testId?: string }) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={active}
      onClick={() => {
        haptic.select();
        onClick?.();
      }}
      className={cx(
        "h-10 shrink-0 whitespace-nowrap rounded-full border px-4 text-[14px] font-medium transition active:scale-95",
        active ? "border-accent bg-accent text-accent-ink" : "border-line bg-card text-ink-2",
      )}
    >
      {children}
    </button>
  );
}

export function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-2">
      <span className="text-[13px] font-medium text-ink-2">{children}</span>
      {hint && <span className="text-[12px] text-ink-3">{hint}</span>}
    </div>
  );
}

export function TextInput({ label, hint, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string }) {
  return (
    <label className={cx("block", className)}>
      {label && <Label hint={hint}>{label}</Label>}
      <input
        {...rest}
        className="h-12 w-full rounded-2xl border border-line bg-card px-4 text-[16px] text-ink outline-none placeholder:text-ink-3 focus:border-accent"
      />
    </label>
  );
}

/** Числовое поле: хранит строку, отдаёт number | null. Поддерживает десятичную запятую. */
export function NumberInput({
  label,
  hint,
  value,
  onChange,
  unit,
  min,
  max,
  step = 1,
  placeholder,
  testId,
  className,
}: {
  label?: string;
  hint?: string;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  testId?: string;
  className?: string;
}) {
  const [text, setText] = useState(value == null ? "" : String(value));
  useEffect(() => {
    const parsed = Number(text.replace(",", "."));
    if (value == null && text !== "") {
      if (!Number.isFinite(parsed) || text.trim() === "") return;
      setText("");
    } else if (value != null && parsed !== value) setText(String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const invalid = value != null && ((min != null && value < min) || (max != null && value > max));
  return (
    <label className={cx("block", className)}>
      {label && <Label hint={hint}>{label}</Label>}
      <div className={cx("flex h-12 items-center rounded-2xl border bg-card px-4", invalid ? "border-danger" : "border-line focus-within:border-accent")}>
        <input
          data-testid={testId}
          inputMode={step < 1 ? "decimal" : "numeric"}
          value={text}
          placeholder={placeholder}
          onChange={(e) => {
            const t = e.target.value.replace(/[^\d.,]/g, "");
            setText(t);
            const n = Number(t.replace(",", "."));
            onChange(t === "" || !Number.isFinite(n) ? null : n);
          }}
          className="num w-full bg-transparent text-[17px] font-semibold text-ink outline-none placeholder:font-normal placeholder:text-ink-3"
        />
        {unit && <span className="ml-2 text-[14px] text-ink-3">{unit}</span>}
      </div>
    </label>
  );
}

export function Toggle({ checked, onChange, label, testId }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      onClick={() => {
        haptic.select();
        onChange(!checked);
      }}
      className="flex w-full items-center justify-between gap-4 py-3 text-left"
    >
      <span className="text-[15px] text-ink">{label}</span>
      <span className={cx("relative h-7 w-12 shrink-0 rounded-full transition", checked ? "bg-accent" : "bg-card-2")}>
        <span className={cx("absolute top-1 size-5 rounded-full bg-white shadow transition-all", checked ? "left-6" : "left-1")} />
      </span>
    </button>
  );
}

export function Checkbox({ checked, onChange, children, testId }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      data-testid={testId}
      onClick={() => {
        haptic.select();
        onChange(!checked);
      }}
      className="flex w-full items-start gap-3 rounded-2xl bg-card p-4 text-left"
    >
      <span className={cx("mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg border-2 transition", checked ? "border-accent bg-accent" : "border-line")}>
        {checked && (
          <svg viewBox="0 0 16 16" className="size-4 text-accent-ink">
            <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
      <span className="text-[15px] leading-snug text-ink">{children}</span>
    </button>
  );
}

/** Нижняя шторка в стиле нативных приложений. */
export function Sheet({ open, onClose, title, children, testId }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; testId?: string }) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center" initial={{ opacity: 1 }} exit={{ opacity: 1 }}>
          <motion.div
            className="absolute inset-0 bg-black/60"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            data-testid={testId}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 40 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.5 }}
            onDragEnd={(_e, info) => info.offset.y > 120 && onClose()}
            className="pb-safe relative flex max-h-[92vh] w-full max-w-[560px] flex-col rounded-t-[28px] bg-bg"
          >
            <div className="flex items-center justify-between px-5 pt-3">
              <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-line" />
            </div>
            <div className="flex items-center justify-between gap-3 px-5 pb-3">
              <h2 className="text-[20px] font-bold tracking-tight">{title}</h2>
              <IconButton label="close" onClick={onClose} className="size-9 bg-card-2">
                <X className="size-4" />
              </IconButton>
            </div>
            <div className="no-scrollbar overflow-y-auto px-5 pb-4" onPointerDownCapture={(e) => e.stopPropagation()}>
              {children}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ───── Toasts ─────
type Toast = { id: number; text: string; tone: "ok" | "error" };
const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    const id = Date.now() + Math.random();
    if (tone === "error") haptic.error();
    else haptic.success();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 pt-safe">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              role="status"
              initial={{ y: -30, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -30, opacity: 0 }}
              className={cx(
                "rounded-full px-5 py-2.5 text-[14px] font-semibold shadow-lg",
                t.tone === "ok" ? "bg-accent text-accent-ink" : "bg-danger text-white",
              )}
            >
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-7 flex items-center justify-between px-1">
      <h2 className="text-[18px] font-bold tracking-tight">{children}</h2>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <Card className="text-center">
      <p className="text-[15px] text-ink-2">{msg}</p>
      {onRetry && (
        <Button variant="secondary" className="mt-3" onClick={onRetry}>
          ↻
        </Button>
      )}
    </Card>
  );
}

export function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "accent" | "warn" }) {
  const s = { muted: "bg-card-2 text-ink-3", accent: "bg-accent/15 text-accent", warn: "bg-warn/15 text-warn" }[tone];
  return <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide", s)}>{children}</span>;
}
