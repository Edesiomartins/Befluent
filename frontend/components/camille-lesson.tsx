"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AudioPlayer } from "@/components/study";
import { Button } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

type Line = { speaker: string; text: string };

type Screen = {
  kind: string;
  kicker: string;
  title: string;
  body: string;
  lines?: Line[];
  translation?: string;
  transcript?: string;
  hide_text?: boolean;
  options?: string[];
  words?: string[];
  placeholder?: string;
  hint?: string;
  action: string;
};

type SummaryItem = { title: string; label: string; channel?: string };

type CamilleState = {
  lesson_id: string;
  resumed: boolean;
  stage: number;
  stage_count: number;
  finished: boolean;
  feedback: { ok: boolean; message: string } | null;
  screen: Screen;
  summary: {
    items: SummaryItem[];
    with_help: number;
    without_help: number;
    written: number;
    spoken: number;
    review: string;
    mastery: boolean;
  } | null;
};

function speakDialogue(lines: Line[], rate: number, onMissing: () => void) {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    onMissing();
    return;
  }
  const voices = window.speechSynthesis.getVoices().filter((voice) => voice.lang.toLowerCase().startsWith("fr"));
  window.speechSynthesis.cancel();
  lines.forEach((line, index) => {
    const utterance = new SpeechSynthesisUtterance(line.text);
    utterance.lang = "fr-FR";
    utterance.rate = rate;
    if (voices.length) utterance.voice = voices[index % voices.length];
    utterance.onerror = () => onMissing();
    window.speechSynthesis.speak(utterance);
  });
}

