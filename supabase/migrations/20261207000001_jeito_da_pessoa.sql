-- O jeito da pessoa (pedido em 2026-12-07, camada 4 do feedback do especialista): o humor que combina com ela,
-- o tom de sempre, para quem ela fala e os assuntos delicados. A IA usa nas ideias e no roteiro;
-- uma escolha feita na hora do pedido vale mais que estas.
-- Política e religião começam de fora: só entram se a pessoa deixar.

alter table public.creator_profiles
    add column humor_styles text[] not null default '{}',
    add column tone text,
    add column audience text check (char_length(audience) <= 200),
    add column politics_ok boolean not null default false,
    add column religion_ok boolean not null default false,
    add column avoid_topics text check (char_length(avoid_topics) <= 200),
    add constraint creator_humor_styles_ok check (
        humor_styles <@ array['dia_a_dia', 'mico', 'personagem', 'absurdo', 'fisico', 'trocadilho', 'ironia', 'parodia', 'satira']::text[]
    ),
    add constraint creator_tone_ok check (tone in ('leve', 'acolhedor', 'acido', 'direto', 'serio'));
