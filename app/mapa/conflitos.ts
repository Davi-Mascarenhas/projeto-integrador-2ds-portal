import { ErroRequisicao } from "../lib/requisicao";

type OcupacaoDaSala = { id: number; nome: string };

// separa a sala ocupada das outras falhas ao salvar
export function conflitosDaSala(falha: unknown): OcupacaoDaSala[] | null {
  if (!(falha instanceof ErroRequisicao) || falha.status !== 409) return null;
  const conflitos = (falha.dados as { conflitos?: OcupacaoDaSala[] } | null)?.conflitos;
  return conflitos?.length ? conflitos : null;
}
