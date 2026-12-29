// confere o pedido na hora de votar e de novo na hora de salvar a senha
import { getD1 } from "../../db";
import { cargosAprovadores, type PedidoSenha } from "./regras-acesso";
import type { UsuarioPainel } from "./sessao";
import { confirmarSenhaDoAcesso } from "./senhas-painel";
import {
  conferirComLimite,
  guardarNavegador,
  identificarNavegador,
} from "./limites";
import { ehIndisponibilidadeServico } from "./erros-api";
import { gerarCodigoOcorrencia, registrar, tipoDoErro } from "./registro";

type Voto = { cargo: string; id: number; versao: number; aprovadoEm: number };
type LinhaPedido = {
  id: string;
  autor_id: number;
  autor_nome: string;
  metodo: PedidoSenha["metodo"];
  cargo: string;
  alvo_id: number;
  nome: string;
  login: string;
  criado_em: number;
  expira_em: number;
  votos_json: string;
};

export const privado = { "cache-control": "private, no-store" };
export function recusar(mensagem: string, status = 409) {
  return Response.json({ erro: mensagem }, { status, headers: privado });
}

// o que fazer quando a conexão cai e não dá para saber se a mudança valeu
export const orientacoes = {
  propria: "Tente entrar com a senha nova e, se não funcionar, use a anterior.",
  acessos: "Atualize a página e confira a lista de acessos e o histórico antes de repetir.",
  pedido: "Atualize a página e confira o pedido antes de repetir.",
};
class GravacaoIncerta extends Error {}
// o banco cita um destes motivos quando recusa o lote e desfaz tudo
const recusaDoBanco =
  /SQLITE_(CONSTRAINT|ERROR|MISMATCH|READONLY|TOOBIG)|constraint failed|no such (table|column|index|function)|syntax error/i;

function ehDefeitoOuRecusa(erro: unknown) {
  if (
    erro instanceof TypeError ||
    erro instanceof ReferenceError ||
    erro instanceof RangeError ||
    erro instanceof SyntaxError
  )
    return true;
  if (!(erro instanceof Error)) return false;
  const errcode = (erro as Error & { errcode?: unknown }).errcode;
  if (typeof errcode === "number" && (errcode === 1 || (errcode & 0xff) === 19)) return true;
  return recusaDoBanco.test(erro.message);
}

// grava a mudança e o histórico juntos e trata qualquer outra falha como dúvida
async function gravarJunto<T>(comandos: D1PreparedStatement[], orientacao: string) {
  try {
    return await getD1().batch<T>(comandos);
  } catch (erro) {
    if (ehDefeitoOuRecusa(erro)) throw erro;
    throw new GravacaoIncerta(orientacao, { cause: erro });
  }
}
export function avisarFalha(erro: unknown, mensagem: string, rota = "/api/acessos") {
  const codigo = gerarCodigoOcorrencia();
  const causa = erro instanceof Error && erro.cause instanceof Error ? erro.cause : erro;
  const indisponivel = erro instanceof GravacaoIncerta || ehIndisponibilidadeServico(erro);
  const status = indisponivel ? 503 : 500;
  registrar(indisponivel ? "servico_indisponivel" : "falha_interna", {
    rota,
    status,
    id: codigo,
    tipoErro: tipoDoErro(causa),
    ponto: "troca_senha",
  });
  return Response.json(
    {
      erro:
        erro instanceof GravacaoIncerta
          ? `Não foi possível confirmar a alteração. ${erro.message}`
          : `${mensagem} Nada foi alterado.`,
      codigo,
    },
    { status, headers: indisponivel ? { ...privado, "retry-after": "60" } : privado },
  );
}

// cada pessoa confirma a própria senha com os mesmos limites do painel
export async function conferirResponsavel(
  request: Request,
  usuario: UsuarioPainel,
  senha: unknown,
) {
  const navegador = identificarNavegador(request);
  const { correta, bloqueio } = await conferirComLimite(
    navegador,
    usuario.acessoId,
    "propria",
    async () =>
      typeof senha === "string" &&
      (await confirmarSenhaDoAcesso(senha, usuario.acessoId, usuario.versao)),
  );
  if (bloqueio) {
    registrar("limite_atingido", {
      rota: new URL(request.url).pathname,
      status: 429,
      id: gerarCodigoOcorrencia(),
      ponto: "confirmacao_senha",
    });
    return guardarNavegador(recusar(bloqueio.aviso, 429), request, navegador);
  }
  if (!correta) {
    registrar("login_recusado", {
      rota: new URL(request.url).pathname,
      status: 403,
      id: gerarCodigoOcorrencia(),
      ponto: "confirmacao_senha",
    });
    return guardarNavegador(
      recusar("Senha incorreta. Nada foi alterado.", 403),
      request,
      navegador,
    );
  }
  return null;
}

