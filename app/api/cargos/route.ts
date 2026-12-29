// permite apenas à administração revisar os menus de cada cargo
import { getD1 } from "../../../db";
import {
  cargosPainel,
  cargosProtegidos,
  menusGerenciaveis,
  obterCargo,
  type RecursoPainel,
} from "../../lib/cargos";
import { exigirAdministradorApi, origemValida } from "../../lib/autorizacao";
import {
  obterPermissoesCargo,
  permissoesEfetivas,
  type PermissoesSalvas,
} from "../../lib/permissoes-cargos";
import { confirmarSenhaDoAcesso } from "../../lib/senhas-painel";
import { lerObjetoJson, ErroJsonInvalido } from "../../lib/corpo-json";
import {
  conferirComLimite,
  guardarNavegador,
  identificarNavegador,
  tempoDeEspera,
} from "../../lib/limites";
import { responderErro } from "../../lib/erros-api";
import { gerarCodigoOcorrencia, registrar } from "../../lib/registro";

const cabecalhos = { "cache-control": "private, no-store" };
export async function GET() {
  const { resposta } = await exigirAdministradorApi();
  if (resposta) return resposta;
  try {
    // uma só leitura traz os acessos salvos de todos os cargos
    const { results } = await getD1()
      .prepare("SELECT cargo, editar_json, consultar_json FROM permissoes_cargos")
      .all<PermissoesSalvas>();
    const salvas = new Map(results.map((linha) => [linha.cargo, linha]));
    const itens = cargosPainel.map((cargo) => ({
      ...cargo,
      ...permissoesEfetivas(cargo.chave, salvas.get(cargo.chave)),
      personalizado: salvas.has(cargo.chave),
      protegido: cargosProtegidos.includes(cargo.chave),
    }));
    return Response.json({ itens, menus: menusGerenciaveis }, { headers: cabecalhos });
  } catch (erro) {
    return responderErro(erro, "/api/cargos");
  }
}

// exige a senha do administrador em cada salvamento ou restauração
export async function PUT(request: Request) {
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const { acesso, resposta } = await exigirAdministradorApi();
  if (resposta) return resposta;
  let gravacaoIniciada = false;
  try {
    const corpo = await lerObjetoJson(request);
    if (corpo.confirmado !== true)
      throw new ErroJsonInvalido("Revise e confirme as permissões antes de continuar.");
    const cargo = obterCargo(String(corpo.cargo || ""));
    if (!cargo) throw new ErroJsonInvalido("Escolha um cargo válido.");
    if (cargosProtegidos.includes(cargo.chave))
      return Response.json(
        { erro: "Os acessos da administração, do presidente e do vice-presidente são protegidos." },
        { status: 403 },
      );
    const restaurar = corpo.restaurar === true;
    const editar = restaurar ? cargo.editar : validarLista(corpo.editar);
    const consultar = restaurar ? cargo.consultar : validarLista(corpo.consultar);
    if (editar.some((item) => consultar.includes(item)))
      throw new ErroJsonInvalido("Escolha apenas um nível de acesso para cada menu.");
    const usuario = acesso.usuario!;
    const navegador = identificarNavegador(request);
    const { correta, bloqueio } = await conferirComLimite(
      navegador,
      usuario.acessoId,
      "propria",
      () =>
        confirmarSenhaDoAcesso(String(corpo.senhaAtual || ""), usuario.acessoId, usuario.versao),
    );
    if (bloqueio) {
      registrar("limite_atingido", {
        rota: "/api/cargos",
        status: 429,
        id: gerarCodigoOcorrencia(),
        ponto: "confirmacao_senha",
      });
      return guardarNavegador(
        Response.json(
          {
            erro: `Aguarde ${tempoDeEspera(bloqueio.tentarEm)} antes de tentar confirmar sua senha novamente.`,
          },
          { status: 429 },
        ),
        request,
        navegador,
      );
    }
    if (!correta) {
      registrar("login_recusado", {
        rota: "/api/cargos",
        status: 403,
        id: gerarCodigoOcorrencia(),
        ponto: "confirmacao_senha",
      });
      return guardarNavegador(
        Response.json(
          { erro: "Senha do acesso geral incorreta. Nenhuma permissão foi alterada." },
          { status: 403 },
        ),
        request,
        navegador,
      );
    }
    gravacaoIniciada = true;
    if (restaurar)
      await getD1()
        .prepare("DELETE FROM permissoes_cargos WHERE cargo = ?")
        .bind(cargo.chave)
        .run();
    else
      await getD1()
        .prepare(
          `INSERT INTO permissoes_cargos (cargo, editar_json, consultar_json) VALUES (?, ?, ?)
      ON CONFLICT(cargo) DO UPDATE SET editar_json = excluded.editar_json, consultar_json = excluded.consultar_json, atualizado_em = CURRENT_TIMESTAMP`,
        )
        .bind(cargo.chave, JSON.stringify(editar), JSON.stringify(consultar))
        .run();
    return guardarNavegador(
      Response.json(
        {
          item: {
            ...cargo,
            ...(await obterPermissoesCargo(cargo.chave)),
            personalizado: !restaurar,
            protegido: false,
          },
        },
        { headers: cabecalhos },
      ),
      request,
      navegador,
    );
  } catch (erro) {
    return responderErro(erro, "/api/cargos", {
      escrita: gravacaoIniciada,
      mensagemIndisponivel: gravacaoIniciada
        ? "Não foi possível confirmar se as permissões foram salvas. Recarregue a página e confira antes de repetir."
        : undefined,
      mensagemInterna: "Não foi possível alterar as permissões.",
    });
  }
}

// recusa menus inventados duplicados ou exclusivos da administração
function validarLista(valor: unknown): RecursoPainel[] {
  if (
    !Array.isArray(valor) ||
    valor.length > menusGerenciaveis.length ||
    valor.some((item) => !menusGerenciaveis.some((menu) => menu.chave === item)) ||
    new Set(valor).size !== valor.length
  )
    throw new ErroJsonInvalido(
      "Selecione menus válidos, sem repetições. A seção Administração não pode ser concedida a outros cargos.",
    );
  return valor;
}
