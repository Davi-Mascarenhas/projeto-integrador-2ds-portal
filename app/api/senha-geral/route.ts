// cada titular vê o pedido no próprio painel sem entrar na administração
import { getD1 } from "../../../db";
import { origemValida } from "../../lib/autorizacao";
import { lerObjetoJson, ErroJsonInvalido } from "../../lib/corpo-json";
import { ajudaSenha, senhaPermitida } from "../../lib/regras-acesso";
import { prepararSenha } from "../../lib/senhas-painel";
import { obterUsuarioPainel, type UsuarioPainel } from "../../lib/sessao";
import {
  avisarFalha,
  conferirResponsavel,
  consultarPedido,
  decidirPedido,
  orientacoes,
  prepararRegistro,
  privado,
  recusar,
  salvarAcesso,
} from "../../lib/troca-senha";
import { responderErro } from "../../lib/erros-api";

export async function GET() {
  const usuario = await obterUsuarioPainel({ aceitarProvisoria: true });
  if (!usuario) return recusar("Entre no painel para continuar.", 401);
  if (usuario.provisoria || (usuario.cargo !== "geral" && !usuario.titular))
    return recusar("Este acesso não participa da aprovação.", 403);
  try {
    const pedido = await consultarPedido(usuario);
    let anterior = "";
    // avisa quem solicitou mesmo se a resposta chegou enquanto estava fora
    if (!pedido && usuario.cargo === "geral") {
      const ultimo = await getD1()
        .prepare("SELECT estado FROM pedidos_senha WHERE autor_id = ? ORDER BY rowid DESC LIMIT 1")
        .bind(usuario.acessoId)
        .first<{ estado: string }>();
      if (ultimo?.estado === "recusado")
        anterior = "Um dos titulares recusou o último pedido. Nenhuma senha foi alterada.";
      if (ultimo?.estado === "aberto" || ultimo?.estado === "expirado")
        anterior = "O último pedido perdeu a validade. Faça uma nova solicitação.";
    }
    return Response.json({ pedido, anterior }, { headers: privado });
  } catch (erro) {
    return responderErro(erro, "/api/senha-geral");
  }
}

export async function POST(request: Request) {
  if (!origemValida(request)) return recusar("Origem inválida.", 403);
  const usuario = await obterUsuarioPainel({ aceitarProvisoria: true });
  if (!usuario) return recusar("Entre no painel para continuar.", 401);
  if (usuario.cargo !== "geral" && !usuario.titular)
    return recusar("Este acesso não participa da aprovação.", 403);
  try {
    const corpo = await lerObjetoJson(request);
    if (corpo.confirmado !== true) return recusar("Revise e confirme a decisão.", 400);
    const bloqueio = await conferirResponsavel(request, usuario, corpo.senhaAtual);
    if (bloqueio) return bloqueio;
    if (corpo.acao === "ativar" && usuario.titular && usuario.provisoria)
      return await ativarSenha(usuario, corpo);
    if (usuario.provisoria) return recusar("Conclua o primeiro acesso para continuar.", 403);
    if (typeof corpo.pedidoId !== "string" || typeof corpo.acao !== "string")
      return recusar("Selecione um pedido válido.", 400);
    return await decidirPedido(usuario, corpo.pedidoId, corpo.acao);
  } catch (erro) {
    if (erro instanceof ErroJsonInvalido) return recusar(erro.message, 400);
    if (erro instanceof Error && /UNIQUE constraint/i.test(erro.message))
      return recusar("Escolha outra senha pessoal.");
    return avisarFalha(erro, "Não foi possível registrar sua decisão.", "/api/senha-geral");
  }
}

// a senha entregue pela administração deixa de funcionar antes do primeiro voto
async function ativarSenha(usuario: UsuarioPainel, corpo: Record<string, unknown>) {
  const senha = corpo.novaSenha;
  if (typeof senha !== "string" || senha.length < 12 || !senhaPermitida(senha))
    return recusar(ajudaSenha, 400);
  if (senha === corpo.senhaAtual || senha !== corpo.repetirSenha)
    return recusar("Escolha uma senha diferente da provisória e repita a nova senha.", 400);
  const protegida = await prepararSenha(senha);
  const comando = getD1()
    .prepare(
      `UPDATE acessos_painel
    SET resumo = ?, sal = ?, busca = ?, versao = versao + 1, provisoria = 0, atualizado_em = CURRENT_TIMESTAMP
    WHERE id = ? AND versao = ? AND cargo = ? AND vaga = 1 AND provisoria = 1 RETURNING id`,
    )
    .bind(
      protegida.resumo,
      protegida.sal,
      protegida.busca,
      usuario.acessoId,
      usuario.versao,
      usuario.cargo,
    );
  const registro = prepararRegistro(
    usuario,
    "definiu a senha pessoal",
    usuario.cargo,
    usuario.acessoId,
  );
  if (!(await salvarAcesso(comando, registro, orientacoes.propria)))
    return recusar("O acesso mudou. Entre novamente.");
  return Response.json({ sair: true }, { headers: privado });
}
