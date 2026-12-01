"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Folha } from "@/components/gravai/folha";
import { saveOwnIdeas } from "@/components/gravai/guardar";
import { addAllToFolder, useFolders } from "@/components/gravai/pastas";
import { NOTES_MAX_CHARS, type NoteIdea } from "@/lib/notas";
import { cn } from "@/lib/utils";

interface Preview {
  ideas: NoteIdea[];
  left: string[];
  by: "ia" | "linhas";
}

const chip = "flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-input px-4 text-sm font-semibold";
const chipOn = "border-foreground bg-foreground text-background";

// Colar do bloco de notas: a pessoa cola tudo, a IA separa as ideias sem reescrever, e ela escolhe quais guardar.
export function ColarNotas({ folderId, onClose }: { folderId?: string; onClose: () => void }) {
  const folders = useFolders();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [keep, setKeep] = useState<boolean[]>([]);
  const [folder, setFolder] = useState<string | null>(folderId ?? null);
  const [done, setDone] = useState<number | null>(null);

  async function split() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/notas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as (Preview & { error?: string }) | null;
    setBusy(false);
    if (!res?.ok || !data?.ideas) return setError(data?.error ?? "Não deu para separar agora. Tente de novo.");
    if (data.ideas.length === 0) return setError("Não achei nenhuma ideia nesse texto.");
    setPreview(data);
    setKeep(data.ideas.map(() => true));
  }

  async function save() {
    if (!preview) return;
    const chosen = preview.ideas.filter((_, i) => keep[i]);
    setBusy(true);
    setError(null);
    const saved = await saveOwnIdeas(chosen);
    if (saved && folder) await addAllToFolder("ideia", saved.map((s) => s.id), folder);
    setBusy(false);
    if (!saved) return setError("Não deu para guardar. Tente de novo.");
    setDone(saved.length);
  }

  const count = keep.filter(Boolean).length;
  const folderName = folders?.folders.find((f) => f.id === folder)?.name;

  return (
    <Folha title="Colar do bloco de notas" summary={preview && done === null ? `${preview.ideas.length} ideias encontradas` : undefined} onClose={onClose}>
      <div className="flex flex-col gap-4 px-2 pb-2">
        {done !== null ? (
          <>
            <p role="status" className="text-[15px] leading-relaxed">
              {done === 1 ? "1 ideia guardada" : `${done} ideias guardadas`}
              {folderName ? ` em ${folderName}` : ""}.
            </p>
            <button type="button" onClick={onClose} className="min-h-12 rounded-full bg-primary font-bold text-primary-foreground">
              Ver as ideias
            </button>
          </>
        ) : !preview ? (
          <>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Suas anotações</span>
              <textarea
                autoFocus
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setError(null);
                }}
                rows={9}
                maxLength={NOTES_MAX_CHARS}
                placeholder="Cole aqui o texto do bloco de notas, do jeito que está"
                className="w-full resize-none rounded-xl border border-input bg-background px-3.5 py-3 text-base leading-relaxed outline-none focus:border-foreground"
              />
            </label>
            <p className="text-sm leading-relaxed text-muted-foreground">O texto passa pela IA só para separar as ideias. Ela não muda o que você escreveu, e nada é guardado antes de você escolher.</p>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <button type="button" onClick={split} disabled={busy || text.trim().length < 8} className="min-h-12 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40">
              {busy ? "Separando…" : "Separar as ideias"}
            </button>
          </>
        ) : (
          <>
            {preview.by === "linhas" && <p className="text-sm leading-relaxed text-muted-foreground">A IA não respondeu desta vez, então separei pelas linhas. Confira antes de guardar.</p>}
            {folders && folders.folders.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-sm font-semibold">Guardar na pasta</span>
                <div role="group" aria-label="Pasta" className="-mx-2 flex gap-2 overflow-x-auto px-2 pb-1 [scrollbar-width:none]">
                  <button type="button" aria-pressed={folder === null} onClick={() => setFolder(null)} className={cn(chip, folder === null && chipOn)}>
                    Sem pasta
                  </button>
                  {folders.folders.map((f) => (
                    <button key={f.id} type="button" aria-pressed={folder === f.id} onClick={() => setFolder(f.id)} className={cn(chip, folder === f.id && chipOn)}>
                      {f.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground">Desmarque o que não quiser guardar.</span>
              <button type="button" onClick={() => setKeep(keep.map(() => count < keep.length))} className="min-h-11 shrink-0 text-sm font-semibold underline">
                {count < keep.length ? "Marcar todas" : "Desmarcar todas"}
              </button>
            </div>
            <ul className="flex flex-col gap-2">
              {preview.ideas.map((idea, i) => (
                <li key={i}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={keep[i]}
                    aria-label={idea.title}
                    onClick={() => setKeep(keep.map((k, j) => (j === i ? !k : k)))}
                    className={cn("flex w-full items-start gap-3 rounded-xl border p-3 text-left", keep[i] ? "border-input" : "border-transparent opacity-50")}
                  >
                    <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border-2", keep[i] ? "border-foreground bg-foreground text-background" : "border-input")}>
                      {keep[i] && <Check className="size-4" strokeWidth={2.5} aria-hidden="true" />}
                    </span>
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="font-bold leading-snug">{idea.title}</span>
                      <span className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{idea.text}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {preview.left.length > 0 && (
              <details className="text-sm text-muted-foreground">
                <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Ficaram de fora ({preview.left.length})</summary>
                <p className="whitespace-pre-line leading-relaxed">{preview.left.join("\n")}</p>
              </details>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="sticky bottom-0 flex flex-col gap-1 bg-card pt-2">
              <button type="button" onClick={save} disabled={busy || count === 0} className="min-h-12 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40">
                {busy ? "Guardando…" : count === 1 ? "Guardar 1 ideia" : `Guardar ${count} ideias`}
              </button>
              <button type="button" onClick={() => setPreview(null)} className="min-h-11 text-sm font-semibold text-muted-foreground">
                Voltar ao texto
              </button>
            </div>
          </>
        )}
      </div>
    </Folha>
  );
}