export function CamilleLesson() {
  const [state, setState] = useState<CamilleState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [showText, setShowText] = useState(false);
  const [soundNote, setSoundNote] = useState("");
  const [micNote, setMicNote] = useState("");
  const [recording, setRecording] = useState(false);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  async function load() {
    setError("");
    try {
      const next = await api<CamilleState>("/api/v1/practice/camille/start", { method: "POST" });
      setState(next);
      setDraft("");
      setPicked([]);
      setShowText(false);
      setMicNote("");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Não foi possível abrir a aula da Camille.");
    }
  }

  useEffect(() => {
    void load();
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (localUrl) URL.revokeObjectURL(localUrl);
      window.speechSynthesis?.cancel();
    };
    // A abertura acontece uma vez; a retomada vem do servidor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function send(path: string, body?: Record<string, string>) {
    if (!state || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await api<CamilleState>(path, {
        method: "POST",
        body: { lesson_id: state.lesson_id, ...body },
      });
      setState(next);
      setDraft("");
      setPicked([]);
      setShowText(false);
      setMicNote("");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Não foi possível salvar esta etapa.");
    } finally {
      setBusy(false);
    }
  }

  async function markHelp() {
    if (!state) return;
    try {
      const next = await api<CamilleState>("/api/v1/practice/camille/help", {
        method: "POST",
        body: { lesson_id: state.lesson_id },
      });
      setState(next);
    } catch {
      setSoundNote("A ajuda ficou só nesta tela. A resposta ainda pode ser enviada.");
    }
  }

  async function startRecording() {
    setMicNote("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMicNote("Microfone indisponível. Use a prática escrita abaixo.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (!blob.size) {
          setMicNote("Gravação vazia. Tente de novo ou escreva a resposta.");
          return;
        }
        if (localUrl) URL.revokeObjectURL(localUrl);
        setLocalUrl(URL.createObjectURL(blob));
        setMicNote("Ouça sua voz. A gravação fica só neste aparelho e não recebe nota.");
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      window.setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
        setRecording(false);
      }, 30000);
    } catch {
      setMicNote("Microfone indisponível. Use a prática escrita abaixo.");
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    setRecording(false);
  }

  if (error && !state) {
    return (
      <div className="panel p-6">
        <p role="alert">{error}</p>
        <Button className="mt-4" onClick={() => void load()}>Tentar de novo</Button>
      </div>
    );
  }

  if (!state) return <p className="panel p-6">Abrindo o Café des Arts…</p>;

  const screen = state.screen;
  const progress = Math.round(((state.stage + 1) / state.stage_count) * 100);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href="/learn" className="text-sm font-semibold text-primary">Voltar ao estúdio</Link>
        <p className="text-sm text-text-secondary">Etapa {state.stage + 1} de {state.stage_count}</p>
      </div>
      <div className="mb-4 h-2 overflow-hidden rounded-full bg-surface-elevated" aria-hidden>
        <div className="h-full bg-primary" style={{ width: `${progress}%` }} />
      </div>

      <article className="overflow-hidden rounded-3xl border border-border bg-surface shadow-sm">
        <header className="bg-[var(--command-bg)] px-6 py-6 text-white">
          <p className="text-xs font-semibold tracking-[0.14em] text-[#93c5fd]">FRANCÊS · A1</p>
          <h1 className="mt-2 font-serif text-4xl" lang="fr">Café des Arts</h1>
          <p className="mt-2 text-sm text-[var(--command-muted)]">Paris · Com Camille · prática livre</p>
        </header>

        <section className="p-6 sm:p-8">
          <p className="label">{screen.kicker}</p>
          <h2 className="section-title mt-2" tabIndex={-1}>{screen.title}</h2>
          <p className="mt-3 text-text-secondary">{screen.body}</p>

          {screen.lines?.map((line) => (
            <div key={`${line.speaker}-${line.text}`} className="mt-4 rounded-2xl bg-surface-soft p-4">
              <p className="text-xs font-semibold text-text-secondary">{line.speaker}</p>
              {(!screen.hide_text || showText || state.feedback?.ok) && (
                <p className="mt-1 text-lg" lang="fr">{line.text}</p>
              )}
              <div className="mt-3">
                <AudioPlayer text={line.text} languageCode="fr" variant="compact" label="Ouvir" />
              </div>
            </div>
          ))}

          {screen.lines && screen.lines.length > 1 && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => speakDialogue(screen.lines || [], 0.92, () => setSoundNote("Áudio indisponível. Use o texto em francês para continuar."))}>
                Ouvir o diálogo
              </Button>
              <Button type="button" variant="secondary" onClick={() => speakDialogue(screen.lines || [], 0.68, () => setSoundNote("Áudio indisponível. Use o texto em francês para continuar."))}>
                Ouvir devagar
              </Button>
            </div>
          )}

          {screen.transcript && (
            <details className="mt-4" onToggle={(event) => { if (event.currentTarget.open) void markHelp(); }}>
              <summary>Ler a transcrição</summary>
              <p className="mt-2" lang="fr">{screen.transcript}</p>
            </details>
          )}
          {screen.translation && (
            <details className="mt-3" onToggle={(event) => { if (event.currentTarget.open) void markHelp(); }}>
              <summary>Mostrar tradução</summary>
              <p className="mt-2">{screen.translation}</p>
            </details>
          )}
          {screen.hide_text && (
            <button type="button" className="mt-3 text-sm font-semibold text-primary" onClick={() => { setShowText(true); void markHelp(); }}>
              Mostrar o texto
            </button>
          )}
          {screen.hint && (
            <details className="mt-4" onToggle={(event) => { if (event.currentTarget.open) void markHelp(); }}>
              <summary>Preciso de uma dica</summary>
              <p className="mt-2" lang="fr">{screen.hint}</p>
            </details>
          )}

          {screen.options && (
            <div className="mt-5 grid gap-2">
              {screen.options.map((option) => (
                <Button
                  key={option}
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void send("/api/v1/practice/camille/answer", { answer: option, channel: "choice" })}
                >
                  {option}
                </Button>
              ))}
            </div>
          )}

          {screen.words && (
            <div className="mt-5">
              <p className="min-h-12 rounded-2xl border border-border px-4 py-3 text-lg" lang="fr">
                {picked.join(" ") || "…"}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {screen.words.map((word) => (
                  <Button
                    key={word}
                    type="button"
                    variant="secondary"
                    disabled={busy || picked.includes(word)}
                    onClick={() => setPicked((current) => [...current, word])}
                  >
                    {word}
                  </Button>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="ghost" onClick={() => { setPicked([]); void markHelp(); }}>Refazer</Button>
                <Button type="button" disabled={busy || picked.length === 0} onClick={() => void send("/api/v1/practice/camille/answer", { answer: picked.join(" "), channel: "order" })}>
                  Conferir
                </Button>
              </div>
            </div>
          )}

          {(screen.kind === "produce" || screen.kind === "converse") && (
            <div className="mt-5 space-y-3">
              {screen.kind === "produce" && (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" onClick={() => (recording ? stopRecording() : void startRecording())}>
                    {recording ? "Parar gravação" : "Gravar minha voz"}
                  </Button>
                </div>
              )}
              {localUrl && screen.kind === "produce" && <audio className="w-full" controls src={localUrl} />}
              {micNote && <p role="status" className="text-sm text-text-secondary">{micNote}</p>}
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send("/api/v1/practice/camille/answer", { answer: draft, channel: "written" });
                }}
              >
                <label className="block text-sm font-medium" htmlFor="camille-answer">
                  {screen.kind === "produce" ? "Ou escreva sua apresentação" : "Sua resposta em francês"}
                </label>
                <input
                  id="camille-answer"
                  className="w-full rounded-xl border border-border bg-surface px-4 py-3"
                  lang="fr"
                  value={draft}
                  maxLength={120}
                  autoComplete="off"
                  placeholder={screen.placeholder}
                  onChange={(event) => setDraft(event.target.value)}
                />
                <Button type="submit" disabled={busy || !draft.trim()}>Responder</Button>
              </form>
            </div>
          )}

          {soundNote && <p role="status" className="mt-4 text-sm text-text-secondary">{soundNote}</p>}
          {state.feedback && (
            <p role="status" className={`mt-4 rounded-xl px-4 py-3 ${state.feedback.ok ? "bg-[var(--success-soft)]" : "bg-[var(--warning-soft)]"}`}>
              {state.feedback.message}
            </p>
          )}
          {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}

          {screen.kind === "teach" || screen.kind === "listen" ? (
            <Button className="mt-6" disabled={busy} onClick={() => void send("/api/v1/practice/camille/advance")}>
              {screen.action}
            </Button>
          ) : null}

          {state.summary && (
            <div className="mt-6 space-y-3">
              <p>Com ajuda: {state.summary.with_help}. Sem ajuda: {state.summary.without_help}. Por escrito: {state.summary.written}.</p>
              {state.summary.items.map((item) => (
                <p key={item.title}>{item.title} · {item.label}</p>
              ))}
              <p className="text-sm text-text-secondary">{state.summary.review}</p>
              <p className="text-sm text-text-secondary">O resumo não mede pronúncia nem proficiência. Concluir a aula não marca domínio.</p>
              <div className="flex flex-wrap gap-3">
                <Link href="/learn/review" className="font-semibold text-primary">Abrir a revisão</Link>
                <Button type="button" disabled={busy} onClick={() => void send("/api/v1/practice/camille/restart")}>
                  Praticar novamente
                </Button>
              </div>
            </div>
          )}
        </section>
      </article>
      <p className="mt-4 text-sm text-text-secondary">
        Esta prática não altera o nível nem o cronograma. A etapa e a ordem das alternativas ficam salvas na sua conta. Gravações não são armazenadas.
      </p>
    </div>
  );
}
