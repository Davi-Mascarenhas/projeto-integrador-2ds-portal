// mantém o registro de senhas disponível apenas no acesso geral
import { getD1 } from "../../../db";
import { cargosPainel, obterCargo } from "../../lib/cargos";
import { exigirAdministradorApi, origemValida } from "../../lib/autorizacao";
import {
  garantirAcessos,
  prepararSenha,
  gerarSenhaPainel,
  loginGeralAmbiente,
  type AcessoSalvo,
} from "../../lib/senhas-painel";
import {
  cargosAprovadores,
  titularDaSenha,
  ajudaLogin,
  ajudaSenha,
  loginValido,
  normalizarLogin,
  senhaPermitida,
} from "../../lib/regras-acesso";
import { lerObjetoJson, ErroJsonInvalido } from "../../lib/corpo-json";
import {
  autorizacaoDaTroca,
  avisarFalha,
  conferirResponsavel,
  orientacoes,
  prepararRegistro,
  recusar,
  salvarAcesso,
  solicitarTroca,
} from "../../lib/troca-senha";
import { criarTokenSessao, NOME_COOKIE_SESSAO } from "../../lib/sessao";
import { responderErro } from "../../lib/erros-api";
import { NextResponse } from "next/server";

export async function GET() {
  const { acesso, resposta } = await exigirAdministradorApi();
  if (resposta) return resposta;
  const usuario = acesso.usuario!;
  try {
    await garantirAcessos();
    const banco = getD1();
    const itens = await banco
      .prepare(
        "SELECT id, cargo, vaga, nome, login, login_ambiente AS loginAmbiente, provisoria, criado_em AS criadoEm, atualizado_em AS atualizadoEm FROM acessos_painel ORDER BY cargo, vaga",
      )
      .all();
    const historico = await banco
      .prepare(
        "SELECT autor_nome AS autor, acao, cargo, acesso_id AS acessoId, criado_em AS criadoEm FROM auditoria_acessos ORDER BY id DESC LIMIT 30",
      )
      .all();
    return Response.json(
      {
        itens: itens.results.filter((item) => obterCargo(String(item.cargo))),
        cargos: cargosPainel,
        historico: historico.results,
        acessoAtual: usuario.acessoId,
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch (erro) {
    return responderErro(erro, "/api/acessos");
  }
}

// toda alteração exige a senha do acesso geral conectado e uma revisão explícita
async function alterar(request: Request) {
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const { acesso, resposta } = await exigirAdministradorApi();
  if (resposta) return resposta;
  const usuario = acesso.usuario!;
  try {
    const corpo = await lerObjetoJson(request);
    if (corpo.confirmado !== true)
      throw new ErroJsonInvalido("Revise e confirme a alteração antes de continuar.");
    const bloqueio = await conferirResponsavel(request, usuario, corpo.senhaAtual);
    if (bloqueio) return bloqueio;
    const banco = getD1();
    let id = request.method === "POST" ? 0 : Number(corpo.id);
    let cargo = String(corpo.cargo || "");
    let senhaNova: string | undefined;
    let versao = usuario.versao;
    let anterior: AcessoSalvo | null = null;
    if (request.method !== "POST") {
      if (!Number.isSafeInteger(id) || id <= 0)
        throw new ErroJsonInvalido("Selecione um acesso válido.");
      anterior = await banco
        .prepare("SELECT * FROM acessos_painel WHERE id = ?")
        .bind(id)
        .first<AcessoSalvo>();
      if (!anterior)
        return Response.json({ erro: "Este acesso não existe mais." }, { status: 404 });
      cargo = anterior.cargo;
      versao = anterior.versao;
    }
    if (!obterCargo(cargo)) throw new ErroJsonInvalido("Escolha um cargo válido.");
    const excluindo = request.method === "DELETE";
    const titular = Boolean(anterior && titularDaSenha(cargo, anterior.vaga));
    const responsavel = cargosAprovadores.includes(cargo);
    const protegido = cargo === "geral" || (titular && !anterior?.provisoria);
    const nome = excluindo ? anterior!.nome : String(corpo.nome || "").trim();
    const login = excluindo
      ? anterior!.login
      : normalizarLogin(String(corpo.login ?? anterior?.login ?? ""));

    // protege a conta principal e os titulares que aprovam a troca
    if (excluindo && (anterior?.login_ambiente || titular))
      return recusar("O acesso principal e os três titulares não podem ser revogados.");
    if (request.method === "POST") {
      const total = await banco
        .prepare("SELECT count(*) AS total FROM acessos_painel WHERE cargo = ?")
        .bind(cargo)
        .first<{ total: number }>();
      if ((total?.total ?? 0) >= (cargo === "geral" ? 3 : 2))
        return recusar("Este cargo já atingiu o limite de senhas.");
    }
    if (request.method !== "DELETE" && (!nome || nome.length > 100))
      throw new ErroJsonInvalido("Informe uma identificação de até 100 caracteres.");
    if (request.method !== "DELETE") {
      // o login principal só muda pela configuração do servidor
      if (!loginValido(login)) throw new ErroJsonInvalido(ajudaLogin);
      if (anterior?.login_ambiente && login !== anterior.login)
        throw new ErroJsonInvalido(
          "O login deste acesso é definido por ADMIN_LOGIN na configuração do servidor.",
        );
      if (!anterior?.login_ambiente && login === loginGeralAmbiente())
        return Response.json(
          { erro: "Este login é reservado ao acesso geral principal." },
          { status: 409 },
        );
      if (
        await banco
          .prepare("SELECT id FROM acessos_painel WHERE login = ? AND id <> ?")
          .bind(login, id || 0)
          .first()
      )
        return Response.json(
          { erro: "Este login já está em uso. Escolha outro login." },
          { status: 409 },
        );
    }
    // o pedido identifica exatamente a operação que será apresentada aos titulares
    const alvoVersao = anterior?.versao ?? 0;
    if (corpo.solicitar === true) {
      if (!protegido || corpo.novaSenha)
        return recusar("Revise a solicitação antes de enviar.", 400);
      return await solicitarTroca(usuario, request.method, cargo, id, alvoVersao, nome, login);
    }
    const pedidoId = protegido && typeof corpo.pedidoId === "string" ? corpo.pedidoId : "";
    if (protegido && !pedidoId)
      return recusar("Solicite e aguarde as três aprovações antes de continuar.");
    const guarda = protegido ? autorizacaoDaTroca : "1";
    const parametros = protegido
      ? [
          pedidoId,
          usuario.acessoId,
          usuario.versao,
          request.method,
          cargo,
          id,
          alvoVersao,
          nome,
          login,
        ]
      : [];
    const acao =
      request.method === "POST" ? "criou" : request.method === "PUT" ? "trocou a senha" : "revogou";
    const registro = prepararRegistro(usuario, acao, cargo, id || "criado");
    const propria = id === usuario.acessoId && request.method === "PUT";
    const orientacao = propria ? orientacoes.propria : orientacoes.acessos;
    // prepara a nova sessão antes para nada falhar depois da troca
    const novaSessao = propria
      ? await criarTokenSessao({ id, versao: versao + 1 }, usuario.entradaId)
      : "";
    const revisar = "A operação mudou ou ainda não há três aprovações válidas para este pedido.";

    if (!excluindo) {
      if (
        protegido &&
        cargo === "geral" &&
        request.method === "PUT" &&
        (!corpo.novaSenha || corpo.novaSenha !== corpo.repetirSenha)
      )
        return recusar("Digite e repita a nova senha geral.", 400);
      senhaNova = corpo.novaSenha ? String(corpo.novaSenha) : gerarSenhaPainel();
      if (senhaNova.length < 12 || !senhaPermitida(senhaNova))
        throw new ErroJsonInvalido(ajudaSenha);
      const credencial = await prepararSenha(senhaNova);
      if (
        await banco
          .prepare("SELECT id FROM acessos_painel WHERE busca = ?")
          .bind(credencial.busca)
          .first()
      )
        return Response.json(
          { erro: "Esta senha já está em uso. Escolha outra senha." },
          { status: 409 },
        );
      if (request.method === "POST") {
        const maximo = cargo === "geral" ? 3 : 2;
        // a segunda vaga do cargo nunca recebe o poder de aprovar
        const comando = banco
          .prepare(
            `INSERT INTO acessos_painel (cargo, vaga, nome, login, resumo, sal, busca, provisoria)
          SELECT ?, vaga, ?, ?, ?, ?, ?, CASE WHEN vaga = 1 THEN ? ELSE 0 END
          FROM (SELECT 1 AS vaga UNION ALL SELECT 2 UNION ALL SELECT 3) AS vaga_disponivel
          WHERE vaga <= ? AND NOT EXISTS (SELECT 1 FROM acessos_painel WHERE cargo = ?
            AND acessos_painel.vaga = vaga_disponivel.vaga)
          AND ${guarda} ORDER BY vaga LIMIT 1 RETURNING id`,
          )
          .bind(
            cargo,
            nome,
            login,
            credencial.resumo,
            credencial.sal,
            credencial.busca,
            Number(responsavel),
            maximo,
            cargo,
            ...parametros,
          );
        const criado = await salvarAcesso(comando, registro, orientacao, pedidoId);
        if (!criado) return recusar(protegido ? revisar : "Esta vaga já está ocupada.");
        id = criado.id;
      } else {
        const comando = banco
          .prepare(
            `UPDATE acessos_painel SET nome = ?, login = ?, resumo = ?, sal = ?, busca = ?,
            versao = versao + 1, provisoria = ?, atualizado_em = CURRENT_TIMESTAMP
          WHERE id = ? AND versao = ? AND ${guarda} RETURNING id`,
          )
          .bind(
            nome,
            login,
            credencial.resumo,
            credencial.sal,
            credencial.busca,
            Number(titular),
            id,
            versao,
            ...parametros,
          );
        if (!(await salvarAcesso(comando, registro, orientacao, pedidoId))) return recusar(revisar);
      }
    } else {
      const comando = banco
        .prepare(
          `DELETE FROM acessos_painel WHERE id = ? AND versao = ? AND login_ambiente = 0
          AND (cargo <> 'geral' OR (SELECT COUNT(*) FROM acessos_painel WHERE cargo = 'geral') > 1)
          AND ${guarda} RETURNING id`,
        )
        .bind(id, versao, ...parametros);
      if (!(await salvarAcesso(comando, registro, orientacao, pedidoId))) return recusar(revisar);
    }
    const respostaFinal = NextResponse.json(
      {
        id,
        ...(senhaNova && !(cargo === "geral" && request.method === "PUT")
          ? { login, senha: senhaNova }
          : {}),
        sair: request.method === "DELETE" && id === usuario.acessoId,
      },
      {
        status: request.method === "POST" ? 201 : 200,
        headers: { "cache-control": "private, no-store" },
      },
    );
    if (novaSessao)
      respostaFinal.cookies.set(NOME_COOKIE_SESSAO, novaSessao, {
        httpOnly: true,
        sameSite: "lax",
        secure: new URL(request.url).protocol === "https:",
        path: "/",
        maxAge: 28800,
      });
    if (id === usuario.acessoId && request.method === "DELETE")
      respostaFinal.cookies.set(NOME_COOKIE_SESSAO, "", {
        httpOnly: true,
        sameSite: "lax",
        secure: new URL(request.url).protocol === "https:",
        path: "/",
        maxAge: 0,
      });
    return respostaFinal;
  } catch (erro) {
    if (erro instanceof ErroJsonInvalido)
      return Response.json({ erro: erro.message }, { status: 400 });
    if (erro instanceof Error && /UNIQUE constraint/i.test(erro.message))
      return Response.json(
        {
          erro: "A vaga, o login ou a senha acabou de ser utilizada. Recarregue e tente novamente.",
        },
        { status: 409 },
      );
    return avisarFalha(erro, "Não foi possível alterar o acesso.", "/api/acessos");
  }
}
export const POST = alterar;
export const PUT = alterar;
export const DELETE = alterar;
