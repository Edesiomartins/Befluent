"use client";

/**
 * Renderizadores de lição por modo de estudo.
 *
 * Extraídos da página `/learn/[mode]` para serem reusados também pelo executor
 * do cronograma (`/cronograma/dia/[id]`): os dois fluxos servem a mesma lição,
 * e duplicar estes componentes faria as duas telas divergirem com o tempo.
 */

import { FocusFrame, useFocusSession } from "@/components/focus-session";
import { FeedbackSheet } from "@/components/feedback-sheet";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AudioPlayer, Chat, Recorder } from "@/components/study";
import { ObjectiveChoice } from "@/components/objective-choice";
import { SpeechCoach } from "@/components/speech-coach";
import { SessionSummary } from "@/components/activities/session-summary";
import { TeachingActivityBody, TeachingAnswerFeedback } from "@/components/teaching-activity";
import { Button, Loading } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { postWithRetry } from "@/lib/save-progress";
import { countLanguageUnits } from "@/lib/language-units";
import { coachFor } from "@/lib/coach";
import { conversationTopic } from "@/lib/journey";
import { activityIsAcknowledgement } from "@/lib/teaching-response";
import { resolveSupportVisibility, supportText } from "@/lib/bilingual";
import { BilingualText } from "@/components/bilingual-text";
import { useLearnerNativeLanguage } from "@/components/native-language-context";
import { visibleContextualForm } from "@/lib/lexical-form";
import type {
  ConversationLesson,
  GrammarLesson,
  GuidedLesson,
  LessonEnvelope,
  ListeningLesson,
  PronunciationLesson,
  ReadingLesson,
  ReviewLesson,
  VocabularyLesson,
  WritingFeedback,
  WritingLesson,
} from "@/types/lesson";

export async function completeLesson(lessonId: string | undefined) {
  if (!lessonId) {
    return {
      ok: false as const,
      message: "Lição sem identificador. Não foi possível salvar.",
      code: "missing_lesson",
    };
  }
  return postWithRetry(`/api/v1/lessons/${lessonId}/complete`, {});
}

function isAlreadyCompleted(err: unknown) {
  return err instanceof ApiError && err.code === "lesson_already_completed";
}

/* ------------------------------------------------------------------ */
/* Modos                                                               */
/* ------------------------------------------------------------------ */

function Guided({ lesson }: { lesson: GuidedLesson }) {
  const pathname = usePathname();
  const router = useRouter();
  const inMission = pathname.startsWith("/cronograma");
  const [step, setStep] = useState(0);
  const [completing, setCompleting] = useState(false);
  const [done, setDone] = useState(false);
  const [finishError, setFinishError] = useState("");
  const steps = lesson.steps;
  const total = steps.length + 1; // +1 para a pergunta de verificação
  const atCheck = step >= steps.length;
  const current = atCheck ? null : steps[step];

  async function finishLesson() {
    if (completing || done) return;
    setCompleting(true);
    setFinishError("");
    try {
      if (lesson.lesson_id) {
        await api(`/api/v1/lessons/${lesson.lesson_id}/complete`, { method: "POST", body: {} });
      }
      setDone(true);
      if (!inMission) router.push("/learn");
    } catch (err) {
      if (isAlreadyCompleted(err)) {
        setDone(true);
        if (!inMission) router.push("/learn");
        return;
      }
      setFinishError(
        err instanceof ApiError ? err.message : "Não foi possível concluir a aula.",
      );
    } finally {
      setCompleting(false);
    }
  }

  return (
    <div className="grid gap-7">
      <div>
        <div className="mb-2 flex justify-between text-xs text-text-secondary">
          <span>Progresso da aula</span>
          <span>
            {Math.min(step + 1, total)}/{total}
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-surface-elevated">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${(Math.min(step + 1, total) / total) * 100}%` }}
          />
        </div>
      </div>
      {current ? (
        <section className="max-w-3xl">
          <p className="label !text-primary">
            {current.title}
          </p>
          <p className="mt-4 text-lg leading-8">{current.explanation}</p>
          {current.example && (
            <div className="mt-6 border-l-2 border-primary bg-surface px-5 py-4">
              <p className="font-medium">{current.example}</p>
              {current.example_translation && (
                <p className="mt-1 text-sm text-text-secondary">{current.example_translation}</p>
              )}
            </div>
          )}
        </section>
      ) : (
        <section className="max-w-3xl">
          <p className="label !text-primary">
            Verificação
          </p>
          <p className="mt-4 text-lg leading-8">{lesson.check_question}</p>
          <p className="mt-3 text-sm text-text-secondary">
            Explicar com as próprias palavras é o que confirma que você entendeu — é a
            técnica Feynman.
          </p>
        </section>
      )}
      <div className="flex gap-3 border-t border-border pt-5">
        <Button variant="secondary" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
          Anterior
        </Button>
        {!atCheck ? (
          <Button onClick={() => setStep((s) => s + 1)}>Continuar</Button>
        ) : (
          <Button loading={completing} disabled={completing || done} onClick={() => void finishLesson()}>
            {done ? "Aula concluída" : "Concluir aula"}
          </Button>
        )}
      </div>
      {finishError && (
        <p role="alert" className="text-sm text-danger">{finishError}</p>
      )}
      {done && inMission && (
        <p role="status" className="text-sm text-text-secondary">
          Aula concluída. Use Concluir e avançar para seguir na missão.
        </p>
      )}
    </div>
  );
}

function Conversation({
  lesson,
  missionScenario,
  coachLanguageCode,
}: {
  lesson: ConversationLesson;
  missionScenario?: string;
  coachLanguageCode?: string;
}) {
  const coach = coachFor(coachLanguageCode);
  const topic = conversationTopic({
    lessonSituation: lesson.situation,
    missionScenario,
    freePractice: !missionScenario,
  });
  return (
    <div className="grid gap-5">
      {missionScenario && (
        <p className="text-sm text-text-secondary">
          {coach.display_name} conduz esta prática dentro da missão.
        </p>
      )}
      <div className="panel p-5">
        <p className="label">
          Situação
        </p>
        <p lang={lesson.language_code} className="mt-2 font-medium">{topic}</p>
        {lesson.situation_native && lesson.situation_native !== topic && (
          <p lang={lesson.native_language || "pt-BR"} className="mt-2 text-sm leading-6 text-text-secondary">
            {lesson.situation_native}
          </p>
        )}
        {lesson.target_expressions.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {lesson.target_expressions.map((expression) => (
              <span
                key={expression}
                lang={lesson.language_code}
                className="rounded-full bg-surface-elevated px-3 py-1 text-xs font-medium"
              >
                {expression}
              </span>
            ))}
          </div>
        )}
      </div>
      <Chat
        languageCode={lesson.language_code}
        situation={topic}
        opening={lesson.opening}
        openingTranslation={lesson.opening_translation}
        studySessionId={lesson.study_session_id}
      />
    </div>
  );
}

