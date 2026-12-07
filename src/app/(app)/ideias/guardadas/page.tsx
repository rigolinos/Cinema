import { Suspense } from "react";
import { IdeiasGuardadas } from "@/components/gravai/ideias-guardadas";

// Ideias guardadas com o marcador: ficam aqui, fora do caminho da quinzena, para gravar quando quiser.
// O topo (voltar, título, lupa e +) fica no componente: dentro de uma pasta, ele muda.
export default function GuardadasPage() {
  return (
    <Suspense fallback={<p className="label-set text-muted-foreground">Carregando…</p>}>
      <IdeiasGuardadas />
    </Suspense>
  );
}
