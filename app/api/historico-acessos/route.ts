// permite consultar as entradas apenas pela administração geral
import { getD1 } from "../../../db";
import { exigirAdministradorApi } from "../../lib/autorizacao";
import { contemTexto } from "../../lib/busca";
import { responderErro } from "../../lib/erros-api";

export async function GET(request: Request) {
  const { resposta } = await exigirAdministradorApi();
  if (resposta) return resposta;
  try {
    const parametros = new URL(request.url).searchParams;
    const id = parametros.get("id");
    const pagina = Math.max(1, Math.min(100000, Math.floor(Number(parametros.get("pagina"))) || 1));
    const banco = getD1();
    if (id !== null) {
      if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0)
        return Response.json({ erro: "Escolha uma entrada válida." }, { status: 400 });
      const entrada = await banco
        .prepare("SELECT id, nome, cargo, entrada_em AS entradaEm FROM entradas_painel WHERE id = ?")
        .bind(Number(id))
        .first();
      if (!entrada) return Response.json({ erro: "Entrada não encontrada." }, { status: 404 });
      const [acoes, contagem] = await banco.batch([
        banco
          .prepare(
            // no primeiro minuto o pedido ainda pode estar terminando
            `SELECT id, resumo, criado_em AS criadoEm,
              CASE WHEN situacao = 'pendente' AND criado_em > datetime('now', '-1 minute')
                THEN 'andamento' ELSE situacao END AS situacao
            FROM acoes_painel WHERE entrada_id = ? ORDER BY id LIMIT 50 OFFSET ?`,
          )
          .bind(Number(id), (pagina - 1) * 50),
        banco
          .prepare("SELECT COUNT(*) AS total FROM acoes_painel WHERE entrada_id = ?")
          .bind(Number(id)),
      ]);
      const total = Number(contagem.results[0]?.total || 0);
      return Response.json(
        {
          entrada,
          acoes: acoes.results,
          pagina,
          total,
          totalPaginas: Math.max(1, Math.ceil(total / 50)),
        },
        { headers: { "cache-control": "private, no-store" } },
      );
    }
    const busca = (parametros.get("busca") || "").trim().slice(0, 100);
    const { sql, valores } = busca
      ? contemTexto(["e.nome", "e.cargo"], busca)
      : { sql: "", valores: [] };
    const filtro = sql && `WHERE ${sql}`;
    const [itens, contagem] = await banco.batch([
      banco
        .prepare(
          `SELECT e.id, e.nome, e.cargo, e.entrada_em AS entradaEm,
        (SELECT COUNT(*) FROM acoes_painel a WHERE a.entrada_id = e.id) AS totalAcoes
        FROM entradas_painel e ${filtro} ORDER BY e.id DESC LIMIT 20 OFFSET ?`,
        )
        .bind(...valores, (pagina - 1) * 20),
      banco.prepare(`SELECT COUNT(*) AS total FROM entradas_painel e ${filtro}`).bind(...valores),
    ]);
    const total = Number(contagem.results[0]?.total || 0);
    return Response.json(
      { itens: itens.results, pagina, total, totalPaginas: Math.max(1, Math.ceil(total / 20)) },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch (erro) {
    return responderErro(erro, "/api/historico-acessos");
  }
}
