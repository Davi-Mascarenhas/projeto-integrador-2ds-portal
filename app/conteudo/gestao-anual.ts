import { anoDoPortal } from "./periodos";
import { ErroJsonInvalido } from "../lib/corpo-json";
import { confirmarSenhaGeral } from "../lib/senhas-painel";
import { obterUsuarioPainel } from "../lib/sessao";
import {
  conferirComLimite,
  guardarNavegador,
  identificarNavegador,
} from "../lib/limites";
import { gerarCodigoOcorrencia, registrar } from "../lib/registro";

export const tiposDaGestao = ["membros", "chapas"];

// reserva as mesmas tentativas usadas nas confirmações de senha do painel
export async function confirmarProximaGestao(request: Request, senha: unknown) {
  const usuario = await obterUsuarioPainel();
  if (!usuario)
    return Response.json({ erro: "Entre no painel para realizar esta ação." }, { status: 401 });
  const navegador = identificarNavegador(request);
  const { correta, bloqueio } = await conferirComLimite(
    navegador,
    usuario.acessoId,
    "geral",
    async () => typeof senha === "string" && (await confirmarSenhaGeral(senha)),
  );
  if (bloqueio) {
    registrar("limite_atingido", {
      rota: new URL(request.url).pathname,
      status: 429,
      id: gerarCodigoOcorrencia(),
      ponto: "proxima_gestao",
    });
    return guardarNavegador(
      Response.json({ erro: bloqueio.aviso }, { status: 429 }),
      request,
      navegador,
    );
  }
  if (!correta) {
    registrar("login_recusado", {
      rota: new URL(request.url).pathname,
      status: 403,
      id: gerarCodigoOcorrencia(),
      ponto: "proxima_gestao",
    });
    return guardarNavegador(
      Response.json({ erro: "Informe uma senha válida de Administração geral." }, { status: 403 }),
      request,
      navegador,
    );
  }
  return null;
}

// o ano autorizado vem do banco e não pode ser criado pelo formulário
export async function prepararAnoGestao(
  request: Request,
  dados: Record<string, unknown>,
  senha: unknown,
  anterior?: { dados_json: string; publicado: number },
  publicado = true,
) {
  const atual = anoDoPortal();
  const ano = Number(dados.ano);
  const antigos: Record<string, unknown> | undefined = anterior && JSON.parse(anterior.dados_json);
  const mesmoAno = antigos && Number(antigos.ano) === ano;
  delete dados.anoGestaoAutorizado;
  if (ano === atual) return null;
  if (ano < atual && mesmoAno && (!publicado || anterior?.publicado === 1)) return null;
  if (ano !== atual + 1)
    throw new ErroJsonInvalido("Escolha o ano atual ou prepare a gestão do próximo ano.");
  if (!(mesmoAno && Number(antigos.anoGestaoAutorizado) === ano)) {
    const bloqueio = await confirmarProximaGestao(request, senha);
    if (bloqueio) return bloqueio;
  }
  dados.anoGestaoAutorizado = ano;
  return null;
}

// uma publicação agendada vira a gestão atual quando o ano chegar
export function gestaoAgendada(
  tipo: string,
  dados: Record<string, unknown>,
  atual = anoDoPortal(),
) {
  return (
    tiposDaGestao.includes(tipo) &&
    Number(dados.ano) === atual + 1 &&
    Number(dados.anoGestaoAutorizado) === Number(dados.ano)
  );
}