type TutorTurn = { reply: string };

/**
 * Conversação por voz: o aluno ouve o tutor (nunca lê a resposta dele),
 * fala, e a transcrição vira o próximo turno — mesmo backend de conversa
 * multi-turno do modo por texto (`Chat`, em `study.tsx`), só a superfície é
 * diferente. A resposta em texto do tutor (`turnText`) fica só em memória
 * do componente, usada unicamente para gerar o áudio (`AudioPlayer`); nunca
 * é renderizada como `<p>`/texto na tela — ver docs do Practice Hub sobre
 * por que a experiência é "ouça e responda", não "leia e responda".
 */
function Voice({
  lesson,
  missionScenario,
  coachLanguageCode,
}: {
  lesson: ConversationLesson;
  missionScenario?: string;
  coachLanguageCode?: string;
}) {
  const coach = coachFor(coachLanguageCode);
  const topic = conversationTopic({
    lessonSituation: lesson.situation,
    missionScenario,
    freePractice: !missionScenario,
  });
  const [turnText, setTurnText] = useState(lesson.opening);
  const [turnCount, setTurnCount] = useState(0);
  const [lastHeard, setLastHeard] = useState("");
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [closed, setClosed] = useState(false);
  const conversationId = useRef<string | null>(null);

  async function ensureConversation() {
    if (conversationId.current) return conversationId.current;
    const started = await api<{ id: string }>("/api/v1/conversations", {
      method: "POST",
      body: {
        language_code: lesson.language_code,
        topic,
        opening: lesson.opening,
        study_session_id: lesson.study_session_id,
      },
    });
    conversationId.current = started.id;
    return started.id;
  }

  async function respond(spokenText: string) {
    const said = spokenText.trim();
    if (!said || closed || thinking) return;
    setLastHeard(said);
    setThinking(true);
    setError(null);
    try {
      const id = await ensureConversation();
      const result = await api<TutorTurn>(`/api/v1/conversations/${id}/messages`, {
        method: "POST",
        body: { text: said },
      });
      setTurnText(result.reply);
      setTurnCount((count) => count + 1);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Não foi possível continuar a conversa.",
      );
    } finally {
      setThinking(false);
    }
  }

  async function endPractice() {
    if (ending || closed) return;
    setEnding(true);
    setError(null);
    try {
      const id = conversationId.current;
      if (id) {
        await api(`/api/v1/conversations/${id}/complete`, { method: "POST", body: {} });
      }
      if (lesson.lesson_id) {
        try {
          await api(`/api/v1/lessons/${lesson.lesson_id}/complete`, { method: "POST", body: {} });
        } catch (err) {
          if (!isAlreadyCompleted(err)) throw err;
        }
      }
      setClosed(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Não foi possível encerrar a prática.",
      );
    } finally {
      setEnding(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-5">
      <div className="panel p-5">
        {missionScenario && (
          <p className="mb-3 text-sm text-text-secondary">
            {coach.display_name} conduz esta prática dentro da missão.
          </p>
        )}
        <p className="label">
          Situação
        </p>
        <p lang={lesson.language_code} className="mt-2 font-medium">{topic}</p>
        {lesson.situation_native && lesson.situation_native !== topic && (
          <p lang={lesson.native_language || "pt-BR"} className="mt-2 text-sm leading-6 text-text-secondary">
            {lesson.situation_native}
          </p>
        )}

        <div className="mt-6 rounded-xl bg-surface-elevated p-5 text-center">
          <p className="label">
            {turnCount === 0 ? "O tutor começou" : "O tutor respondeu"}
          </p>
          <div className="mt-4 flex justify-center">
            <AudioPlayer text={turnText} languageCode={lesson.language_code} />
          </div>
          {thinking && (
            <p className="mt-3 text-sm text-text-secondary">Preparando a resposta…</p>
          )}
        </div>

        {error && (
          <p role="alert" className="mt-4 text-sm text-danger">
            {error}
          </p>
        )}
      </div>

      <div className="border-t border-border pt-5">
        <Recorder
          onTranscript={(text) => void respond(text)}
          languageCode={lesson.language_code}
          disabled={thinking || ending || closed}
          disabledHint={
            closed
              ? "A prática foi encerrada."
              : "Espere a resposta do tutor antes de gravar de novo."
          }
        />
        {lastHeard && (
          <p className="mt-3 text-center text-xs text-text-secondary">
            Você disse: <span className="italic">“{lastHeard}”</span>
          </p>
        )}
        <div className="mt-6 flex justify-end">
          <Button
            variant="secondary"
            loading={ending}
            disabled={closed || ending}
            onClick={() => void endPractice()}
          >
            {closed ? "Encerrada" : "Encerrar prática"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Pronunciation({ lesson }: { lesson: PronunciationLesson }) {
  const pathname = usePathname();
  const inMission = pathname.startsWith("/cronograma");
  const [phrase, setPhrase] = useState(0);
  const [phraseDone, setPhraseDone] = useState(false);
  const [practiceClosed, setPracticeClosed] = useState(false);
  const [closingPractice, setClosingPractice] = useState(false);
  const [closeError, setCloseError] = useState("");
  const current = lesson.target_phrases[phrase];
  const last = phrase >= lesson.target_phrases.length - 1;

  async function concludePractice() {
    if (closingPractice || practiceClosed) return;
    setClosingPractice(true);
    setCloseError("");
    try {
      if (lesson.lesson_id) {
        await api(`/api/v1/lessons/${lesson.lesson_id}/complete`, { method: "POST", body: {} });
      }
      setPracticeClosed(true);
    } catch (err) {
      if (isAlreadyCompleted(err)) {
        setPracticeClosed(true);
        return;
      }
      setCloseError(
        err instanceof ApiError ? err.message : "Não foi possível concluir a prática.",
      );
    } finally {
      setClosingPractice(false);
    }
  }

  const transferPrompt =
    lesson.language_code === "en"
      ? "Agora diga algo parecido com as suas palavras — por exemplo, discorde de uma ideia e diga o motivo."
      : "Agora diga algo parecido com as suas palavras, usando a mesma ideia da frase-modelo.";

  return (
    <div className="grid gap-5">
      <p className="rounded-xl border border-border bg-surface-elevated/60 px-4 py-3 text-sm leading-6 text-text-secondary">
        Speech Coach: o BeFluent usa a transcrição para estimar inteligibilidade — o que
        ficou claro na fala. Isso <strong>não</strong> é nota de pronúncia nem análise
        fonética.
      </p>
      {lesson.focus_sounds.length > 0 && (
        <div className="grid gap-4 md:grid-cols-3">
          {lesson.focus_sounds.map((sound) => (
            <div key={sound.sound} className="panel p-4">
              <p className="font-semibold text-primary">{sound.sound}</p>
              <p className="mt-2 text-sm leading-6 text-text-secondary">{sound.why_hard}</p>
              <p className="mt-2 text-sm leading-6">{sound.how_to_produce}</p>
            </div>
          ))}
        </div>
      )}
      {current && (
        <div>
          <div className="mb-4 flex items-center justify-between">
            <p className="label">
              Frase {phrase + 1} de {lesson.target_phrases.length}
            </p>
            <button
              type="button"
              className="text-xs font-semibold text-primary hover:underline disabled:opacity-60"
              disabled={closingPractice || (last && practiceClosed)}
              onClick={() => {
                if (last) {
                  void concludePractice();
                  return;
                }
                setPhrase((p) => p + 1);
                setPhraseDone(false);
              }}
            >
              {last ? (practiceClosed ? "Prática concluída" : "Concluir prática") : "Próxima frase"}
            </button>
          </div>
          <SpeechCoach
            key={`${lesson.lesson_id}-${phrase}-${current.phrase}`}
            targetText={current.phrase}
            translation={current.translation}
            languageCode={lesson.language_code}
            transferPrompt={transferPrompt}
            onSuccess={() => setPhraseDone(true)}
            onContinue={() => {
              if (last) {
                void concludePractice();
                return;
              }
              setPhrase((p) => p + 1);
              setPhraseDone(false);
            }}
          />
          {closeError && (
            <p role="alert" className="mt-3 text-sm text-danger">{closeError}</p>
          )}
          {practiceClosed && (
            <p role="status" className="mt-3 text-sm text-text-secondary">
              {inMission
                ? "Prática concluída. Use Concluir e avançar para seguir na missão."
                : "Prática concluída."}
            </p>
          )}
          {phraseDone && (
            <p className="mt-3 text-sm text-success" role="status">
              Frase compreensível nesta tentativa. Você pode seguir ou praticar de novo.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function LegacyVocabulary({ lesson }: { lesson: VocabularyLesson }) {
  const nativeLanguage = useLearnerNativeLanguage();
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [finished, setFinished] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const item = lesson.items[index];
  const last = index >= lesson.items.length - 1;

  async function saveAndAdvance() {
    if (!item || saving) return;
    setSaving(true);
    setError("");
    try {
      await api("/api/v1/vocabulary", {
        method: "POST",
        body: {
          language_code: lesson.language_code,
          term: item.term,
          translation_pt: item.translation,
          notes: item.usage_note || item.example || null,
        },
      });
      setSavedCount((value) => value + 1);
      if (last) {
        if (lesson.lesson_id) {
          const saved = await completeLesson(lesson.lesson_id);
          if (!saved.ok) {
            setError(saved.message);
            return;
          }
        }
        setFinished(true);
        return;
      }
      setIndex((current) => current + 1);
      setRevealed(false);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Não foi possível salvar o item.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (finished) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-border bg-surface p-8 text-center">
        <h2 className="text-xl font-semibold">Vocabulário concluído</h2>
        <p className="mt-3 text-sm leading-6 text-text-secondary">
          Você salvou {savedCount}{" "}
          {savedCount === 1 ? "expressão" : "expressões"} na fila de revisão.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/learn/review"
            className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-white"
          >
            Ir para revisão
          </Link>
          <Link
            href="/learn"
            className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold"
          >
            Outra prática
          </Link>
        </div>
      </div>
    );
  }

  if (!item) return null;

  const contextual = visibleContextualForm(item);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-3 flex justify-between text-xs text-text-secondary">
        <span>
          Item {index + 1} de {lesson.items.length}
        </span>
        <span>Nível {lesson.level}</span>
      </div>
      <div className="panel min-h-80 p-7 sm:p-10">
        <p className="label">
          Expressão
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <h2 lang={lesson.language_code} className="text-3xl font-semibold tracking-tight">{item.term}</h2>
          {(item.term ?? "").trim() && (
            <AudioPlayer
              variant="compact"
              label="Ouvir"
              accessibleName={`Ouvir expressão ${item.term}`}
              text={item.term}
              languageCode={lesson.language_code}
            />
          )}
        </div>
        {contextual && (
          <div className="mt-4">
            <p className="label">Na frase</p>
            <p lang={lesson.language_code} className="mt-2 font-medium">{contextual.exampleForm}</p>
            {contextual.formNote && (
              <p className="mt-1 text-sm leading-6 text-text-secondary">{contextual.formNote}</p>
            )}
          </div>
        )}
        {(item.example ?? "").trim() && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <AudioPlayer
              variant="compact"
              label="Ouvir"
              accessibleName="Ouvir frase de exemplo"
              text={item.example}
              languageCode={lesson.language_code}
            />
            <p lang={lesson.language_code} className="text-lg italic text-text-secondary">“{item.example}”</p>
          </div>
        )}
        {revealed ? (
          <div className="mt-8 border-t border-border pt-6">
            {supportText({ nativeLanguage, legacyPortuguese: item.translation }) && (
              <p lang={nativeLanguage || undefined} className="text-sm text-text-secondary">
                {supportText({ nativeLanguage, legacyPortuguese: item.translation })}
              </p>
            )}
            {supportText({ nativeLanguage, legacyPortuguese: item.example_translation }) && (
              <p lang={nativeLanguage || undefined} className="mt-1 text-sm text-text-secondary">
                {supportText({ nativeLanguage, legacyPortuguese: item.example_translation })}
              </p>
            )}
            <p className="mt-3 text-sm leading-6 text-text-secondary">{item.usage_note}</p>
          </div>
        ) : (
          <Button className="mt-9" variant="secondary" onClick={() => setRevealed(true)}>
            Revelar significado
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap justify-between gap-3">
        <Button
          variant="secondary"
          loading={saving}
          disabled={saving || !revealed}
          onClick={() => void saveAndAdvance()}
        >
          Difícil · salvar
        </Button>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            loading={saving}
            disabled={saving || !revealed}
            onClick={() => void saveAndAdvance()}
          >
            Ainda aprendendo
          </Button>
          <Button
            loading={saving}
            disabled={saving || !revealed}
            onClick={() => void saveAndAdvance()}
          >
            {last ? "Eu sabia · concluir" : "Eu sabia · salvar"}
          </Button>
        </div>
      </div>
    </div>
  );
}

const SHORT_SESSION_SIZE = "short" as const;
const FULL_SESSION_SIZE = "full" as const;

/** Estimativas declaradas, não medidas — espelham `session_budget.py`. */
const SESSION_SIZES = [
  { size: SHORT_SESSION_SIZE, label: "Dose do dia", minutes: 12 },
  { size: FULL_SESSION_SIZE, label: "Sessão longa", minutes: 35 },
] as const;

type VocabularyCycleState =
  | { kind: "loading" }
  | { kind: "legacy" }
  | { kind: "no_due" }
  | { kind: "closed" }
  | { kind: "active"; session: import("@/types/teaching").SliceSession }
  | { kind: "error"; message: string };

function isSliceSession(value: unknown): value is import("@/types/teaching").SliceSession {
  if (!value || typeof value !== "object") return false;
  const payload = value as Record<string, unknown>;
  return Boolean(payload.flow && typeof payload.flow === "object");
}

function numberField(session: object | null | undefined, key: string) {
  if (!session || !(key in session)) return null;
  const value = (session as Record<string, unknown>)[key];
  return typeof value === "number" ? value : null;
}

function sessionIsOpen(session: import("@/types/teaching").SliceSession) {
  const status = session.status ?? session.flow.status;
  return status === "active" && Boolean(session.current_activity);
}

function retriesSameActivity(
  current: import("@/types/teaching").SliceSession,
  next: import("@/types/teaching").SliceSession,
) {
  if (!sessionIsOpen(next) || !next.current_activity) return false;
  const retrying =
    Boolean(next.remediation) ||
    next.flow.phase === "needs_remediation" ||
    next.flow.phase === "retrying";
  if (!retrying) return false;
  const currentKey = current.current_activity?.index ?? current.flow.activity_cursor;
  const nextKey = next.current_activity.index ?? next.flow.activity_cursor;
  return currentKey === nextKey;
}

function buildFreePracticeActivities(lesson: VocabularyLesson): Array<{
  activity: import("@/types/teaching").TeachingActivity;
  expected?: string;
}> {
  const source = lesson.items.slice(0, 2);
  if (source.length === 0) {
    return [
      {
        activity: {
          type: "presentation",
          prompt_pt: "Revise este ponto de vocabulário.",
          term: lesson.title || "Vocabulário",
          translation_pt: lesson.objective || "Prática curta de consolidação.",
        },
      },
    ];
  }
  const steps: Array<{
    activity: import("@/types/teaching").TeachingActivity;
    expected?: string;
  }> = [];
  source.forEach((item, index) => {
    steps.push({
      activity: {
        type: "presentation",
        prompt_pt: "Conheça este item de vocabulário.",
        term: item.term,
        translation_pt: item.translation,
        example_sentence: item.example,
        example_translation_pt: item.example_translation,
        audio_targets: [
          ...(item.term
            ? [{ audio_target_type: "vocabulary_item" as const, audio_text: item.term }]
            : []),
          ...(item.example
            ? [{ audio_target_type: "example_sentence" as const, audio_text: item.example }]
            : []),
        ],
      },
    });
    if (index === 0 && source.length >= 2 && item.translation && source[1].translation) {
      steps.push({
        activity: {
          type: "recognition",
          vocabulary_item_id: `free-practice-${index}`,
          prompt_pt: "Escolha o significado.",
          prompt: item.term,
          options: [item.translation, source[1].translation],
        },
        expected: item.translation,
      });
    }
  });
  return steps;
}

function Vocabulary({
  lesson,
  enableCycle = true,
}: {
  lesson: VocabularyLesson;
  enableCycle?: boolean;
}) {
  const [cycle, setCycle] = useState<VocabularyCycleState>(
    lesson.lesson_id && enableCycle ? { kind: "loading" } : { kind: "legacy" },
  );
  const [pending, setPending] = useState<import("@/types/teaching").SliceSession | null>(null);
  const [freeIndex, setFreeIndex] = useState(0);
  const [freeFeedback, setFreeFeedback] = useState<import("@/types/teaching").AnswerFeedback | null>(null);
  const [response, setResponse] = useState("");
  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const finishedSession = useRef<import("@/types/teaching").SliceSession | null>(null);
  const freeActivities = useMemo(() => buildFreePracticeActivities(lesson), [lesson]);
  const { setActive: setSessionFocus } = useFocusSession();
  const freeActive = cycle.kind === "no_due" && freeIndex < freeActivities.length;
  const sessionOpen = cycle.kind === "active" || freeActive;

  useEffect(() => {
    setSessionFocus(sessionOpen);
    return () => setSessionFocus(false);
  }, [sessionOpen, setSessionFocus]);

  useEffect(() => {
    if (!lesson.lesson_id || !enableCycle) {
      setCycle({ kind: "legacy" });
      return;
    }
    let active = true;
    const lessonId = lesson.lesson_id;

    async function loadCycle() {
      setCycle({ kind: "loading" });
      try {
        let payload: unknown;
        try {
          payload = await api(`/api/v1/lessons/${lessonId}/vocabulary-cycle`);
        } catch (caught) {
          if (
            !(caught instanceof ApiError) ||
            caught.status !== 404 ||
            caught.code !== "vocabulary_cycle_not_found"
          ) {
            throw caught;
          }
          // Dose do dia é o padrão: o dia comum começa curto. A sessão longa
          // continua disponível na tela de encerramento, por escolha.
          payload = await api(`/api/v1/lessons/${lessonId}/vocabulary-cycle/start`, {
            method: "POST",
            body: { size: SHORT_SESSION_SIZE },
          });
        }
        if (!active) return;
        if (
          payload &&
          typeof payload === "object" &&
          (payload as { status?: string }).status === "no_vocabulary_due"
        ) {
          setCycle({ kind: "no_due" });
        } else if (isSliceSession(payload)) {
          const session = payload;
          if (!sessionIsOpen(session)) {
            finishedSession.current = session;
          }
          setCycle(
            sessionIsOpen(session)
              ? { kind: "active", session }
              : { kind: "closed" },
          );
        } else {
          setCycle({ kind: "legacy" });
        }
      } catch (caught) {
        if (!active) return;
        if (caught instanceof ApiError && caught.status === 404) {
          setCycle({ kind: "legacy" });
          return;
        }
        setCycle({
          kind: "error",
          message:
            caught instanceof ApiError
              ? caught.message
              : "Não foi possível abrir a prática de vocabulário.",
        });
      }
    }

    void loadCycle();
    return () => {
      active = false;
    };
  }, [enableCycle, lesson.lesson_id]);

  function applySession(next: import("@/types/teaching").SliceSession) {
    const cleaned = { ...next, answer_feedback: null };
    setPending(null);
    setResponse("");
    if (!sessionIsOpen(cleaned)) {
      finishedSession.current = cleaned;
    }
    setCycle(sessionIsOpen(cleaned) ? { kind: "active", session: cleaned } : { kind: "closed" });
  }

  async function submitCycle() {
    if (
      cycle.kind !== "active" ||
      !lesson.lesson_id ||
      sending
    ) {
      return;
    }
    const activity = cycle.session.current_activity;
    if (!activity) return;
    const acknowledgement = activityIsAcknowledgement(activity);
    if (!acknowledgement && !response.trim()) {
      setSubmitError(
        ["recognition", "reverse_recognition", "listening_recognition"].includes(activity.type)
          ? "Escolha uma alternativa antes de enviar."
          : "Digite ou fale uma resposta antes de enviar.",
      );
      return;
    }
    setSending(true);
    setSubmitError("");
    try {
      const next = await api<import("@/types/teaching").SliceSession>(
        `/api/v1/lessons/${lesson.lesson_id}/vocabulary-cycle/answer`,
        {
          method: "POST",
          body: {
            activity_index: cycle.session.flow.activity_cursor,
            student_response: acknowledgement ? "" : response.trim(),
            ...(cycle.session.remediation
              ? { remediation_id: cycle.session.remediation.id }
              : {}),
          },
        },
      );
      setResponse("");
      if (next.answer_feedback) {
        setPending(next);
        return;
      }
      if (!sessionIsOpen(next)) {
        finishedSession.current = next;
      }
      setCycle(sessionIsOpen(next) ? { kind: "active", session: next } : { kind: "closed" });
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        (caught.code === "flow_closed" || caught.status === 409)
      ) {
        setCycle({ kind: "closed" });
      } else {
        setSubmitError(
          caught instanceof ApiError
            ? caught.message
            : "Não foi possível enviar a resposta.",
        );
      }
    } finally {
      setSending(false);
    }
  }

  function startCycle(size: typeof SHORT_SESSION_SIZE | typeof FULL_SESSION_SIZE) {
    if (!lesson.lesson_id) return;
    setCycle({ kind: "loading" });
    void api(`/api/v1/lessons/${lesson.lesson_id}/vocabulary-cycle/start`, {
      method: "POST",
      body: { size },
    })
      .then((payload) => {
        if (
          payload &&
          typeof payload === "object" &&
          (payload as { status?: string }).status === "no_vocabulary_due"
        ) {
          setFreeIndex(0);
          setFreeFeedback(null);
          setResponse("");
          setCycle({ kind: "no_due" });
          return;
        }
        if (isSliceSession(payload)) {
          const next = payload;
          setResponse("");
          finishedSession.current = null;
          setPending(null);
          setCycle(
            sessionIsOpen(next)
              ? { kind: "active", session: next }
              : { kind: "closed" },
          );
          return;
        }
        setCycle({ kind: "legacy" });
      })
      .catch((caught) => {
        setCycle({
          kind: "error",
          message: caught instanceof ApiError ? caught.message : "Não foi possível continuar.",
        });
      });
  }

  if (cycle.kind === "legacy") return <LegacyVocabulary lesson={lesson} />;
  if (cycle.kind === "loading") return <Loading label="Preparando prática de vocabulário" />;
  if (cycle.kind === "error") {
    return (
      <div className="panel p-6">
        <p role="alert" className="text-sm text-danger">{cycle.message}</p>
      </div>
    );
  }
  if (cycle.kind === "no_due") {
    const currentFree = freeActivities[freeIndex];
    if (!currentFree) {
      return (
        <div className="panel p-7 text-center" role="status">
          <SessionSummary
            total={freeActivities.length}
            completed={freeActivities.length}
            masteryState={null}
          />
          <p className="mt-2 text-xs text-text-secondary">
            Prática curta concluída sem alterar seu progresso de domínio.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {SESSION_SIZES.map((option, index) => (
              <Button
                key={option.size}
                variant={index === 0 ? undefined : "secondary"}
                onClick={() => startCycle(option.size)}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>
      );
    }
    const freeAck = activityIsAcknowledgement(currentFree.activity);
    return (
      <FocusFrame
        value={freeIndex + 1}
        max={freeActivities.length}
        label="Progresso da sessão"
        actionLabel={freeAck ? "Continuar" : "Verificar"}
        actionDisabled={!freeAck && !response.trim()}
        hideAction={Boolean(freeFeedback)}
        onAction={() => {
          if (freeAck) {
            setResponse("");
            setFreeIndex((idx) => idx + 1);
            return;
          }
          const selected = response.trim();
          const expected = currentFree.expected ?? "";
          const isCorrect = selected === expected;
          setFreeFeedback({
            is_correct: isCorrect,
            selected,
            correct_option: expected,
            why_correct: isCorrect
              ? "Significado adequado ao contexto."
              : `O significado esperado é ${expected}.`,
          });
        }}
      >
        <div className="panel p-7 sm:p-9">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <span className="tech-badge">Vocabulário em dia</span>
            <span className="text-xs text-text-secondary">
              Prática curta sem alterar o progresso de domínio
            </span>
          </div>
          <TeachingActivityBody
            key={`free-${freeIndex}`}
            activity={currentFree.activity}
            response={response}
            onResponse={setResponse}
            locked={Boolean(freeFeedback)}
            languageCode={lesson.target_language || lesson.language_code}
            supportVisibility={lesson.support_visibility}
          />
        </div>
        {freeFeedback && (
          <FeedbackSheet
            feedback={freeFeedback}
            canRetry={false}
            onContinue={() => {
              setFreeFeedback(null);
              setResponse("");
              setFreeIndex((idx) => idx + 1);
            }}
            onRetry={() => {}}
          />
        )}
      </FocusFrame>
    );
  }
  if (cycle.kind === "closed") {
    const finished = finishedSession.current;
    const finishedTotal = finished?.activities_total;
    const areas = finished?.session_progress?.areas ?? [];
    return (
      <div className="panel p-7 text-center" role="status">
        <SessionSummary
          total={finishedTotal}
          completed={finished?.session_progress?.completed}
          areas={areas}
          masteryState={finished?.mastery?.state}
          correct={numberField(finished, "correct_count")}
          masteredWords={numberField(finished, "mastered_words")}
          minutes={numberField(finished, "elapsed_minutes")}
        />
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {SESSION_SIZES.map((option, index) => (
            <Button
              key={option.size}
              variant={index === 0 ? undefined : "secondary"}
              onClick={() => startCycle(option.size)}
            >
              {option.label}
            </Button>
          ))}
        </div>
        <p className="mt-3 text-sm text-text-secondary">
          {SESSION_SIZES.map((option) => `${option.label}: cerca de ${option.minutes} min`).join(" · ")}. É
          estimativa, não medição.
        </p>
        {lesson.lesson_id && (
          <p className="mt-4 text-sm">
            <Link href={`/boletim/${lesson.lesson_id}`} className="text-primary hover:underline">
              Ver o boletim desta lição
            </Link>
          </p>
        )}
      </div>
    );
  }

  const activity = cycle.session.current_activity;
  if (!activity) return null;
  const acknowledgement = activityIsAcknowledgement(activity);
  const retryingSameActivity =
    Boolean(cycle.session.remediation) ||
    cycle.session.flow.phase === "needs_remediation" ||
    cycle.session.flow.phase === "retrying";
  const sessionProgress = cycle.session.session_progress;
  const completed = sessionProgress?.completed ?? cycle.session.flow.activity_cursor;
  const total = sessionProgress?.total ?? cycle.session.activities_total;
  return (
    <FocusFrame
      value={completed}
      max={total || 1}
      label="Progresso da sessão"
      actionLabel={acknowledgement ? "Continuar" : "Verificar"}
      actionDisabled={!acknowledgement && !response.trim()}
      loading={sending}
      hideAction={Boolean(pending)}
      onAction={() => void submitCycle()}
    >
      <div className="panel p-7 sm:p-9">
        <TeachingActivityBody
          key={`${cycle.session.flow.id}-${cycle.session.flow.activity_cursor}`}
          activity={activity}
          response={response}
          onResponse={setResponse}
          locked={sending || Boolean(pending)}
          languageCode={lesson.target_language || lesson.language_code}
          supportVisibility={lesson.support_visibility}
        />
        {cycle.session.answer_feedback && !retryingSameActivity && (
          <p className="mt-4 text-sm font-semibold text-text-primary">Correção da resposta anterior</p>
        )}
        <TeachingAnswerFeedback
          feedback={cycle.session.answer_feedback}
          showRetryNote={retryingSameActivity}
        />
        {submitError && (
          <p role="alert" className="mt-4 text-sm text-danger">{submitError}</p>
        )}
      </div>
      {pending?.answer_feedback && (
        <FeedbackSheet
          feedback={pending.answer_feedback}
          canRetry={retriesSameActivity(cycle.session, pending)}
          onContinue={() => applySession(pending)}
          onRetry={() => applySession(pending)}
        />
      )}
    </FocusFrame>
  );
}

function Grammar({
  lesson,
  onPracticeReady,
  onExecutionChange,
}: {
  lesson: GrammarLesson;
  onPracticeReady?: (ready: boolean) => void;
  onExecutionChange?: () => void;
}) {
  const nativeLanguage = useLearnerNativeLanguage();
  const exercises = lesson.exercises ?? [];
  const [index, setIndex] = useState(0);
  const [resolved, setResolved] = useState<boolean[]>(() => exercises.map(() => false));
  const [saveError, setSaveError] = useState("");
  const completed = useRef(false);
  const total = exercises.length;
  const safeIndex = total === 0 ? 0 : Math.min(index, total - 1);
  const exercise = exercises[safeIndex];
  const doneCount = resolved.filter(Boolean).length;
  const allResolved = total === 0 || doneCount === total;

  useEffect(() => {
    onPracticeReady?.(allResolved);
  }, [allResolved, onPracticeReady]);

  useEffect(() => {
    if (!allResolved || total === 0 || completed.current) return;
    completed.current = true;
    void (async () => {
      const saved = await completeLesson(lesson.lesson_id);
      if (!saved.ok) setSaveError(saved.message);
      onExecutionChange?.();
    })();
  }, [allResolved, total, lesson.lesson_id, onExecutionChange]);

  function markResolved(at: number) {
    setResolved((current) => {
      if (current[at]) return current;
      const next = [...current];
      next[at] = true;
      return next;
    });
  }

  return (
    <div className="max-w-3xl">
      <section>
        {lesson.logic_title ? (
          <BilingualText
            heading
            target={lesson.logic_title}
            native={supportText({
              nativeLanguage,
              native: lesson.logic_title_native,
            })}
            visibility={lesson.support_visibility}
          />
        ) : (
          <h2 className="section-title">Explicação</h2>
        )}
        <p className="mt-3 leading-7 text-text-primary">{lesson.explanation}</p>
        {(() => {
          const explanationSupport = supportText({ nativeLanguage, native: lesson.explanation_native });
          const visibility = resolveSupportVisibility(lesson.support_visibility);
          if (!explanationSupport || visibility === "off" || explanationSupport === lesson.explanation) return null;
          if (visibility === "expandable") {
            return (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-semibold text-primary">Ver apoio</summary>
                <p className="mt-2 text-sm leading-6 text-text-secondary">{explanationSupport}</p>
              </details>
            );
          }
          return <p className="mt-2 text-sm leading-6 text-text-secondary">{explanationSupport}</p>;
        })()}
        {lesson.patterns.length > 0 && (
          <ul className="mt-4 grid gap-2 text-sm">
            {lesson.patterns.map((pattern) => (
              <li key={pattern} className="border-l-2 border-primary pl-3">
                {pattern}
              </li>
            ))}
          </ul>
        )}
      </section>
      {lesson.examples.length > 0 && (
        <section className="mt-7">
          <h2 className="section-title">Exemplos</h2>
          <div className="mt-3 grid gap-3">
            {lesson.examples.map((example) => (
              <div key={example.sentence} className="panel p-4">
                <p className="font-medium">{example.sentence}</p>
                {supportText({
                  nativeLanguage,
                  native: example.translation_native,
                  legacyPortuguese: example.translation,
                }) && (
                  <p className="mt-1 text-sm text-text-secondary">
                    {supportText({
                      nativeLanguage,
                      native: example.translation_native,
                      legacyPortuguese: example.translation,
                    })}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
      {exercise && (
        <div className="mt-7 panel p-6">
          <p className="label">
            Atividade {safeIndex + 1} de {total}
          </p>
          <p className="mt-2 text-sm leading-6 text-text-secondary">
            Responda cada atividade desta etapa. O card de compreensão só abre
            quando esta sequência terminar.
          </p>
          <div className="mt-4 h-1.5 rounded-full bg-surface-elevated">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${(doneCount / total) * 100}%` }}
            />
          </div>
          <div className="mt-5">
            <ObjectiveChoice
              key={`${exercise.prompt}-${safeIndex}`}
              lessonId={lesson.lesson_id}
              index={safeIndex}
              surface="grammar"
              kind="exercise"
              question={{
                prompt: exercise.prompt,
                options: exercise.options,
                answer: exercise.answer,
                rationale: exercise.rationale,
                option_rationales: exercise.option_rationales,
              }}
              onEvaluated={() => markResolved(safeIndex)}
            />
          </div>
          {resolved[safeIndex] && safeIndex < total - 1 && (
            <div className="mt-5 flex justify-end">
              <Button
                onClick={() => {
                  setIndex((current) => Math.min(current + 1, total - 1));
                }}
              >
                Próxima atividade
              </Button>
            </div>
          )}
          {allResolved && (
            <p className="mt-5 text-sm font-semibold text-primary" role="status">
              Gramática desta etapa concluída. Agora você pode seguir para compreensão.
            </p>
          )}
          {saveError && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {saveError}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => {
                  void (async () => {
                    const saved = await completeLesson(lesson.lesson_id);
                    if (saved.ok) setSaveError("");
                    else setSaveError(saved.message);
                    onExecutionChange?.();
                  })();
                }}
              >
                Tentar novamente
              </button>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Questions({
  questions,
  lessonId,
  surface = "reading",
  onExecutionChange,
}: {
  questions: Array<{
    prompt: string;
    options: string[];
    answer: string;
    rationale?: string;
    option_rationales?: Record<string, string>;
  }>;
  lessonId?: string;
  surface?: string;
  onExecutionChange?: () => void;
}) {
  const [resolvedCount, setResolvedCount] = useState(0);
  const [saveError, setSaveError] = useState("");
  const seen = useState(() => new Set<number>())[0];

  return (
    <div className="grid gap-5">
      {questions.map((question, index) => (
        <div key={`${question.prompt}-${index}`} className="panel p-6">
          <ObjectiveChoice
            lessonId={lessonId}
            index={index}
            surface={surface}
            kind="question"
            question={question}
            onEvaluated={() => {
              if (seen.has(index)) return;
              seen.add(index);
              const next = resolvedCount + 1;
              setResolvedCount(next);
              onExecutionChange?.();
              if (next >= questions.length && lessonId) {
                void (async () => {
                  const saved = await completeLesson(lessonId);
                  if (!saved.ok) setSaveError(saved.message);
                })();
              }
            }}
          />
        </div>
      ))}
      {saveError && (
        <p role="alert" className="text-sm text-danger">
          {saveError}
        </p>
      )}
    </div>
  );
}

function Listening({
  lesson,
  onExecutionChange,
}: {
  lesson: ListeningLesson;
  onExecutionChange?: () => void;
}) {
  return (
    <div className="max-w-3xl">
      <AudioPlayer text={lesson.transcript} languageCode={lesson.language_code} />
      <p className="mt-2 text-xs text-text-secondary">
        Velocidade de fala: {lesson.speaking_rate}
      </p>
      <div className="mt-7">
        <Questions
          questions={lesson.questions}
          lessonId={lesson.lesson_id}
          surface="listening"
          onExecutionChange={onExecutionChange}
        />
      </div>
    </div>
  );
}

function Reading({
  lesson,
  onExecutionChange,
}: {
  lesson: ReadingLesson;
  onExecutionChange?: () => void;
}) {
  const paragraphs = useMemo(() => lesson.text.split(/\n+/).filter(Boolean), [lesson.text]);
  return (
    <div className="mx-auto grid max-w-3xl gap-8">
      <article className="panel p-6 sm:p-9">
        <p className="mb-5 label">
          Leitura · nível {lesson.level}
        </p>
        <h2 className="text-2xl font-semibold tracking-tight">{lesson.title}</h2>
        <div className="mt-6 space-y-5 text-[1.05rem] leading-8">
          {paragraphs.map((paragraph) => (
            <p key={paragraph.slice(0, 40)}>{paragraph}</p>
          ))}
        </div>
      </article>
      <aside className="border-t border-border pt-7">
        {lesson.glossary.length > 0 && (
          <>
            <h2 className="section-title">Glossário</h2>
            <dl className="mt-4 divide-y divide-border border-y border-border text-sm">
              {lesson.glossary.map((entry) => (
                <div key={entry.term} className="py-3">
                  <dt className="font-semibold">{entry.term}</dt>
                  <dd className="mt-1 text-text-secondary">{entry.translation}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        <div className="mt-5">
          <Questions
            questions={lesson.questions}
            lessonId={lesson.lesson_id}
            surface="reading"
            onExecutionChange={onExecutionChange}
          />
        </div>
      </aside>
    </div>
  );
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span>{label}</span>
        <span className="text-text-secondary tabular-nums">{percent}%</span>
      </div>
      <div className="h-2 rounded-full bg-surface-elevated">
        <div
          className={`h-full rounded-full ${percent >= 70 ? "bg-success" : percent >= 45 ? "bg-warning" : "bg-danger"}`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

function WritingFeedbackPanel({ feedback }: { feedback: WritingFeedback }) {
  if (feedback.status !== "assessed") {
    return (
      <div className="mt-6 rounded-xl border border-border bg-surface p-5" role="status">
        <h2 className="section-title">Não foi possível avaliar</h2>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          O texto enviado está vazio ou curto demais para qualquer análise.
        </p>
      </div>
    );
  }

  const heuristic = feedback.evaluated_by === "heuristic";
  const score = Math.round((feedback.normalized_score ?? 0) * 100);

  return (
    <div className="mt-6 grid gap-4" role="status">
      <div className="panel p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="section-title">
            {heuristic ? "Análise preliminar" : "Correção"}
          </h2>
          <span className="text-sm text-text-secondary">
            {feedback.word_count} {feedback.unit_label_pt ?? "palavras"}
            {feedback.within_range ? (
              <span className="ml-1 text-success">· dentro da faixa</span>
            ) : (
              <span className="ml-1 text-warning">
                · fora da faixa de {feedback.min_words}–{feedback.max_words}
              </span>
            )}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="text-3xl font-bold tabular-nums">{score}%</span>
          {feedback.estimated_level && !heuristic && (
            <span className="rounded-md bg-primary-soft px-2.5 py-1.5 text-xs font-semibold text-primary">
              Sustenta {feedback.estimated_level}
            </span>
          )}
          {heuristic && (
            <span className="text-xs font-semibold text-text-secondary">
              Sem correção gramatical completa
            </span>
          )}
        </div>

        {feedback.feedback && (
          <p className="mt-4 text-sm leading-6">{feedback.feedback}</p>
        )}

        {heuristic && (
          <p className="note mt-4 border-t border-border pt-3">
            Avaliação preliminar. Sem a IA conectada, o BeFluent mede extensão, segmentação
            em frases e variedade de palavras — não corrige gramática nem vocabulário.
            Isto não é uma avaliação linguística completa.
          </p>
        )}
      </div>

      {feedback.criteria.length > 0 && (
        <div className="panel grid gap-4 p-5">
          <h3 className="text-sm font-semibold">Por critério</h3>
          {feedback.criteria.map((item) => (
            <ScoreBar key={item.key} label={item.label} value={item.score} />
          ))}
        </div>
      )}

      {heuristic && feedback.metrics && (
        <div className="panel grid gap-2 p-5 text-sm">
          <h3 className="text-sm font-semibold">O que foi medido</h3>
          <div className="flex justify-between text-text-secondary">
            <span>Frases</span>
            <span className="tabular-nums">{feedback.metrics.sentences}</span>
          </div>
          <div className="flex justify-between text-text-secondary">
            <span>Palavras distintas</span>
            <span className="tabular-nums">
              {Math.round(feedback.metrics.lexical_diversity * 100)}%
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function Writing({
  lesson,
  onExecutionChange,
}: {
  lesson: WritingLesson;
  onExecutionChange?: () => void;
}) {
  const [text, setText] = useState("");
  const [feedback, setFeedback] = useState<WritingFeedback | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const counted = countLanguageUnits(text, lesson.language_code);
  const words = counted.count;
  const inRange = words >= lesson.min_words && words <= lesson.max_words;

  async function submit() {
    if (sending) return;
    setSending(true);
    setError("");
    setFeedback(null);
    try {
      const result = await api<WritingFeedback>("/api/v1/writing", {
        method: "POST",
        body: {
          language_code: lesson.language_code,
          prompt: lesson.prompt,
          content_text: text.trim(),
          target_level: lesson.level,
          min_words: lesson.min_words,
          max_words: lesson.max_words,
        },
      });
      setFeedback(result);
      if (lesson.lesson_id) {
        const saved = await completeLesson(lesson.lesson_id);
        if (!saved.ok) setError(saved.message);
      }
      onExecutionChange?.();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Não foi possível enviar o texto para correção.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="max-w-4xl">
      <div className="border-l-2 border-primary pl-5">
        <h2 className="section-title">Proposta</h2>
        <p className="mt-2 leading-7 text-text-secondary">{lesson.prompt}</p>
        <p className="mt-2 text-xs text-text-secondary">
          Entre {lesson.min_words} e {lesson.max_words} {counted.unitLabel}.
        </p>
      </div>
      {lesson.rubric_hints.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {lesson.rubric_hints.map((hint) => (
            <span
              key={hint}
              className="rounded-full bg-surface-elevated px-3 py-1 text-xs font-medium"
            >
              {hint}
            </span>
          ))}
        </div>
      )}
      <label className="mt-7 block text-sm font-medium" htmlFor="writing">
        Seu texto
      </label>
      <textarea
        id="writing"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setFeedback(null);
        }}
        className="mt-2 min-h-64 w-full rounded-xl border border-border bg-surface p-5 leading-7"
        placeholder="Escreva aqui…"
      />
      <div className="mt-3 flex items-center justify-between">
        <span className={`text-xs ${inRange ? "text-success" : "text-text-secondary"}`}>
          {words} {counted.unitLabel}
        </span>
        <Button
          disabled={!text.trim()}
          loading={sending}
          onClick={() => void submit()}
        >
          {sending ? "Corrigindo…" : "Enviar para correção"}
        </Button>
      </div>
      {error && (
        <p className="mt-4 rounded-lg border border-danger/25 bg-danger/5 p-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      {feedback && <WritingFeedbackPanel feedback={feedback} />}
    </div>
  );
}

function Review({ lesson }: { lesson: ReviewLesson }) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [finished, setFinished] = useState(false);
  const item = lesson.items[index];
  const remaining = Math.max(lesson.items.length - index, 0);
  const last = index >= lesson.items.length - 1;

  if (finished) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-border bg-surface p-8 text-center">
        <h2 className="text-xl font-semibold">Revisão concluída</h2>
        <p className="mt-3 text-sm text-text-secondary">
          Você passou por {lesson.items.length}{" "}
          {lesson.items.length === 1 ? "item" : "itens"} desta prática.
        </p>
        <Link
          href="/learn"
          className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-white"
        >
          Voltar para praticar
        </Link>
      </div>
    );
  }

  if (!item) return null;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-3 flex justify-between text-sm text-text-secondary">
        <span>
          {remaining} {remaining === 1 ? "item restante" : "itens restantes"}
        </span>
        <span>Nível {lesson.level}</span>
      </div>
      <p className="mb-3 text-xs text-text-secondary">
        Prática gerada (sem fila SRS). Itens salvos no vocabulário entram na revisão real.
      </p>
      <div className="panel p-8">
        <p className="label">
          Recupere da memória
        </p>
        <p className="mt-6 text-2xl font-semibold">{item.prompt}</p>
        {revealed ? (
          <div className="mt-6 border-t border-border pt-5">
            <p className="text-xl font-semibold text-primary">{item.answer}</p>
            <p className="mt-2 text-sm text-text-secondary">{item.hint}</p>
          </div>
        ) : (
          <p className="mt-4 text-sm text-text-secondary">Dica: {item.hint}</p>
        )}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        {!revealed ? (
          <Button onClick={() => setRevealed(true)}>Ver resposta</Button>
        ) : (
          <Button
            onClick={() => {
              if (last) {
                setFinished(true);
                return;
              }
              setIndex((i) => i + 1);
              setRevealed(false);
            }}
          >
            {last ? "Concluir" : "Próximo item"}
          </Button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function LessonContent({
  mode,
  lesson,
  onPracticeReady,
  onExecutionChange,
  enableVocabularyCycle = true,
  missionScenario,
  coachLanguageCode,
}: {
  mode: string;
  lesson: LessonEnvelope;
  /** Gramática só fica pronta depois de todas as atividades da etapa. */
  onPracticeReady?: (ready: boolean) => void;
  /** Recalcula no servidor se o bloco já pode ser concluído. */
  onExecutionChange?: () => void;
  /** O cronograma já recebe a sessão lexical no payload do bloco. */
  enableVocabularyCycle?: boolean;
  /** Cenário da missão, só quando a conversa nasce da Journey. */
  missionScenario?: string;
  coachLanguageCode?: string;
}) {
  switch (mode) {
    case "guided":
      return <Guided lesson={lesson as GuidedLesson} />;
    case "conversation":
      return (
        <Conversation
          lesson={lesson as ConversationLesson}
          missionScenario={missionScenario}
          coachLanguageCode={coachLanguageCode}
        />
      );
    case "voice":
      return (
        <Voice
          lesson={lesson as ConversationLesson}
          missionScenario={missionScenario}
          coachLanguageCode={coachLanguageCode}
        />
      );
    case "pronunciation":
      return <Pronunciation lesson={lesson as PronunciationLesson} />;
    case "vocabulary":
      return (
        <Vocabulary
          lesson={lesson as VocabularyLesson}
          enableCycle={enableVocabularyCycle}
        />
      );
    case "grammar":
      return (
        <Grammar
          lesson={lesson as GrammarLesson}
          onPracticeReady={onPracticeReady}
          onExecutionChange={onExecutionChange}
        />
      );
    case "listening":
      return (
        <Listening
          lesson={lesson as ListeningLesson}
          onExecutionChange={onExecutionChange}
        />
      );
    case "reading":
      return (
        <Reading
          lesson={lesson as ReadingLesson}
          onExecutionChange={onExecutionChange}
        />
      );
    case "writing":
      return (
        <Writing
          lesson={lesson as WritingLesson}
          onExecutionChange={onExecutionChange}
        />
      );
    case "review":
      return <Review lesson={lesson as ReviewLesson} />;
    default:
      return null;
  }
}
