import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { generateJson, hasAiProvider } from "@/lib/ai";
import { aiLog } from "@/lib/ai-registro";
import { NOTES_MAX_CHARS, normalizeNotesSplit, noteLines, numberedLines, splitNotesLocally } from "@/lib/notas";
import { tag } from "@/lib/prompts/base";
import { notesTask } from "@/lib/prompts/tarefas";

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

// Separa em ideias o texto colado do bloco de notas. Não guarda nada: devolve a prévia para a pessoa escolher.
// Vai para a IA só o texto colado (sem perfil nem memória). Sem IA, ou se ela falhar, separa pelas linhas em branco.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("Entre na sua conta para continuar.", 401);

  const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text : "";
  if (text.trim().length < 8) return fail("Cole o texto com as suas ideias.", 400);
  if (text.length > NOTES_MAX_CHARS) return fail(`O texto passou de ${NOTES_MAX_CHARS.toLocaleString("pt-BR")} letras. Cole uma parte de cada vez.`, 400);

  const lines = noteLines(text);
  const local = () => NextResponse.json({ ...splitNotesLocally(text), by: "linhas" });
  // Uma linha só não precisa de IA.
  if (lines.length < 2 || !hasAiProvider()) return local();

  const { data: allowed, error: quotaErr } = await supabase.rpc("consume_ai_call");
  if (quotaErr || !allowed) return local();

  try {
    const raw = await generateJson({ ...notesTask(), prompt: tag("anotacoes", numberedLines(lines)), log: aiLog(supabase) });
    const split = normalizeNotesSplit(raw, lines);
    if (split) return NextResponse.json({ ...split, by: "ia" });
  } catch {
    // cai na divisão pelas linhas
  }
  return local();
}
