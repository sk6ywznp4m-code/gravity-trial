import type {
  DiaryDayDto,
  WaterDayDto,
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
  ExerciseAlternativesDto,
  AllowedExercisesDto,
  ProgramDayUpdateInput,
  ProgramReplaceInput,
  WorkoutFinishInput,
  WorkoutHistoryDto,
  WorkoutProgramResponse,
  WorkoutSessionDto,
  WorkoutSetDto,
  WorkoutSetUpdateInput,
  ReminderSettings,
  ReminderSettingsDto,
  GoalCreateInput,
  GoalDto,
  GoalHorizon,
  GoalProposal,
  GoalsResponse,
  RewardClaimInput,
  Weekday,
  NewsFilter,
  NewsListDto,
} from "@form/shared";
import { QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
  workoutProgram: ["workout-program"] as const,
  workoutCurrent: ["workout-current"] as const,
  workoutHistory: ["workout-history"] as const,
  goals: ["goals"] as const,
  goalProposal: (h: string) => ["goal-proposal", h] as const,
  alternatives: (exerciseId: string) => ["workout-alternatives", exerciseId] as const,
  allowedExercises: ["workout-allowed-exercises"] as const,
  reminders: ["reminders"] as const,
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
// ───── Вода ─────
export const useWater = (date: string) =>
  useQuery({ queryKey: ["water", date], queryFn: () => api<WaterDayDto>(`/nutrition/water?date=${date}`) });
export function useAddWater() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { date: string; amountMl: number }) =>
      api<WaterDayDto>("/nutrition/water", { method: "POST", body: input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (d) => qc.setQueryData(["water", d.date], d),
  });
}
export function useDeleteWater() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<WaterDayDto>(`/nutrition/water/${id}`, { method: "DELETE" }),
    onSuccess: (d) => qc.setQueryData(["water", d.date], d),
  });
}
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

// ───── Тренировки ─────

export const useWorkoutProgram = () =>
  useQuery({ queryKey: keys.workoutProgram, queryFn: () => api<WorkoutProgramResponse>("/workouts/program") });
export const useWorkoutHistory = () =>
  useQuery({ queryKey: keys.workoutHistory, queryFn: () => api<WorkoutHistoryDto>("/workouts/history?limit=20") });
export const useCurrentWorkout = () =>
  useQuery({ queryKey: keys.workoutCurrent, queryFn: () => api<{ session: WorkoutSessionDto | null }>("/workouts/current") });
export const useAlternatives = (exerciseId: string | null) =>
  useQuery({
    queryKey: keys.alternatives(exerciseId ?? ""),
    queryFn: () => api<ExerciseAlternativesDto>(`/workouts/alternatives?exerciseId=${encodeURIComponent(exerciseId ?? "")}`),
    enabled: Boolean(exerciseId),
  });

/** После изменений тренировки обновляются программа (следующий день), главная и история. */
function useInvalidateWorkouts() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: keys.workoutProgram });
    void qc.invalidateQueries({ queryKey: keys.workoutHistory });
    void qc.invalidateQueries({ queryKey: keys.home });
  };
}

export function useSetSchedule() {
  const inv = useInvalidateWorkouts();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (days: Weekday[]) => api<WorkoutProgramResponse>("/workouts/schedule", { method: "PUT", body: { days } }),
    onSuccess: (d) => {
      qc.setQueryData(keys.workoutProgram, d);
      inv();
      void qc.invalidateQueries({ queryKey: keys.home });
      void qc.invalidateQueries({ queryKey: keys.target });
      void qc.invalidateQueries({ queryKey: keys.profile });
      void qc.invalidateQueries({ queryKey: keys.goals });
    },
  });
}

export function useRegenerateProgram() {
  const inv = useInvalidateWorkouts();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<WorkoutProgramResponse>("/workouts/program/regenerate", { method: "POST" }),
    onSuccess: (d) => {
      qc.setQueryData(keys.workoutProgram, d);
      inv();
    },
  });
}
export const useAllowedExercises = (enabled = true) =>
  useQuery({ queryKey: keys.allowedExercises, queryFn: () => api<AllowedExercisesDto>("/workouts/allowed-exercises"), enabled, staleTime: 60_000 });

/** Своя программа: сохранить день целиком. */
export function useSaveProgramDay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { dayKey: string; input: ProgramDayUpdateInput }) =>
      api<WorkoutProgramResponse>(`/workouts/program/days/${v.dayKey}`, { method: "PUT", body: v.input }),
    onSuccess: (d) => {
      qc.setQueryData(keys.workoutProgram, d);
      void qc.invalidateQueries({ queryKey: keys.home });
    },
  });
}

export function useReplaceExercise() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ProgramReplaceInput) => api<WorkoutProgramResponse>("/workouts/program/replace", { method: "POST", body: input }),
    onSuccess: (d) => {
      qc.setQueryData(keys.workoutProgram, d);
      void qc.invalidateQueries({ queryKey: keys.home });
    },
  });
}

