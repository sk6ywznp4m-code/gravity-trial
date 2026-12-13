import type {
  DiaryDayDto,
  FoodDto,
  HomeDto,
  ManualTargetsInput,
  ManualTargetCheck,
  MealItemCreateInput,
  MealItemDto,
  MealItemUpdateInput,
  MeasurementCreateInput,
  MeasurementDto,
  NutritionPlan,
  NutritionStatsDto,
  NutritionTargetDto,
  ProfileDto,
  RepeatMealInput,
  CustomFoodInput,
  AiStatusDto,
  CoachMessageDto,
  RecognitionConfirmInput,
  RecognitionDto,
} from "@form/shared";
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, newIdempotencyKey } from "./api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

export const keys = {
  home: ["home"] as const,
  diary: (date: string) => ["diary", date] as const,
  stats: (from: string, to: string) => ["stats", from, to] as const,
  profile: ["profile"] as const,
  target: ["target"] as const,
  preview: ["target-preview"] as const,
  measurements: ["measurements"] as const,
  foods: (kind: string, q = "") => ["foods", kind, q] as const,
  aiStatus: ["ai-status"] as const,
  recognition: (id: string) => ["recognition", id] as const,
  coach: ["coach"] as const,
};

/** Любое изменение дневника пересчитывает всё связанное: день, главную, статистику, недавние. */
function useInvalidateNutrition() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["diary"] });
    void qc.invalidateQueries({ queryKey: keys.home });
    void qc.invalidateQueries({ queryKey: ["stats"] });
    void qc.invalidateQueries({ queryKey: ["foods", "recent"] });
  };
}

export const useHome = () => useQuery({ queryKey: keys.home, queryFn: () => api<HomeDto>("/home") });
export const useDiary = (date: string) => useQuery({ queryKey: keys.diary(date), queryFn: () => api<DiaryDayDto>(`/meals/day?date=${date}`) });
export const useStats = (from: string, to: string) =>
  useQuery({ queryKey: keys.stats(from, to), queryFn: () => api<NutritionStatsDto>(`/nutrition/stats?from=${from}&to=${to}`) });
export const useProfile = () => useQuery({ queryKey: keys.profile, queryFn: () => api<ProfileDto>("/profile") });
export const useTarget = () =>
  useQuery({ queryKey: keys.target, queryFn: () => api<{ target: NutritionTargetDto | null }>("/nutrition/targets") });
export const usePlanPreview = () =>
  useQuery({ queryKey: keys.preview, queryFn: () => api<{ plan: NutritionPlan }>("/nutrition/targets/preview") });
export const useMeasurements = () =>
  useQuery({ queryKey: keys.measurements, queryFn: () => api<{ items: MeasurementDto[] }>("/measurements") });

export function useFoodList(kind: "recent" | "favorites" | "custom") {
  return useQuery({ queryKey: keys.foods(kind), queryFn: () => api<{ items: FoodDto[] }>(`/foods/${kind}`) });
}
export function useFoodSearch(q: string) {
  return useQuery({
    queryKey: keys.foods("search", q),
    queryFn: ({ signal }) => api<{ items: FoodDto[] }>(`/foods/search?q=${encodeURIComponent(q)}&limit=25`, { signal }),
    enabled: q.trim().length >= 2,
    placeholderData: (prev) => prev,
  });
}

export function useAddMealItem() {
  const inv = useInvalidateNutrition();
  return useMutation({
    // Ключ создаётся один раз на попытку: повторная отправка не создаст дубль.
    mutationFn: (v: { input: MealItemCreateInput; key?: string }) =>
      api<MealItemDto>("/meals/items", { method: "POST", body: v.input, idempotencyKey: v.key ?? newIdempotencyKey() }),
    onSuccess: inv,
  });
}
export function useUpdateMealItem() {
  const inv = useInvalidateNutrition();
  return useMutation({
    mutationFn: (v: { id: string; patch: MealItemUpdateInput }) => api<MealItemDto>(`/meals/items/${v.id}`, { method: "PATCH", body: v.patch }),
    onSuccess: inv,
  });
}
export function useDeleteMealItem() {
  const inv = useInvalidateNutrition();
  return useMutation({ mutationFn: (id: string) => api<void>(`/meals/items/${id}`, { method: "DELETE" }), onSuccess: inv });
}
export function useRepeatMeal() {
  const inv = useInvalidateNutrition();
  return useMutation({
    mutationFn: (input: RepeatMealInput) =>
      api<{ items: MealItemDto[] }>("/meals/repeat", { method: "POST", body: input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: inv,
  });
}

export function useCreateFood() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CustomFoodInput) => api<FoodDto>("/foods", { method: "POST", body: input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["foods"] }),
  });
}
export function useToggleFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; favorite: boolean }) => api<void>(`/foods/${v.id}/favorite`, { method: v.favorite ? "PUT" : "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["foods"] }),
  });
}

