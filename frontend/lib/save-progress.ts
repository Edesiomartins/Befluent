import { ApiError, api } from "@/lib/api";

export type SavePhase = "idle" | "saving" | "saved" | "retrying" | "offline" | "failed";

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

export function isConfirmedPriorCompletion(error: unknown): boolean {
  return error instanceof ApiError && error.code === "lesson_already_completed";
}

export function isRetryableSaveError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  if (isConfirmedPriorCompletion(error)) return false;
  if (error.retryable) return true;
  return RETRYABLE_STATUS.has(error.status);
}

export function saveFailureMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return "Aguardando conexão. Não foi possível salvar agora.";
  }
  if (error.status === 401) {
    return "Sua sessão expirou. Entre de novo para salvar o progresso.";
  }
  if (error.status === 403) {
    return "Não foi possível salvar esta ação.";
  }
  if (error.status === 422) {
    return error.message || "Os dados enviados não puderam ser salvos.";
  }
  if (error.status >= 500) {
    return "Não foi possível salvar. Tente novamente.";
  }
  return error.message;
}

export async function postWithRetry<T>(
  path: string,
  body: unknown,
  options?: { attempts?: number; onPhase?: (phase: SavePhase) => void },
): Promise<
  | { ok: true; data: T | null; already: boolean }
  | { ok: false; message: string; code?: string }
> {
  const attempts = options?.attempts ?? 3;
  let delay = 400;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    options?.onPhase?.(attempt === 0 ? "saving" : "retrying");
    try {
      const data = await api<T>(path, { method: "POST", body });
      options?.onPhase?.("saved");
      return { ok: true, data, already: false };
    } catch (error) {
      if (isConfirmedPriorCompletion(error)) {
        options?.onPhase?.("saved");
        return { ok: true, data: null, already: true };
      }
      const last = attempt === attempts - 1;
      if (!isRetryableSaveError(error) || last) {
        options?.onPhase?.(error instanceof ApiError ? "failed" : "offline");
        return {
          ok: false,
          message: saveFailureMessage(error),
          code: error instanceof ApiError ? error.code : undefined,
        };
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay *= 2;
    }
  }
  options?.onPhase?.("failed");
  return { ok: false, message: "Não foi possível salvar. Tente novamente." };
}