// os três votos precisam continuar ligados às mesmas contas e senhas
const titularesAtuais = `a.vaga = 1 AND a.provisoria = 0
  AND a.cargo IN ('presidente', 'vice-presidente', 'primeiro-secretario')`;
const pedidoValido = `p.estado = 'aberto' AND p.expira_em > unixepoch()
  AND EXISTS (SELECT 1 FROM acessos_painel WHERE cargo = 'geral'
    AND id = p.autor_id AND versao = p.autor_versao)
  AND (p.metodo = 'POST' OR EXISTS (SELECT 1 FROM acessos_painel
    WHERE id = p.alvo_id AND cargo = p.cargo AND versao = p.alvo_versao))
  AND (SELECT count(DISTINCT a.cargo) FROM json_each(p.votos_json) v
    JOIN acessos_painel a ON a.id = json_extract(v.value, '$.id')
      AND a.versao = json_extract(v.value, '$.versao')
      AND a.cargo = json_extract(v.value, '$.cargo')
    WHERE ${titularesAtuais}) = 3`;

// a nova senha só será escolhida depois das três aprovações
export async function solicitarTroca(
  usuario: UsuarioPainel,
  metodo: string,
  cargo: string,
  alvoId: number,
  alvoVersao: number,
  nome: string,
  login: string,
) {
  const banco = getD1();
  const id = crypto.randomUUID();
  const comandos = [
    banco.prepare(`UPDATE pedidos_senha AS p SET estado = 'expirado'
      WHERE estado = 'aberto' AND NOT (${pedidoValido})`),
    banco
      .prepare(
        `INSERT OR IGNORE INTO pedidos_senha
      (id, autor_id, autor_versao, autor_nome, metodo, cargo, alvo_id, alvo_versao, nome, login,
       votos_json, criado_em, expira_em)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        json_group_array(json_object('cargo', a.cargo, 'id', a.id, 'versao', a.versao, 'aprovadoEm', 0)),
        unixepoch(), unixepoch() + 604800
      FROM acessos_painel a WHERE ${titularesAtuais}
      HAVING count(DISTINCT a.cargo) = 3 RETURNING id`,
      )
      .bind(
        id,
        usuario.acessoId,
        usuario.versao,
        usuario.nome,
        metodo,
        cargo,
        alvoId,
        alvoVersao,
        nome,
        login,
      ),
    prepararRegistro(usuario, "solicitou autorização", cargo, alvoId),
  ];
  const [, insercao] = await gravarJunto(comandos, orientacoes.acessos);
  if (!insercao.results.length)
    return recusar(
      "Confira se os três titulares já definiram suas senhas pessoais e se não há outro pedido aberto.",
    );
  return Response.json({ pedidoId: id }, { status: 201, headers: privado });
}

// mostra o andamento sem devolver versões de senha ou dados de sessão
export async function consultarPedido(usuario: UsuarioPainel): Promise<PedidoSenha | null> {
  const pedido = await getD1()
    .prepare(`SELECT * FROM pedidos_senha p WHERE ${pedidoValido}`)
    .first<LinhaPedido>();
  if (!pedido) return null;
  const votos = JSON.parse(pedido.votos_json) as Voto[];
  if (usuario.cargo !== "geral" && !votos.some((voto) => voto.id === usuario.acessoId)) return null;
  return {
    id: pedido.id,
    autor: pedido.autor_nome,
    meuPedido: pedido.autor_id === usuario.acessoId,
    metodo: pedido.metodo,
    cargo: pedido.cargo,
    alvoId: pedido.alvo_id,
    nome: pedido.nome,
    login: pedido.login,
    criadoEm: pedido.criado_em,
    expiraEm: pedido.expira_em,
    votos: cargosAprovadores.map((cargo) => {
      const voto = votos.find((item) => item.cargo === cargo)!;
      return { cargo, aprovado: voto.aprovadoEm > 0, meu: voto.id === usuario.acessoId };
    }),
  };
}

