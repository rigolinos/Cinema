-- Pastas para organizar as ideias guardadas e os vídeos (pedido da testadora em 2026-12-01: mais de 100
-- ideias, muitas já gravadas). A pessoa dá o nome; uma ideia ou um vídeo pode estar em mais de uma pasta.
-- Apagar a pasta não apaga o que estava nela. Ideias guardadas também passam a poder ir para o arquivo.

create table public.folders (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    name text not null check (char_length(btrim(name)) between 1 and 40),
    created_at timestamptz not null default now(),
    unique (owner_id, name)
);

alter table public.folders enable row level security;

create policy "Pessoa vê as próprias pastas" on public.folders
    for select using (owner_id = auth.uid());
create policy "Pessoa cria pasta" on public.folders
    for insert with check (owner_id = auth.uid());
create policy "Pessoa renomeia a pasta" on public.folders
    for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "Pessoa apaga a pasta" on public.folders
    for delete using (owner_id = auth.uid());

revoke update on public.folders from anon, authenticated;
grant update (name) on public.folders to authenticated;

-- O que está em cada pasta: uma ideia guardada ou um vídeo, nunca os dois.
create table public.folder_items (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    folder_id uuid not null references public.folders(id) on delete cascade,
    saved_idea_id uuid references public.saved_ideas(id) on delete cascade,
    video_id uuid references public.videos(id) on delete cascade,
    created_at timestamptz not null default now(),
    check ((saved_idea_id is null) <> (video_id is null)),
    unique (folder_id, saved_idea_id),
    unique (folder_id, video_id)
);

create index folder_items_owner_idx on public.folder_items (owner_id);

alter table public.folder_items enable row level security;

create policy "Pessoa vê o que pôs nas pastas" on public.folder_items
    for select using (owner_id = auth.uid());
-- Só põe numa pasta sua aquilo que é seu.
create policy "Pessoa põe na pasta" on public.folder_items
    for insert with check (
        owner_id = auth.uid()
        and exists (select 1 from public.folders f where f.id = folder_id and f.owner_id = auth.uid())
        and (saved_idea_id is null or exists (select 1 from public.saved_ideas s where s.id = saved_idea_id and s.owner_id = auth.uid()))
        and (video_id is null or exists (select 1 from public.videos v where v.id = video_id and v.owner_id = auth.uid()))
    );
create policy "Pessoa tira da pasta" on public.folder_items
    for delete using (owner_id = auth.uid());

revoke update on public.folder_items from anon, authenticated;

-- Arquivar uma ideia guardada: sai da frente sem apagar.
alter table public.saved_ideas add column archived_at timestamptz;
grant update (archived_at) on public.saved_ideas to authenticated;
