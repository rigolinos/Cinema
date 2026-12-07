// O jeito da pessoa: o humor que combina com ela, o tom de sempre, para quem ela fala e os assuntos
// delicados. Ela escolhe no Perfil; a IA usa nas ideias e no roteiro. Uma escolha feita na hora do
// pedido vale mais que estas (regra do MESTRE).

// Os nomes na tela são do dia a dia; `type` é o nome do tipo no bloco de humor da IA.
export const HUMOR_STYLES = {
  dia_a_dia: { label: "Do dia a dia", type: "observacional e de identificação" },
  mico: { label: "Mico e vergonha alheia", type: "constrangimento" },
  personagem: { label: "Personagem", type: "personagem" },
  absurdo: { label: "Absurdo", type: "absurdo" },
  fisico: { label: "Careta e gesto", type: "físico ou visual" },
  trocadilho: { label: "Trocadilho", type: "verbal" },
  ironia: { label: "Ironia", type: "ironia e sarcasmo" },
  parodia: { label: "Paródia", type: "paródia" },
  satira: { label: "Crítica com humor", type: "sátira" },
} as const;
export type HumorStyle = keyof typeof HUMOR_STYLES;

export const TONES = { leve: "Leve", acolhedor: "Acolhedor", acido: "Ácido", direto: "Direto", serio: "Sério" } as const;
export type Tone = keyof typeof TONES;

export interface Jeito {
  humor: HumorStyle[];
  tone: Tone | null;
  audience: string;
  politics: boolean;
  religion: boolean;
  avoid: string;
}

export const EMPTY_JEITO: Jeito = { humor: [], tone: null, audience: "", politics: false, religion: false, avoid: "" };

export interface JeitoRow {
  humor_styles?: string[] | null;
  tone?: string | null;
  audience?: string | null;
  politics_ok?: boolean | null;
  religion_ok?: boolean | null;
  avoid_topics?: string | null;
}

export const JEITO_COLUMNS = "humor_styles, tone, audience, politics_ok, religion_ok, avoid_topics";

export function jeitoFromRow(row: JeitoRow | null | undefined): Jeito {
  if (!row) return EMPTY_JEITO;
  return {
    humor: (row.humor_styles ?? []).filter((h): h is HumorStyle => h in HUMOR_STYLES),
    tone: row.tone && row.tone in TONES ? (row.tone as Tone) : null,
    audience: (row.audience ?? "").trim().slice(0, 200),
    politics: row.politics_ok === true,
    religion: row.religion_ok === true,
    avoid: (row.avoid_topics ?? "").trim().slice(0, 200),
  };
}

export function jeitoToRow(j: Jeito): Required<JeitoRow> {
  return {
    humor_styles: j.humor,
    tone: j.tone,
    audience: j.audience.trim().slice(0, 200) || null,
    politics_ok: j.politics,
    religion_ok: j.religion,
    avoid_topics: j.avoid.trim().slice(0, 200) || null,
  };
}

// O resumo da seção fechada no Perfil ("Ironia, Absurdo · Leve · pode política"). Sem nada escolhido: null.
export function jeitoSummary(j: Jeito): string | null {
  const humor = j.humor.map((h) => HUMOR_STYLES[h].label);
  const parts = [
    humor.length > 2 ? `${humor.slice(0, 2).join(", ")} e mais ${humor.length - 2}` : humor.join(", "),
    j.tone ? TONES[j.tone] : "",
    j.audience ? `para ${j.audience}` : "",
    j.politics ? "pode política" : "",
    j.religion ? "pode religião" : "",
    j.avoid ? `evita ${j.avoid}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

// Quem escolheu algum humor faz humor: o bloco de humor entra, seja qual for o objetivo.
export function likesHumor(j: Jeito | null | undefined): boolean {
  return (j?.humor.length ?? 0) > 0;
}

// As linhas que vão para a IA, dentro de <a_pessoa>. Sem nada escolhido, nada vai.
export function jeitoLines(j: Jeito | null | undefined): string[] {
  if (!j) return [];
  const lines = [
    j.humor.length ? `Humor que combina com ela: ${j.humor.map((h) => HUMOR_STYLES[h].type).join("; ")}. Prefira estes tipos, sem usar sempre o mesmo.` : "",
    j.tone ? `Tom de sempre: ${TONES[j.tone].toLowerCase()}.` : "",
    j.audience ? `Fala para: ${j.audience}` : "",
    j.politics ? "Política pode entrar quando servir à ideia." : "",
    j.religion ? "Religião pode entrar quando servir à ideia." : "",
    j.avoid ? `Assuntos que ela não quer nos vídeos: ${j.avoid}` : "",
  ].filter(Boolean);
  return lines.length ? ["Preferências dela (uma escolha feita agora, no pedido ou no briefing, vale mais que estas):", ...lines.map((l) => `- ${l}`)] : [];
}
