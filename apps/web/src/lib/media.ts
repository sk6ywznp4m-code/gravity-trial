import { useCallback, useEffect, useRef, useState } from "react";

/** Максимальная сторона фото перед отправкой: достаточно для распознавания, экономит трафик и стоимость. */
const MAX_SIDE = 1280;

/** Сжимает фото в JPEG (data URL) в браузере. Оригинал никуда не отправляется и не сохраняется. */
export async function compressImage(file: File, maxSide = MAX_SIDE, quality = 0.82): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  let width: number, height: number, source: CanvasImageSource;
  if (bitmap) {
    ({ width, height } = bitmap);
    source = bitmap;
  } else {
    // Запасной путь для браузеров без createImageBitmap для этого формата.
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("bad_image"));
      el.src = URL.createObjectURL(file);
    });
    width = img.naturalWidth;
    height = img.naturalHeight;
    source = img;
  }
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no_canvas");
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  bitmap?.close();
  return canvas.toDataURL("image/jpeg", quality);
}

/** Blob → base64 без префикса data URL. */
export async function blobToBase64(blob: Blob): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error("read_failed"));
    r.readAsDataURL(blob);
  });
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

export const canRecordVoice = () => typeof window !== "undefined" && "MediaRecorder" in window && Boolean(navigator.mediaDevices?.getUserMedia);

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/aac"];

export type RecorderState = "idle" | "recording" | "denied" | "unsupported";

/** Запись голоса через MediaRecorder; не дольше maxSeconds. Аудио хранится только в памяти до отправки. */
export function useVoiceRecorder(maxSeconds = 60) {
  const [state, setState] = useState<RecorderState>(canRecordVoice() ? "idle" : "unsupported");
  const [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const resolveStop = useRef<((b: { blob: Blob; mimeType: string } | null) => void) | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const cleanup = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    recorder.current?.stream.getTracks().forEach((t) => t.stop());
    recorder.current = null;
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const start = useCallback(async () => {
    if (!canRecordVoice()) return setState("unsupported");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setState("denied");
    }
    const mimeType = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    chunks.current = [];
    rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    rec.onstop = () => {
      const type = rec.mimeType || mimeType || "audio/webm";
      const blob = new Blob(chunks.current, { type });
      cleanup();
      setState("idle");
      resolveStop.current?.(blob.size ? { blob, mimeType: type } : null);
      resolveStop.current = null;
    };
    recorder.current = rec;
    rec.start(250);
    setSeconds(0);
    setState("recording");
    const started = Date.now();
    timer.current = setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000);
      setSeconds(s);
      if (s >= maxSeconds && rec.state === "recording") rec.stop();
    }, 250);
  }, [cleanup, maxSeconds]);

  /** Останавливает запись и возвращает аудио (или null, если записи не было). */
  const stop = useCallback(
    () =>
      new Promise<{ blob: Blob; mimeType: string } | null>((resolve) => {
        const rec = recorder.current;
        if (!rec || rec.state !== "recording") return resolve(null);
        resolveStop.current = resolve;
        rec.stop();
      }),
    [],
  );

  const cancel = useCallback(() => {
    resolveStop.current = null;
    if (recorder.current?.state === "recording") recorder.current.stop();
    cleanup();
    setState(canRecordVoice() ? "idle" : "unsupported");
  }, [cleanup]);

  return { state, seconds, start, stop, cancel };
}
