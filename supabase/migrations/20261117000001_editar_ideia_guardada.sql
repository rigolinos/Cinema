-- A pessoa edita as ideias que guardou: o título e o texto (pedido da testadora em 2026-12-01).
-- Só esses campos: o vínculo com o vídeo, a origem e o dono continuam mudando só pelas funções do app.

create policy "Pessoa edita as ideias que guardou" on public.saved_ideas
    for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

revoke update on public.saved_ideas from anon, authenticated;
grant update (title, hook, situation, payoff, brief) on public.saved_ideas to authenticated;
