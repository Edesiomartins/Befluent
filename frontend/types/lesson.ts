/** Contratos da API de lições adaptadas (POST /api/v1/lessons/generate). */

export type LessonEnvelope = {
  mode: string;
  provider: "mock" | "openrouter" | "curated_library" | string;
  model?: string | null;
  language_code: string;
  /** Idioma estudado. Igual a language_code quando o contrato novo está ativo. */
  target_language?: string | null;
  native_language?: string | null;
  /** Nível usado para calibrar esta lição (da competência, quando avaliada). */
  level: string;
  overall_level: string;
  skill: string | null;
  skill_label: string | null;
  level_source: string;
  level_is_estimated: boolean;
  support_visibility?: string | null;
  lesson_id?: string;
  study_session_id?: string;
  title: string;
  objective: string;
  /** Trecho no idioma estudado, quando o objetivo traz os dois papéis. */
  objective_target?: string | null;
  /** Instrução na língua nativa, quando o backend já a separou. */
  objective_native?: string | null;
  /** A biblioteca curada desta competência não tem atividade nova. */
  exhausted?: boolean;
  selection_trace?: { exhaustion?: string | null } | null;
};

export type VocabularyLesson = LessonEnvelope & {
  items: Array<{
    term: string;
    translation: string;
    example: string;
    example_translation: string;
    usage_note: string;
    /** Forma da frase, só quando é diferente do termo. Opcional. */
    example_form?: string | null;
    /** Nota curta dessa forma. Opcional. Não é inferida na tela. */
    form_note?: string | null;
  }>;
};

export type GrammarLesson = LessonEnvelope & {
  explanation: string;
  /** Apoio da explicação na língua nativa, quando o backend enviar. */
  explanation_native?: string | null;
  /** Título pedagógico na língua estudada. Ex.: "La logique". */
  logic_title?: string | null;
  logic_title_native?: string | null;
  /** prominent | discreet | spot | expandable | off. Sem isto, o apoio fica discreto. */
  support_visibility?: string | null;
  patterns: string[];
  examples: Array<{ sentence: string; translation: string; translation_native?: string | null }>;
  exercises: Array<{
    prompt: string;
    options: string[];
    answer: string;
    rationale: string;
    option_rationales?: Record<string, string>;
  }>;
};

export type ReadingLesson = LessonEnvelope & {
  text: string;
  note?: string;
  glossary: Array<{ term: string; translation: string }>;
  questions: Array<{ prompt: string; options: string[]; answer: string }>;
};

export type ListeningLesson = LessonEnvelope & {
  transcript: string;
  speaking_rate: string;
  note?: string;
  questions: Array<{ prompt: string; options: string[]; answer: string }>;
};

export type WritingLesson = LessonEnvelope & {
  prompt: string;
  min_words: number;
  max_words: number;
  rubric_hints: string[];
  useful_expressions: string[];
};

export type ConversationLesson = LessonEnvelope & {
  situation: string;
  situation_native?: string | null;
  opening: string;
  opening_translation: string;
  suggested_replies: string[];
  target_expressions: string[];
};

export type PronunciationLesson = LessonEnvelope & {
  focus_sounds: Array<{ sound: string; why_hard: string; how_to_produce: string }>;
  target_phrases: Array<{ phrase: string; translation: string; focus: string }>;
};

export type GuidedLesson = LessonEnvelope & {
  steps: Array<{
    title: string;
    explanation: string;
    example: string;
    example_translation: string;
  }>;
  check_question: string;
};

export type ReviewLesson = LessonEnvelope & {
  items: Array<{ prompt: string; answer: string; hint: string }>;
};

export type LessonModesResponse = {
  language_code: string;
  level: string;
  level_source: string;
  level_is_estimated: boolean;
  weakest_skills: Array<{ skill: string; label: string }>;
  recommended_modes: string[];
  modes: Array<{
    mode: string;
    skill: string | null;
    skill_label: string | null;
    level: string;
    recommended: boolean;
  }>;
};

/** Devolutiva da correção de escrita (POST /api/v1/writing). */
export type WritingFeedback = {
  id: string | null;
  status: "assessed" | "not_evaluated";
  evaluated_by: "ai" | "heuristic";
  normalized_score?: number;
  score?: number | null;
  target_level?: string;
  estimated_level?: string;
  word_count: number;
  unit?: "words" | "characters";
  unit_label_pt?: string;
  min_words: number;
  max_words: number;
  within_range: boolean;
  criteria: Array<{ key: string; label: string; score: number }>;
  feedback?: string;
  notice?: string;
  reason?: string;
  metrics?: {
    chars: number;
    tokens: number;
    sentences: number;
    lexical_diversity: number;
  };
};
