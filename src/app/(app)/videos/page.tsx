"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FolderBar, SearchField, useFolders } from "@/components/gravai/pastas";
import { InviteCard, VideoCard, type VideoRow } from "@/components/gravai/video-card";
import { createClient } from "@/lib/supabase/client";
import { withInvites, type InviteRow } from "@/lib/convites";
import { isEmptyDraft, videoTab, type VideoTab } from "@/lib/meus-videos";
import { folderCounts, foldersOf, matchesSearch, type FolderFilter } from "@/lib/pastas";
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
export default function MeusVideosPage() {
  const [videos, setVideos] = useState<VideoRow[] | null>(null);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [tab, setTab] = useState<VideoTab>("criando");
  const [cleaning, setCleaning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FolderFilter>("todas");
  const onFilter = useCallback((f: FolderFilter) => setFilter(f), []);
  const folders = useFolders();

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
  const folderIds = typeof filter === "object" ? filter.folder : null;
  const fits = (v: VideoRow) => (!folderIds || foldersOf("video", v.id, folders?.items ?? []).includes(folderIds)) && matchesSearch(query, v.title, v.hook, v.situation);
  const fitsInvite = (i: InviteRow) => !folderIds && matchesSearch(query, i.title);
  const mine = (videos ?? []).filter(fits);
  const theirs = invites.filter(fitsInvite);
  const counts = Object.fromEntries((["criando", "prontos", "gravados", "arquivados"] as VideoTab[]).map((t) => [t, [...mine, ...theirs].filter((v) => videoTab(v) === t).length])) as Record<VideoTab, number>;
  // Buscando, a resposta vem de todas as abas (menos o arquivo): ninguém sabe em que aba o vídeo está.
  const searching = query.trim() !== "";
  const inView = (t: VideoTab) => (searching ? t !== "arquivados" : t === tab);
  const shown = withInvites(mine.filter((v) => inView(videoTab(v))), theirs.filter((i) => inView(videoTab(i))));
  const live = useMemo(() => (videos ?? []).filter((v) => !v.archived_at), [videos]);
  const perFolder = useMemo(() => folderCounts("video", folders?.items ?? [], new Set(live.map((v) => v.id))), [folders, live]);
  const filtering = Boolean(query.trim() || folderIds);
  const empties = (videos ?? []).filter((v) => !v.archived_at && isEmptyDraft(v)).length;

  return (
    <div className="flex flex-col gap-5">
      <h1 className="font-display text-[32px]">Vídeos</h1>

      {videos && videos.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <SearchField label="Buscar nos vídeos" value={query} onChange={setQuery} />
          <FolderBar label="Pastas dos vídeos" value={filter} onChange={onFilter} total={live.length} counts={perFolder} />
        </div>
      )}

      {searching ? (
        <p className="label-set text-muted-foreground">{shown.length === 1 ? "1 vídeo encontrado" : `${shown.length} vídeos encontrados`}</p>
      ) : (
        <SlateTabs
          label="Situação dos vídeos"
          items={TABS.map(([t, label]) => ({ id: t, label, count: videos ? counts[t] : undefined }))}
          value={tab}
          onChange={setTab}
        />
      )}

      {!searching && tab === "criando" && empties > 0 && (
        <button type="button" onClick={cleanEmpty} disabled={cleaning} className="flex min-h-11 items-center self-start text-sm font-semibold underline disabled:opacity-40">
          {cleaning ? "Limpando…" : `Limpar rascunhos vazios (${empties})`}
        </button>
      )}
      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}

      {videos === null && <p className="label-set text-muted-foreground">Carregando…</p>}
      {!searching && tab === "arquivados" && <h2 className="label-set text-muted-foreground">Arquivo</h2>}
      {videos && shown.length === 0 && (
        <p className="rounded-2xl bg-card p-4 text-sm leading-relaxed text-muted-foreground">{searching ? `Nenhum vídeo com “${query.trim()}”${folderIds ? " nesta pasta" : ""}.` : filtering ? "Nada desta aba nesta pasta." : EMPTY[tab]}</p>
      )}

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

      {/* Só aparece para quem já arquivou algo: para os outros, seria mais um nome a explicar. */}
      {!searching && tab !== "arquivados" && counts.arquivados > 0 && (
        <button type="button" onClick={() => setTab("arquivados")} className="flex min-h-11 items-center self-start text-sm font-semibold text-muted-foreground underline">
          Ver arquivo ({counts.arquivados})
        </button>
      )}
    </div>
  );
}
