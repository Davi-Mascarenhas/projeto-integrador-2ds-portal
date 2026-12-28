// interpreta o pedido uma única vez para a conferência e a gravação usarem o mesmo registro
import { getD1 } from "../../../db";
import { ErroEventos } from "../../eventos/validacao";

export type ComandoEscrita = {
  acao: string;
  entidade: string;
  registroId: number | null;
  paiId: number | null;
  corpo: Record<string, unknown>;
};

const pais = {
  eventos: {
    campo: "eventoId",
    coluna: "evento_id",
    tabelas: { documentos: "documentos_eventos" } as Record<string, string>,
  },
  reunioes: {
    campo: "reuniaoId",
    coluna: "reuniao_id",
    tabelas: {
      documentos: "documentos_reuniao",
      itens: "itens_reuniao",
      presencas: "presencas_reuniao",
      votacoes: "votacoes_reuniao",
    } as Record<string, string>,
  },
};

export async function interpretarComando(
  request: Request,
  recurso: "eventos" | "reunioes",
  corpo: Record<string, unknown>,
): Promise<ComandoEscrita> {
  const parametros = new URL(request.url).searchParams;
  const exclusao = request.method === "DELETE";
  // só a exclusão recebe o pedido pelo endereço
  const acao = String((exclusao ? parametros.get("acao") : corpo.acao) || "");
  const entidade = String((exclusao ? parametros.get("entidade") : corpo.entidade) || "");
  if (!exclusao && (parametros.has("entidade") || (acao && entidade)))
    throw new ErroEventos("O pedido mistura operações diferentes. Envie uma por vez.");
  const { campo, coluna, tabelas } = pais[recurso];
  if (entidade && !Object.hasOwn(tabelas, entidade))
    throw new ErroEventos("Área de edição inválida.");

  const id = exclusao ? parametros.get("id") : corpo.id;
  const comando = { acao, entidade, registroId: numeroRecebido(id), paiId: null, corpo };
  const informados = [corpo.eventoId, corpo.reuniaoId];
  if (!entidade || request.method === "POST") {
    conferirRegistroUnico([...informados, id]);
    return entidade
      ? { ...comando, registroId: null, paiId: numeroRecebido(corpo[campo] ?? id) }
      : comando;
  }
  const subitem = await getD1()
    .prepare(`SELECT ${coluna} AS pai FROM ${tabelas[entidade]} WHERE id = ?`)
    .bind(comando.registroId ?? 0)
    .first<{ pai: number }>();
  conferirRegistroUnico([...informados, subitem?.pai]);
  return { ...comando, paiId: subitem?.pai ?? null };
}

function numeroRecebido(valor: unknown) {
  const numero = Number(valor);
  return Number.isSafeInteger(numero) && numero > 0 ? numero : null;
}

// recusa o pedido que aponta para registros diferentes
function conferirRegistroUnico(valores: unknown[]) {
  const numeros = valores
    .filter((valor) => valor !== undefined && valor !== null)
    .map(numeroRecebido);
  if (new Set(numeros).size > 1)
    throw new ErroEventos("O pedido aponta para registros diferentes. Atualize a página.");
}