export function useAddMeasurement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: MeasurementCreateInput) =>
      api<{ measurement: MeasurementDto; targetRecalculated: boolean }>("/measurements", {
        method: "POST",
        body: input,
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.measurements });
      void qc.invalidateQueries({ queryKey: keys.home });
      void qc.invalidateQueries({ queryKey: keys.target });
      void qc.invalidateQueries({ queryKey: keys.profile });
    },
  });
}
export function useDeleteMeasurement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/measurements/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.measurements });
      void qc.invalidateQueries({ queryKey: keys.home });
    },
  });
}

function useInvalidateTargets() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: keys.target });
    void qc.invalidateQueries({ queryKey: keys.home });
    void qc.invalidateQueries({ queryKey: ["diary"] });
    void qc.invalidateQueries({ queryKey: ["stats"] });
  };
}
export function useSetManualTargets() {
  const inv = useInvalidateTargets();
  return useMutation({
    mutationFn: (input: ManualTargetsInput) =>
      api<{ target: NutritionTargetDto; check: ManualTargetCheck }>("/nutrition/targets", { method: "PUT", body: input }),
    onSuccess: inv,
  });
}
export function useRecalculateTargets() {
  const inv = useInvalidateTargets();
  return useMutation({
    mutationFn: () => api<{ target: NutritionTargetDto }>("/nutrition/targets/recalculate", { method: "POST" }),
    onSuccess: inv,
  });
}

// ───── ИИ: распознавание еды и тренер ─────

export const useAiStatus = () => useQuery({ queryKey: keys.aiStatus, queryFn: () => api<AiStatusDto>("/ai/status") });

export type RecognizeInput =
  | { kind: "text"; text: string }
  | { kind: "photo"; image: string; hint?: string | null }
  | { kind: "voice"; audio: string; mimeType: string };

/** Создаёт черновик распознавания. В дневник ничего не пишется до подтверждения. */
export function useRecognize() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RecognizeInput) => {
      const { kind, ...body } = input;
      return api<{ recognition: RecognitionDto }>(`/recognitions/${kind}`, { method: "POST", body });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.aiStatus }),
  });
}

export const useRecognition = (id: string | null) =>
  useQuery({
    queryKey: keys.recognition(id ?? ""),
    queryFn: () => api<{ recognition: RecognitionDto }>(`/recognitions/${id}`),
    enabled: Boolean(id),
  });

export function useConfirmRecognition() {
  const inv = useInvalidateNutrition();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; input: RecognitionConfirmInput }) =>
      api<{ items: MealItemDto[] }>(`/recognitions/${v.id}/confirm`, { method: "POST", body: v.input }),
    onSuccess: (_d, v) => {
      inv();
      void qc.invalidateQueries({ queryKey: keys.recognition(v.id) });
    },
  });
}

export function useDiscardRecognition() {
  return useMutation({ mutationFn: (id: string) => api<void>(`/recognitions/${id}/discard`, { method: "POST" }) });
}

export const useCoachMessages = (enabled = true) =>
  useQuery({ queryKey: keys.coach, queryFn: () => api<{ messages: CoachMessageDto[] }>("/coach/messages"), enabled });

export function useSendCoachMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => api<{ messages: CoachMessageDto[] }>("/coach/messages", { method: "POST", body: { text } }),
    onSuccess: (d) => {
      qc.setQueryData<{ messages: CoachMessageDto[] }>(keys.coach, (old) => ({ messages: [...(old?.messages ?? []), ...d.messages] }));
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.aiStatus }),
  });
}

export function useClearCoach() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>("/coach/messages", { method: "DELETE" }),
    onSuccess: () => qc.setQueryData(keys.coach, { messages: [] }),
  });
}