// grava só a posição da conta conectada sem sobrescrever outros votos
export async function decidirPedido(usuario: UsuarioPainel, id: string, acao: string) {
  const banco = getD1();
  let comando: D1PreparedStatement;
  if (acao === "cancelar" && usuario.cargo === "geral") {
    comando = banco
      .prepare(
        `UPDATE pedidos_senha AS p SET estado = 'cancelado'
      WHERE id = ? AND autor_id = ? AND autor_versao = ? AND ${pedidoValido}
      RETURNING id`,
      )
      .bind(id, usuario.acessoId, usuario.versao);
  } else if (usuario.titular && (acao === "aprovar" || acao === "recusar")) {
    const indice = await banco
      .prepare(
        `SELECT v.key AS posicao FROM pedidos_senha p, json_each(p.votos_json) v
      WHERE p.id = ? AND p.estado = 'aberto' AND json_extract(v.value, '$.id') = ?
      AND json_extract(v.value, '$.cargo') = ? AND json_extract(v.value, '$.versao') = ?`,
      )
      .bind(id, usuario.acessoId, usuario.cargo, usuario.versao)
      .first<{ posicao: number }>();
    if (!indice) return recusar("Este pedido não está disponível para sua conta.");
    const caminho = `$[${indice.posicao}].aprovadoEm`;
    const mudanca =
      acao === "aprovar"
        ? "votos_json = json_set(votos_json, ?, unixepoch())"
        : "estado = 'recusado'";
    comando = banco
      .prepare(
        `UPDATE pedidos_senha AS p SET ${mudanca}
      WHERE id = ? AND json_extract(votos_json, ?) = 0 AND ${pedidoValido}
      RETURNING id`,
      )
      .bind(...(acao === "aprovar" ? [caminho] : []), id, caminho);
  } else return recusar("Seu acesso não pode tomar essa decisão.", 403);

  const verbo = acao === "aprovar" ? "aprovou" : acao === "recusar" ? "recusou" : "cancelou";
  const registro = banco
    .prepare(
      `INSERT INTO auditoria_acessos (autor_id, autor_nome, acao, cargo, acesso_id)
      SELECT ?, ?, ?, cargo, NULLIF(alvo_id, 0) FROM pedidos_senha WHERE id = ? AND changes() = 1`,
    )
    .bind(usuario.acessoId, usuario.nome, verbo + " o pedido", id);
  const [salvo] = await gravarJunto([comando, registro], orientacoes.pedido);
  if (!salvo.results.length)
    return recusar("Este pedido já foi respondido, encerrado ou expirou.");
  return Response.json({ ok: true }, { headers: privado });
}

// vem logo depois da alteração no lote e só grava quando ela mudou uma linha
export function prepararRegistro(
  usuario: UsuarioPainel,
  acao: string,
  cargo: string,
  alvo: number | "criado",
) {
  const criado = alvo === "criado";
  return getD1()
    .prepare(
      `INSERT INTO auditoria_acessos (autor_id, autor_nome, acao, cargo, acesso_id)
      SELECT ?, ?, ?, ?, ${criado ? "last_insert_rowid()" : "?"} WHERE changes() = 1`,
    )
    .bind(usuario.acessoId, usuario.nome, acao, cargo, ...(criado ? [] : [alvo || null]));
}

// a própria escrita confere o pedido e os três votos para evitar duas trocas simultâneas
export const autorizacaoDaTroca = `EXISTS (SELECT 1 FROM pedidos_senha p
  WHERE p.id = ? AND p.autor_id = ? AND p.autor_versao = ? AND p.metodo = ? AND p.cargo = ?
    AND p.alvo_id = ? AND p.alvo_versao = ? AND p.nome = ? AND p.login = ?
    AND ${pedidoValido}
    AND (SELECT count(*) FROM json_each(p.votos_json) v
      WHERE json_extract(v.value, '$.aprovadoEm') > 0) = 3)`;

// troca a senha, grava o histórico e usa o pedido uma única vez no mesmo lote
export async function salvarAcesso(
  comando: D1PreparedStatement,
  registro: D1PreparedStatement,
  orientacao: string,
  pedidoId = "",
) {
  const comandos = [comando, registro];
  if (pedidoId)
    comandos.push(
      getD1()
        .prepare(
          "UPDATE pedidos_senha SET estado = 'concluido' WHERE id = ? AND estado = 'aberto' AND changes() = 1",
        )
        .bind(pedidoId),
    );
  const [resultado] = await gravarJunto<{ id: number }>(comandos, orientacao);
  return resultado.results[0] ?? null;
}
