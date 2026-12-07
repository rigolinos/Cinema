"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Clapperboard, LogOut, Minus, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PLATFORMS, type Platform } from "@/lib/ideas";
import { EMPTY_JEITO, HUMOR_STYLES, JEITO_COLUMNS, TONES, jeitoFromRow, jeitoSummary, jeitoToRow, type HumorStyle, type Jeito, type Tone } from "@/lib/jeito";
import { COMPANY } from "@/lib/legal";
import { cn } from "@/lib/utils";
import { InstallItem } from "@/components/gravai/instalar";
import { MemorySection } from "@/components/gravai/memoria";
import { PrivacySection } from "@/components/gravai/privacy-section";
import { ReportAi } from "@/components/gravai/denunciar";

const chip = (on: boolean) =>
  cn("min-h-11 rounded-full border border-input px-4 text-sm font-semibold", on && "border-foreground bg-foreground text-background");

const field =
  "min-h-12 w-full rounded-xl border border-input bg-card px-4 text-base outline-none focus:border-foreground";

export default function PerfilPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [niche, setNiche] = useState("");
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [jeito, setJeito] = useState<Jeito>(EMPTY_JEITO);
  const [jeitoOpen, setJeitoOpen] = useState(false); // fechado por padrão, para não encher o Perfil
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    createClient().auth.getUser().then(({ data }) => setEmail(data.user?.email ?? ""));
    createClient()
      .from("creator_profiles")
      .select(`display_name, niche, platforms, ${JEITO_COLUMNS}`)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        setName(data.display_name ?? "");
        setNiche(data.niche ?? "");
        setPlatforms((data.platforms ?? []) as Platform[]);
        setJeito(jeitoFromRow(data));
      });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    const { error } = await createClient()
      .from("creator_profiles")
      .upsert(
        { display_name: name.trim() || null, niche: niche.trim() || null, platforms, ...jeitoToRow(jeito) },
        { onConflict: "user_id" },
      );
    setStatus(error ? "error" : "saved");
  }

  function change(patch: Partial<Jeito>) {
    setJeito((j) => ({ ...j, ...patch }));
    setStatus("idle");
  }

  async function logout() {
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <p className="label-set text-muted-foreground">Perfil</p>
        <h1 className="font-display text-[32px]">{name.trim() || "Você"}</h1>
        {email && <p className="text-sm text-muted-foreground">{email}</p>}
      </header>

      <form onSubmit={save} className="flex flex-col gap-5 rounded-2xl bg-card p-4">
        <p className="text-sm leading-relaxed text-muted-foreground">
          O Gravaí usa estas respostas para sugerir ideias que combinem com você.
        </p>
        <div className="flex flex-col gap-2">
          <label htmlFor="nome" className="text-sm font-semibold">
            Como quer ser chamado
          </label>
          <input id="nome" value={name} onChange={(e) => { setName(e.target.value); setStatus("idle"); }} maxLength={80} className={field} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="nicho" className="text-sm font-semibold">
            Sobre o que é o seu perfil
          </label>
          <input
            id="nicho"
            value={niche}
            onChange={(e) => { setNiche(e.target.value); setStatus("idle"); }}
            maxLength={120}
            placeholder="Ex.: treino em casa"
            className={field}
          />
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">Onde você posta</legend>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(PLATFORMS) as Platform[]).map((p) => {
              const on = platforms.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setPlatforms((list) => (on ? list.filter((x) => x !== p) : [...list, p]));
                    setStatus("idle");
                  }}
                  className={chip(on)}
                >
                  {PLATFORMS[p]}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="flex flex-col gap-5 border-t border-border pt-5">
          <button
            type="button"
            aria-expanded={jeitoOpen}
            aria-controls="seu-jeito"
            onClick={() => setJeitoOpen((o) => !o)}
            className="flex min-h-12 items-center justify-between gap-3 text-left"
          >
            <span className="flex flex-col gap-0.5">
              <span className="text-base font-bold">Seu jeito</span>
              <span className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                {jeitoOpen ? "O Gravaí usa isso nas ideias e no roteiro. O que você pedir na hora vale mais." : (jeitoSummary(jeito) ?? "Opcional: ajuda a IA a acertar o seu humor e o seu tom")}
              </span>
            </span>
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-input" aria-hidden="true">
              {jeitoOpen ? <Minus className="size-5" strokeWidth={2} /> : <Plus className="size-5" strokeWidth={2} />}
            </span>
          </button>
          {jeitoOpen && (
            <div id="seu-jeito" className="flex flex-col gap-5">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">Que humor combina com você</legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(HUMOR_STYLES) as HumorStyle[]).map((h) => {
                const on = jeito.humor.includes(h);
                return (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={on}
                    onClick={() => change({ humor: on ? jeito.humor.filter((x) => x !== h) : [...jeito.humor, h] })}
                    className={chip(on)}
                  >
                    {HUMOR_STYLES[h].label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">Tom</legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(TONES) as Tone[]).map((t) => {
                const on = jeito.tone === t;
                return (
                  <button key={t} type="button" aria-pressed={on} onClick={() => change({ tone: on ? null : t })} className={chip(on)}>
                    {TONES[t]}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="flex flex-col gap-2">
            <label htmlFor="publico" className="text-sm font-semibold">
              Pra quem você fala
            </label>
            <input
              id="publico"
              value={jeito.audience}
              onChange={(e) => change({ audience: e.target.value })}
              maxLength={200}
              placeholder="Ex.: mães que trabalham fora"
              className={field}
            />
          </div>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-semibold">Assuntos delicados</legend>
            <p className="text-sm text-muted-foreground">Só entram se você deixar.</p>
            {([
              ["politics", "Política"],
              ["religion", "Religião"],
            ] as const).map(([key, label]) => (
              <div key={key} className="flex items-center justify-between gap-3">
                <span id={`assunto-${key}`} className="text-[15px]">{label}</span>
                <div role="group" aria-labelledby={`assunto-${key}`} className="flex gap-2">
                  <button type="button" aria-pressed={!jeito[key]} onClick={() => change({ [key]: false })} className={chip(!jeito[key])}>
                    Evitar
                  </button>
                  <button type="button" aria-pressed={jeito[key]} onClick={() => change({ [key]: true })} className={chip(jeito[key])}>
                    Pode
                  </button>
                </div>
              </div>
            ))}
            <label htmlFor="evitar" className="mt-1 text-sm font-semibold">
              Outros assuntos para evitar
            </label>
            <input
              id="evitar"
              value={jeito.avoid}
              onChange={(e) => change({ avoid: e.target.value })}
              maxLength={200}
              placeholder="Ex.: dieta, corpo"
              className={field}
            />
          </fieldset>
            </div>
          )}
        </div>
        <button
          type="submit"
          disabled={status === "saving"}
          className="min-h-12 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40"
        >
          {status === "saving" ? "Salvando…" : status === "saved" ? "Salvo" : "Salvar"}
        </button>
        {status === "saved" && (
          <p role="status" className="flex items-center gap-2 text-sm font-semibold">
            <Check className="size-4" strokeWidth={2.5} aria-hidden="true" />
            Salvo. Vou usar isso nas próximas ideias.
          </p>
        )}
        {status === "error" && (
          <p role="alert" className="text-sm text-destructive">
            Não deu para salvar. Confira a internet e tente de novo; se continuar, saia e entre de novo na conta.
          </p>
        )}
      </form>

      <Link href="/dashboard" className="flex min-h-14 items-center gap-3 rounded-2xl border border-border p-4">
        <Clapperboard className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span className="flex flex-col">
          <span className="font-bold">Modo produção</span>
          <span className="text-sm text-muted-foreground">Filmes e curtas: decupagem, elenco e ordem do dia</span>
        </span>
      </Link>

      <a href={COMPANY.instagram} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center gap-3 rounded-2xl border border-border p-4">
        <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <path d="M17 7h.01" />
        </svg>
        <span className="flex flex-col">
          <span className="font-bold">Siga o Gravaí no Instagram</span>
          <span className="text-sm text-muted-foreground">{COMPANY.instagramHandle}: dicas de formato e roteiro</span>
        </span>
      </a>

      <MemorySection />

      <InstallItem />

      <PrivacySection />

      <ReportAi area="outro" content="" label="Denunciar uma resposta da IA" />

      <button type="button" onClick={logout} className="flex min-h-12 items-center gap-2 self-start font-semibold text-muted-foreground">
        <LogOut className="size-5" strokeWidth={1.75} aria-hidden="true" />
        Sair
      </button>
    </div>
  );
}
