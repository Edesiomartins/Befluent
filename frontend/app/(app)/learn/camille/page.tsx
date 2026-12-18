"use client";

import { CamilleLesson } from "@/components/camille-lesson";
import { useActiveLanguage } from "@/hooks/use-active-language";

export default function CamillePage() {
  const { code, resolved } = useActiveLanguage();
  if (!resolved) return <p className="panel p-6">Carregando o idioma ativo…</p>;
  if (code !== "fr") {
    return (
      <div className="panel p-6">
        <h1 className="section-title">Café des Arts</h1>
        <p className="mt-2 text-text-secondary">Esta aula piloto está disponível quando o francês é o idioma ativo.</p>
      </div>
    );
  }
  return <CamilleLesson />;
}