export function useStartWorkout() {
  const inv = useInvalidateWorkouts();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dayKey?: string) => api<WorkoutSessionDto>("/workouts/sessions", { method: "POST", body: dayKey ? { dayKey } : {} }),
    onSuccess: (s) => {
      qc.setQueryData(keys.workoutCurrent, { session: s });
      inv();
    },
  });
}

/** Подходы меняются часто: ответ сразу кладём в кэш, без перезапроса всей тренировки. */
export function useUpdateSet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { sessionId: string; setId: string; patch: WorkoutSetUpdateInput }) =>
      api<WorkoutSetDto>(`/workouts/sessions/${v.sessionId}/sets/${v.setId}`, { method: "PATCH", body: v.patch }),
    onSuccess: (set) => {
      qc.setQueryData<{ session: WorkoutSessionDto | null }>(keys.workoutCurrent, (old) =>
        old?.session
          ? { session: { ...old.session, exercises: old.session.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.id === set.id ? set : s)) })) } }
          : old,
      );
    },
  });
}
export function useAddSet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { sessionId: string; exerciseIndex: number }) =>
      api<WorkoutSessionDto>(`/workouts/sessions/${v.sessionId}/sets`, { method: "POST", body: { exerciseIndex: v.exerciseIndex } }),
    onSuccess: (s) => qc.setQueryData(keys.workoutCurrent, { session: s }),
  });
}
export function useDeleteSet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { sessionId: string; setId: string }) => api<void>(`/workouts/sessions/${v.sessionId}/sets/${v.setId}`, { method: "DELETE" }),
    onSuccess: (_d, v) => {
      qc.setQueryData<{ session: WorkoutSessionDto | null }>(keys.workoutCurrent, (old) =>
        old?.session
          ? { session: { ...old.session, exercises: old.session.exercises.map((e) => ({ ...e, sets: e.sets.filter((s) => s.id !== v.setId) })) } }
          : old,
      );
    },
  });
}
export function useFinishWorkout() {
  const inv = useInvalidateWorkouts();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { sessionId: string; input: WorkoutFinishInput }) =>
      api<WorkoutSessionDto>(`/workouts/sessions/${v.sessionId}/finish`, { method: "POST", body: v.input }),
    onSuccess: () => {
      qc.setQueryData(keys.workoutCurrent, { session: null });
      // Норма воды зависит от длительности тренировок дня.
      void qc.invalidateQueries({ queryKey: ["water"] });
      inv();
    },
  });
}
export function useDiscardWorkout() {
  const inv = useInvalidateWorkouts();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => api<void>(`/workouts/sessions/${sessionId}/discard`, { method: "POST" }),
    onSuccess: () => {
      qc.setQueryData(keys.workoutCurrent, { session: null });
      inv();
    },
  });
}

// ───── Напоминания ─────

export const useReminderSettings = () =>
  useQuery({ queryKey: keys.reminders, queryFn: () => api<ReminderSettingsDto>("/reminders/settings") });

export function useSaveReminderSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ReminderSettings) => api<ReminderSettingsDto>("/reminders/settings", { method: "PUT", body: input }),
    onSuccess: (d) => qc.setQueryData(keys.reminders, d),
  });
}

// ── Цели (этап 4б) ──────────────────────────────────────────────────────────

export const useGoals = () => useQuery({ queryKey: keys.goals, queryFn: () => api<GoalsResponse>("/goals") });

export const useGoalProposal = (horizon: GoalHorizon) =>
  useQuery({
    queryKey: keys.goalProposal(horizon),
    queryFn: () => api<GoalProposal>("/goals/proposal", { method: "POST", body: { horizon } }),
    staleTime: 0,
  });

export function useCreateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: GoalCreateInput) => api<GoalDto>("/goals", { method: "POST", body: input }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.goals }),
  });
}

export function useAbandonGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>("/goals/active", { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.goals }),
  });
}

export function useClaimReward() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RewardClaimInput) => api<{ xp: number; alreadyClaimed: boolean }>("/goals/rewards/claim", { method: "POST", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.goals });
      void qc.invalidateQueries({ queryKey: keys.home });
    },
  });
}

/** Лента новостей: постранично, по теме; при ownLanguage — только на языке пользователя. */
export function useNews(topic: NewsFilter, ownLanguage: boolean, limit = 15) {
  return useInfiniteQuery({
    queryKey: ["news", topic, ownLanguage, limit],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ topic, limit: String(limit), ownLanguage: String(ownLanguage) });
      if (pageParam) qs.set("before", pageParam);
      return api<NewsListDto>(`/news?${qs.toString()}`);
    },
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 5 * 60_000,
  });
}
