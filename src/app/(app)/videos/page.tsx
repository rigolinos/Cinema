"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Clapperboard, FolderPlus, MoreHorizontal, Plus } from "lucide-react";
import { Folha } from "@/components/gravai/folha";
import {
  BackToFolders,
  FolderList,
  FolderMenu,
  LibraryChips,
  LibraryIcon,
  LibraryTop,
  PickSheet,
  SheetAction,
  useDeleteFolder,
  useFolders,
  type LibraryView,
} from "@/components/gravai/pastas";
import { InviteCard, VideoCard, type VideoRow } from "@/components/gravai/video-card";
import { createClient } from "@/lib/supabase/client";
import { withInvites, type InviteRow } from "@/lib/convites";
import { isEmptyDraft, videoTab, type VideoTab } from "@/lib/meus-videos";
import { folderCounts, foldersOf, matchesSearch } from "@/lib/pastas";
import { SlateTabs } from "@/components/gravai/slate-tabs";

const TABS: [VideoTab, string][] = [
  ["criando", "Criando"],
  ["prontos", "Prontos"],
  ["gravados", "Gravados"],
];

const EMPTY: Record<VideoTab, string> = {
  criando: "Nenhum vídeo em criação. Toque em Novo vídeo para começar.",
  prontos: "Quando o roteiro e os planos de um vídeo ficarem prontos, ele espera aqui pelo dia de gravar.",
  gravados: "Quando você gravar um vídeo, ele aparece aqui. Se gravou sem o passo a passo, use Já gravei no menu ⋯ do vídeo.",
  arquivados: "Nada no arquivo. Use Arquivar no menu ⋯ para tirar um vídeo da frente sem apagar.",
};

