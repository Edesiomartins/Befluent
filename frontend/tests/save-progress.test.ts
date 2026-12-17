import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import {
  isConfirmedPriorCompletion,
  isRetryableSaveError,
  saveFailureMessage,
} from "@/lib/save-progress";

describe("falhas de salvamento", () => {
  it("só trata como conclusão já feita o código específico", () => {
    expect(
      isConfirmedPriorCompletion(
        new ApiError("já concluída", 409, "lesson_already_completed"),
      ),
    ).toBe(true);
    expect(
      isConfirmedPriorCompletion(new ApiError("faltam atividades", 409, "pending_activities")),
    ).toBe(false);
    expect(isConfirmedPriorCompletion(new ApiError("conflito", 409, "curriculum_block_locked"))).toBe(
      false,
    );
  });

  it("repete falha transitória e não repete 401, 403, 409 ou 422", () => {
    expect(isRetryableSaveError(new ApiError("ocupado", 503, "unavailable", true))).toBe(true);
    expect(isRetryableSaveError(new TypeError("failed to fetch"))).toBe(true);
    expect(isRetryableSaveError(new ApiError("sessão", 401, "unauthorized"))).toBe(false);
    expect(isRetryableSaveError(new ApiError("negado", 403, "forbidden"))).toBe(false);
    expect(isRetryableSaveError(new ApiError("pendente", 409, "pending_activities"))).toBe(false);
    expect(isRetryableSaveError(new ApiError("inválido", 422, "validation_error"))).toBe(false);
  });

  it("explica 401, 422 e falta de conexão", () => {
    expect(saveFailureMessage(new ApiError("expirou", 401, "unauthorized"))).toMatch(/sessão/i);
    expect(saveFailureMessage(new ApiError("faixa inválida", 422, "validation_error"))).toMatch(
      /faixa inválida/,
    );
    expect(saveFailureMessage(new TypeError("failed"))).toMatch(/conexão/i);
  });
});