// Vídeos (aba do menu): todos, separados por situação, com arquivar, apagar e limpar rascunhos vazios.
// Como nas ideias guardadas: lupa e + no topo, Todos ou Pastas, e a pasta aberta como página.
export default function MeusVideosPage() {
  const [videos, setVideos] = useState<VideoRow[] | null>(null);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [tab, setTab] = useState<VideoTab>("criando");
  const [cleaning, setCleaning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [chosenView, setView] = useState<LibraryView>({ at: "todas" });
  const [open, setOpen] = useState<null | "mais" | "menu" | "escolher">(null);
  const [creating, setCreating] = useState(false);
  const folders = useFolders();
  const { remove: removeFolder, sheet: folderSheet } = useDeleteFolder();
  const folder = chosenView.at === "pasta" ? folders?.folders.find((f) => f.id === chosenView.id) : undefined;
  // A pasta aberta foi apagada: volta para a lista de pastas.
  const view: LibraryView = chosenView.at === "pasta" && folders && !folder ? { at: "pastas" } : chosenView;
  const goTo = (v: LibraryView) => {
    setView(v);
    setQuery("");
    setCreating(false);
  };

  const load = useCallback(() => {
    const db = createClient();
    Promise.all([db.from("videos").select("*").order("updated_at", { ascending: false }), db.rpc("my_invites")]).then(([v, i]) => {
      setInvites((i.data ?? []) as InviteRow[]);
      setVideos((v.data ?? []) as VideoRow[]);
    });
  }, []);

  useEffect(load, [load]);

  async function cleanEmpty() {
    setCleaning(true);
    setNotice(null);
    const { data, error } = await createClient().rpc("delete_empty_drafts", { p_keep_minutes: 0 });
    setCleaning(false);
    if (error) {
      setNotice("Não deu para limpar agora. Tente de novo.");
      return;
    }
    setNotice(data === 1 ? "1 rascunho vazio apagado." : `${data} rascunhos vazios apagados.`);
    // O banco é quem sabe o que estava vazio de verdade (inclusive sem ideias sugeridas): recarrega.
    load();
  }

  // Busca e pasta valem para todas as abas; os convites não entram em pastas (o vídeo é de outra pessoa).
  const folderIds = view.at === "pasta" ? view.id : null;
  const fits = (v: VideoRow) => (!folderIds || foldersOf("video", v.id, folders?.items ?? []).includes(folderIds)) && matchesSearch(query, v.title, v.hook, v.situation);
  const fitsInvite = (i: InviteRow) => !folderIds && matchesSearch(query, i.title);
  const mine = (videos ?? []).filter(fits);
  const theirs = invites.filter(fitsInvite);
  const counts = Object.fromEntries((["criando", "prontos", "gravados", "arquivados"] as VideoTab[]).map((t) => [t, [...mine, ...theirs].filter((v) => videoTab(v) === t).length])) as Record<VideoTab, number>;
  // Buscando, a resposta vem de todas as abas (menos o arquivo): ninguém sabe em que aba o vídeo está.
  // Dentro de uma pasta também: a pasta mostra os vídeos dela, sem abas.
  const searching = query.trim() !== "";
  const flat = searching || Boolean(folderIds);
  const listing = view.at !== "pastas" || searching;
  const inView = (t: VideoTab) => (flat ? t !== "arquivados" : t === tab);
  const shown = withInvites(mine.filter((v) => inView(videoTab(v))), theirs.filter((i) => inView(videoTab(i))));
  const live = useMemo(() => (videos ?? []).filter((v) => !v.archived_at), [videos]);
  const perFolder = useMemo(() => folderCounts("video", folders?.items ?? [], new Set(live.map((v) => v.id))), [folders, live]);
  const empties = (videos ?? []).filter((v) => !v.archived_at && isEmptyDraft(v)).length;

  return (
    <div className="flex flex-col gap-5">
      {folderSheet}
      <LibraryTop
        eyebrow={folder ? "Pasta" : undefined}
        title={folder?.name ?? "Vídeos"}
        back={folder ? <BackToFolders onClick={() => goTo({ at: "pastas" })} /> : undefined}
        search={{ label: folder ? `Buscar em ${folder.name}` : "Buscar nos vídeos", value: query, onChange: setQuery }}
      >
        <LibraryIcon label={folder ? `Mais opções em ${folder.name}` : "Novo vídeo ou pasta"} onClick={() => setOpen(folder ? "menu" : "mais")}>
          {folder ? <MoreHorizontal className="size-5" strokeWidth={1.75} aria-hidden="true" /> : <Plus className="size-5" strokeWidth={1.75} aria-hidden="true" />}
        </LibraryIcon>
      </LibraryTop>

      {videos && videos.length > 0 && !folder && (
        <LibraryChips all="Todos" total={live.length} folders={folders?.folders.length ?? 0} view={view.at === "pastas" ? "pastas" : "todas"} onChange={(v) => goTo({ at: v })} />
      )}

      {!listing && <FolderList unit={["vídeo", "vídeos"]} counts={perFolder} onOpen={goTo} creating={creating} onCreating={setCreating} />}

      {listing && (flat ? (
        <p className="label-set text-muted-foreground">{shown.length === 1 ? "1 vídeo" : `${shown.length} vídeos`}{searching ? (shown.length === 1 ? " encontrado" : " encontrados") : ""}</p>
      ) : (
        <SlateTabs
          label="Situação dos vídeos"
          items={TABS.map(([t, label]) => ({ id: t, label, count: videos ? counts[t] : undefined }))}
          value={tab}
          onChange={setTab}
        />
      ))}

      {listing && !flat && tab === "criando" && empties > 0 && (
        <button type="button" onClick={cleanEmpty} disabled={cleaning} className="flex min-h-11 items-center self-start text-sm font-semibold underline disabled:opacity-40">
          {cleaning ? "Limpando…" : `Limpar rascunhos vazios (${empties})`}
        </button>
      )}
      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}

      {videos === null && <p className="label-set text-muted-foreground">Carregando…</p>}
      {listing && !flat && tab === "arquivados" && <h2 className="label-set text-muted-foreground">Arquivo</h2>}
      {listing && videos && shown.length === 0 && (
        <div className="flex flex-col items-start gap-3 rounded-2xl bg-card p-4">
          <p className="text-sm leading-relaxed text-muted-foreground">
            {searching ? `Nenhum vídeo com “${query.trim()}”${folder ? ` em ${folder.name}` : ""}.` : folder ? "Nada nesta pasta ainda." : EMPTY[tab]}
          </p>
          {folder && !searching && live.length > 0 && (
            <button type="button" onClick={() => setOpen("escolher")} className="min-h-11 rounded-full border border-foreground px-5 text-sm font-bold">
              Escolher vídeos
            </button>
          )}
        </div>
      )}

      {listing && (
        <div className="flex flex-col gap-2.5">
          {shown.map((item) =>
            item.kind === "invite" ? (
              <InviteCard key={item.row.token} invite={item.row} onRemove={() => setInvites((list) => list.filter((x) => x.token !== item.row.token))} />
            ) : (
              <VideoCard
                key={item.row.id}
                video={item.row}
                onChange={(next) => setVideos((list) => (list ?? []).flatMap((x) => (x.id !== item.row.id ? [x] : next ? [next] : [])))}
              />
            ),
          )}
        </div>
      )}

      {/* Só aparece para quem já arquivou algo: para os outros, seria mais um nome a explicar. */}
      {listing && !flat && tab !== "arquivados" && counts.arquivados > 0 && (
        <button type="button" onClick={() => setTab("arquivados")} className="flex min-h-11 items-center self-start text-sm font-semibold text-muted-foreground underline">
          Ver arquivo ({counts.arquivados})
        </button>
      )}

      {open === "mais" && (
        <Folha title="Criar" onClose={() => setOpen(null)}>
          <div className="flex flex-col gap-1 px-2">
            <Link href="/novo" className="flex min-h-12 items-center gap-3 px-2 text-[15px] font-semibold">
              <Clapperboard className="size-5" strokeWidth={1.75} aria-hidden="true" />
              Novo vídeo
            </Link>
            <SheetAction
              onClick={() => {
                setOpen(null);
                goTo({ at: "pastas" });
                setCreating(true);
              }}
              icon={<FolderPlus className="size-5" strokeWidth={1.75} aria-hidden="true" />}
            >
              Nova pasta
            </SheetAction>
          </div>
        </Folha>
      )}
      {open === "menu" && folder && (
        <FolderMenu
          folder={folder}
          pickLabel="Escolher vídeos"
          onPick={() => setOpen("escolher")}
          onDelete={async () => {
            if (await removeFolder(folder)) goTo({ at: "pastas" });
          }}
          onClose={() => setOpen((o) => (o === "menu" ? null : o))}
        />
      )}
      {open === "escolher" && folder && (
        <PickSheet
          kind="video"
          folder={folder}
          title="Escolher vídeos"
          items={live.map((v) => ({ id: v.id, title: v.title || "Vídeo sem ideia ainda", detail: v.hook ?? undefined }))}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
