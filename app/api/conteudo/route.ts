// mantém os registros de cada gestão separados por ano
import { tiposComAno, anoDoRegistro } from "../../conteudo/ciclos";
import { anoDoPortal } from "../../conteudo/periodos";
import { getD1 } from "../../../db";
import { garantirBanco } from "../../../db/inicializar";
import { prepararAnoGestao, tiposDaGestao } from "../../conteudo/gestao-anual";
import { condicaoChapaLivre, validarChapa, validarMidiaChapa } from "../../conteudo/chapas";
import {
  camposPublicos,
  colunaDoAno,
  formatarLinha,
  anosComRegistros,
  lerRegistrosPublicos,
  listarNoticiasPublicas,
  ordemMaisRecente,
  separarCampos,
  type LinhaConteudo,
} from "../../conteudo/consulta-publica";
import type { TipoConteudo } from "../../conteudo/tipos";
import { exigirAdministradorApi, origemValida } from "../../lib/autorizacao";
import { ErroJsonInvalido, lerObjetoJson } from "../../lib/corpo-json";
import {
  centavos,
  enderecoRecebido,
  ErroEntrada,
  idRecebido,
  semMudanca,
  textoEditado,
} from "../../lib/entrada";
import { centavosSalvos } from "../../lib/dinheiro";
import { apresentacaoMembro } from "../../lib/equipe";
import { campoDoConteudo, limiteTextoConteudo } from "../../conteudo/campos-painel";
// valida os botões e protege os documentos que têm uma versão central
import { paginasPublicadas, caminhoInterno } from "../../conteudo/paginas";

import { noticiasPorPagina, paginasNoticiasValidas } from "../../conteudo/noticias-publicas";
import { consultarNoticiasPainel, prepararNoticia } from "../../conteudo/noticias-gestao";
import { ErroArmazenamento, reservarArquivos } from "../../arquivos/acesso";
import { marcarRetirados } from "../../arquivos/publicacao";
import { areaRestrita, recursoConteudo } from "../../lib/cargos";
import { areaPermitida, escolherArea, erroArea } from "../../lib/areas-registros";
import { obterUsuarioPainel } from "../../lib/sessao";
import { marcarHistoricoSemAlteracao } from "../../lib/historico-painel";
// mantém as vagas publicadas da equipe ligadas aos cargos do estatuto
import { condicaoVagaLivre, prepararMembroEquipe } from "../../conteudo/equipe";
import { validarContatosEquipe } from "../../conteudo/contatos-equipe";
import { enquadramentoValido } from "../../conteudo/foto-equipe";
// valida e protege as publicações das páginas modulares
import { validarServico } from "../../servicos/validacao";
import { moduloAtivo, obterModulos } from "../../servicos/banco";
import type { ModuloPortal } from "../../servicos/tipos";

// lista os tipos aceitos pela api
const tiposPermitidos: TipoConteudo[] = [
  "agenda",
  "cardapios",
  "membros",
  "chapas",
  "eventos",
  "noticias",
  "projetos",
  "documentos",
  "movimentos",
  "canais",
];

// lista os campos obrigatórios de cada tipo
const camposObrigatorios: Record<TipoConteudo, string[]> = {
  agenda: ["titulo", "data", "modalidade", "descricao"],
  cardapios: ["titulo", "data", "categoria", "turno", "descricao"],
  membros: ["nome"],
  chapas: ["nome", "resumo"],
  eventos: ["titulo", "data", "horario", "local", "categoria", "descricao"],
  noticias: ["titulo", "data", "categoria", "resumo"],
  projetos: ["titulo", "categoria", "estado", "texto"],
  documentos: ["titulo", "categoria", "tipo", "texto", "link"],
  movimentos: ["descricao", "data", "tipo", "categoria", "valor"],
  canais: ["titulo", "descricao", "link"],
};

// lista os conteúdos de um tipo
export async function GET(request: Request) {
  try {
    // prepara o banco e lê os parâmetros da busca
    await garantirBanco();
    const url = new URL(request.url);
    const tipo = url.searchParams.get("tipo") as TipoConteudo | null;
    const mostrarTodos = url.searchParams.get("todos") === "1";

    // valida o tipo solicitado
    if (!tipo || !tiposPermitidos.includes(tipo)) {
      return Response.json({ erro: "Tipo de conteúdo inválido." }, { status: 400 });
    }

    // exige administrador para mostrar rascunhos
    if (mostrarTodos) {
      const { acesso, resposta } = await exigirAdministradorApi(recursoConteudo(tipo), false);
      if (resposta) return resposta;
      const area = areaRestrita(acesso.usuario!.cargo);
      if (area) url.searchParams.set("areaResponsavel", area);
      else url.searchParams.delete("areaResponsavel");
    }

    if (tipo === "noticias" && mostrarTodos && url.searchParams.has("visao")) {
      const resultado = await consultarNoticiasPainel(url.searchParams);
      return Response.json(
        {
          itens: resultado.linhas.map((linha) => formatarLinha(linha as LinhaConteudo)),
          pagina: resultado.pagina,
          total: resultado.total,
        },
        { headers: { "cache-control": "private, no-store" } },
      );
    }

    if (tipo === "movimentos" && !mostrarTodos && url.searchParams.get("anos") === "1")
      return Response.json(
        { anos: await anosComRegistros("movimentos") },
        { headers: { "cache-control": "no-store" } },
      );

    // confere o ano pedido antes da consulta
    const anoPedido = url.searchParams.get("ano");
    const temAno = anoPedido && anoPedido !== "todos";
    const anoValido =
      tipo === "movimentos"
        ? /^[0-9]{1,4}$/.test(anoPedido || "") && Number(anoPedido) > 0
        : /^(19|20|21)\d{2}$/.test(anoPedido || "");
    if (temAno && !anoValido) throw new ErroJsonInvalido("Informe um ano válido.");
    if (mostrarTodos) {
      const itens = await listarConteudoPainel(tipo, url.searchParams);
      return Response.json({ itens }, { headers: { "cache-control": "no-store" } });
    }

    // o arquivo de notícias recebe só os cartões de uma página
    if (tipo === "noticias" && url.searchParams.has("pagina")) {
      const pagina = Math.floor(Number(url.searchParams.get("pagina"))) || 1;
      const paginasAbertas = paginasNoticiasValidas(url.searchParams.get("paginas"));
      const resultado = await listarNoticiasPublicas({
        pagina: Math.max(1, Math.min(100000, pagina)),
        busca: url.searchParams.get("busca") || "",
        ano: anoPedido || "todos",
        apos: url.searchParams.get("apos") || "",
        limite: paginasAbertas * noticiasPorPagina,
      });
      if (url.searchParams.get("anos") === "1") resultado.anos = await anosComRegistros("noticias");
      return Response.json(resultado, { headers: { "cache-control": "no-store" } });
    }

    // a api pública usa a mesma leitura das páginas
    const ano = temAno ? Number(anoPedido) : anoPedido === "todos" ? "todos" : undefined;
    let itens = await lerRegistrosPublicos(tipo, ano);
    if (tipo === "agenda" || tipo === "cardapios") {
      const modulos = await obterModulos();
      const modulo = tipo === "agenda" ? "calendario" : "cantina";
      if (!moduloAtivo(modulos, modulo))
        return Response.json({ erro: "Esta página está desativada." }, { status: 404 });
      if (tipo === "cardapios")
        itens = itens.filter((item) =>
          moduloAtivo(modulos, String(item.dados.categoria) as ModuloPortal),
        );
      if (tipo === "agenda") {
        const destinos = new Set((await paginasPublicadas()).map((pagina) => pagina.url));
        itens = itens.map((item) => ({
          ...item,
          dados: {
            ...item.dados,
            paginaUrl: destinos.has(String(item.dados.paginaUrl)) ? item.dados.paginaUrl : "",
          },
        }));
      }
    }
    // as anotações e os campos do painel ficam no servidor
    itens = itens.map((item) => ({
      ...item,
      dados: separarCampos(item.dados, camposPublicos[tipo]),
    }));
    return Response.json({ itens }, { headers: { "cache-control": "no-store" } });
  } catch (erro) {
    return respostaErro(erro);
  }
}

// inclui os rascunhos e respeita a área e o ano escolhidos no painel
async function listarConteudoPainel(tipo: TipoConteudo, busca: URLSearchParams) {
  const area = ["noticias", "projetos", "documentos", "eventos", "agenda", "cardapios"].includes(
    tipo,
  )
    ? busca.get("areaResponsavel")
    : null;
  const anoAtual = String(anoDoPortal());
  const anoPedido = busca.get("ano") === "todos" ? null : busca.get("ano");
  const ano = tipo === "movimentos" ? (anoPedido || anoAtual).padStart(4, "0") : anoPedido;
  if (tipo === "movimentos" && ano! > anoAtual) return [];
  const resultado = await getD1()
    .prepare(
      `SELECT * FROM conteudos WHERE tipo = ?${area ? " AND json_extract(dados_json, '$.areaResponsavel') = ?" : ""}${ano ? ` AND ${colunaDoAno(tipo)} = ?` : ""} ${ordemMaisRecente}`,
    )
    .bind(tipo, ...(area ? [area] : []), ...(ano ? [ano] : []))
    .all<LinhaConteudo>();
  return resultado.results.map(formatarLinha);
}

// cria um novo conteúdo
export async function POST(request: Request) {
  // exige uma chamada válida de administrador
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const usuario = await obterUsuarioPainel();
  if (!usuario)
    return Response.json({ erro: "Entre no painel para realizar esta ação." }, { status: 401 });

  let liberar = async () => {};
  try {
    // prepara e valida os dados recebidos
    await garantirBanco();
    const entrada = await lerObjetoJson(request);
    const corpo = validarCorpo(entrada);
    const { resposta: bloqueio } = await exigirAdministradorApi(recursoConteudo(corpo.tipo));
    if (bloqueio) return bloqueio;
    if (tiposDaGestao.includes(corpo.tipo)) {
      const revisao = await prepararAnoGestao(request, corpo.dados, entrada.senhaProximaGestao);
      if (revisao) return revisao;
    }
    corpo.dados.areaResponsavel = escolherArea(usuario, corpo.dados.areaResponsavel);
    liberar = await reservarArquivos({ pedido: request.url, recebido: corpo.dados }, usuario);
    if (corpo.tipo === "noticias") prepararNoticia(corpo.dados, corpo.publicado);
    if (corpo.tipo === "membros") await prepararMembroEquipe(corpo.dados, corpo.publicado);
    if (corpo.publicado) await validarBotoes(corpo.tipo, corpo.dados);
    if (corpo.tipo === "documentos" && corpo.dados.documentoOficial)
      throw new ErroJsonInvalido("Use a aba Estatuto e Regimento para alterar os PDFs oficiais.");
    const titulo = obterTitulo(corpo.tipo, corpo.dados);
    // salva o conteúdo e devolve a linha criada
    const resultado = await getD1()
      .prepare(
        `INSERT INTO conteudos (tipo, titulo, dados_json, publicado) SELECT ?, ?, ?, ? WHERE ${condicaoVagaLivre} AND ${condicaoChapaLivre} RETURNING *`,
      )
      .bind(
        corpo.tipo,
        titulo,
        JSON.stringify(corpo.dados),
        corpo.publicado ? 1 : 0,
        corpo.tipo,
        corpo.publicado ? 1 : 0,
        JSON.stringify(corpo.dados),
        -1,
        JSON.stringify(corpo.dados),
        JSON.stringify(corpo.dados),
        JSON.stringify(corpo.dados),
        corpo.tipo,
        corpo.publicado ? 1 : 0,
        -1,
        Number(corpo.dados.ano) || 0,
      )
      .first<LinhaConteudo>();

    if (!resultado)
      throw new ErroJsonInvalido(
        corpo.tipo === "chapas"
          ? "Já há uma chapa publicada para esta gestão. Arquive a anterior antes de publicar outra."
          : "A vaga mudou durante o salvamento. Recarregue a Equipe e confira quem está publicado.",
      );
    return Response.json({ item: resultado ? formatarLinha(resultado) : null }, { status: 201 });
  } catch (erro) {
    return respostaErro(erro);
  } finally {
    await liberar();
  }
}

// atualiza um conteúdo existente
export async function PUT(request: Request) {
  // exige uma chamada válida de administrador
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const usuario = await obterUsuarioPainel();
  if (!usuario)
    return Response.json({ erro: "Entre no painel para realizar esta ação." }, { status: 401 });

  let liberar = async () => {};
  try {
    // prepara o banco e lê o identificador
    await garantirBanco();
    const dadosRecebidos = await lerObjetoJson(request);
    const id = idRecebido(dadosRecebidos.id);
    // retira do portal sem revalidar os campos de um cadastro antigo
    if (dadosRecebidos.acao === "arquivar") {
      const registro = await getD1()
        .prepare("SELECT * FROM conteudos WHERE id = ?")
        .bind(id)
        .first<LinhaConteudo>();
      if (!registro || !tiposPermitidos.includes(registro.tipo))
        return Response.json({ erro: "Registro não encontrado." }, { status: 404 });
      const { resposta } = await exigirAdministradorApi(recursoConteudo(registro.tipo));
      if (resposta) return resposta;
      if (registro.tipo === "movimentos" && !movimentoDoAnoAtual(registro))
        return erroMovimentoArquivado();
      if (
        registro.tipo !== "movimentos" &&
        !areaPermitida(usuario, JSON.parse(registro.dados_json).areaResponsavel || "geral")
      )
        return erroArea();
      if (!registro.publicado && !registro.ja_publicado)
        return Response.json({ erro: "Este registro ainda é um rascunho." }, { status: 409 });
      await protegerDocumentoOficial(id);
      const item = await getD1()
        .prepare(
          `UPDATE conteudos SET publicado = 0,
        dados_json = CASE WHEN tipo = 'noticias' AND ja_publicado = 1 THEN
          json_set(dados_json, '$.jaPublicada', json('true'), '$.arquivada', json('true')) ELSE dados_json END,
        atualizado_em = CURRENT_TIMESTAMP
        WHERE id = ? AND (tipo <> 'movimentos' OR substr(json_extract(dados_json, '$.data'), 1, 4) = ?)
        RETURNING *`,
        )
        .bind(id, String(anoDoPortal()))
        .first<LinhaConteudo>();
      if (!item && registro.tipo === "movimentos") return erroMovimentoArquivado();
      return item
        ? Response.json({ item: formatarLinha(item) })
        : Response.json({ erro: "Registro não encontrado." }, { status: 404 });
    }
    // valida o restante do conteúdo e aceita o que o registro já tinha
    const anterior = await getD1()
      .prepare("SELECT * FROM conteudos WHERE id = ?")
      .bind(id)
      .first<LinhaConteudo>();
    const dadosAnteriores = anterior ? JSON.parse(anterior.dados_json) : {};
    const corpo = validarCorpo(
      dadosRecebidos,
      anterior?.tipo === dadosRecebidos.tipo ? dadosAnteriores : {},
    );
    const { resposta: bloqueio } = await exigirAdministradorApi(recursoConteudo(corpo.tipo));
    if (bloqueio) return bloqueio;
    if (tiposDaGestao.includes(corpo.tipo)) {
      const revisao = await prepararAnoGestao(
        request,
        corpo.dados,
        dadosRecebidos.senhaProximaGestao,
        anterior || undefined,
        corpo.publicado,
      );
      if (revisao) return revisao;
    }
    if (anterior?.tipo === "movimentos" && !movimentoDoAnoAtual(anterior))
      return erroMovimentoArquivado();
    const areaAnterior = dadosAnteriores.areaResponsavel || "geral";
    if (anterior && corpo.tipo !== "movimentos" && !areaPermitida(usuario, areaAnterior))
      return erroArea();
    corpo.dados.areaResponsavel = escolherArea(usuario, corpo.dados.areaResponsavel, areaAnterior);
    liberar = await reservarArquivos(
      {
        pedido: request.url,
        recebido: corpo.dados,
        salvo: dadosAnteriores,
        publicando: corpo.publicado && !anterior?.publicado,
      },
      usuario,
    );
    if (anterior && anterior.tipo !== corpo.tipo)
      throw new ErroJsonInvalido("Não é possível mudar o tipo deste registro.");
    if (corpo.tipo === "noticias")
      prepararNoticia(corpo.dados, corpo.publicado, anterior || undefined);
    if (corpo.tipo === "membros")
      await prepararMembroEquipe(
        corpo.dados,
        corpo.publicado,
        id,
        anterior ? dadosAnteriores : undefined,
      );
    await protegerDocumentoOficial(id);
    if (corpo.publicado) await validarBotoes(corpo.tipo, corpo.dados);
    if (corpo.tipo === "documentos" && corpo.dados.documentoOficial)
      throw new ErroJsonInvalido("Use a aba Estatuto e Regimento para alterar os PDFs oficiais.");
    const titulo = obterTitulo(corpo.tipo, corpo.dados);
    // atualiza o registro e sua data de alteração
    const d1 = getD1();
    const atualizacao = d1
      .prepare(
        `UPDATE conteudos
        SET tipo = ?, titulo = ?, dados_json = CASE WHEN tipo = 'noticias' THEN
          json_set(?, '$.jaPublicada', json(CASE WHEN publicado = 1 OR ja_publicado = 1 OR json_extract(dados_json, '$.jaPublicada') = 1 OR ? = 1 THEN 'true' ELSE 'false' END)) ELSE ? END,
          publicado = ?, atualizado_em = CURRENT_TIMESTAMP
        WHERE id = ? AND (tipo <> 'movimentos' OR substr(json_extract(dados_json, '$.data'), 1, 4) = ?)
          AND ${condicaoVagaLivre} AND ${condicaoChapaLivre} RETURNING *`,
      )
      .bind(
        corpo.tipo,
        titulo,
        JSON.stringify(corpo.dados),
        corpo.publicado ? 1 : 0,
        JSON.stringify(corpo.dados),
        corpo.publicado ? 1 : 0,
        id,
        String(anoDoPortal()),
        corpo.tipo,
        corpo.publicado ? 1 : 0,
        JSON.stringify(corpo.dados),
        id,
        JSON.stringify(corpo.dados),
        JSON.stringify(corpo.dados),
        JSON.stringify(corpo.dados),
        corpo.tipo,
        corpo.publicado ? 1 : 0,
        id,
        Number(corpo.dados.ano) || 0,
      );
    const [, { results }] = await d1.batch<LinhaConteudo>([
      marcarRetirados("conteudos", id, corpo.dados),
      atualizacao,
    ]);
    const resultado = results[0];

    // informa quando o registro não existe
    if (!resultado && anterior?.tipo === "movimentos") return erroMovimentoArquivado();
    if (!resultado)
      return Response.json(
        {
          erro: anterior
            ? corpo.tipo === "chapas"
              ? "Já há uma chapa publicada para esta gestão. Arquive a anterior antes de publicar outra."
              : "A vaga mudou durante o salvamento. Recarregue a Equipe e confira quem está publicado."
            : "Registro não encontrado.",
        },
        { status: anterior ? 409 : 404 },
      );
    return Response.json({ item: formatarLinha(resultado) });
  } catch (erro) {
    return respostaErro(erro);
  } finally {
    await liberar();
  }
}

// exclui um conteúdo
export async function DELETE(request: Request) {
  // exige uma chamada válida de administrador
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const usuario = await obterUsuarioPainel();
  if (!usuario)
    return Response.json({ erro: "Entre no painel para realizar esta ação." }, { status: 401 });

  try {
    // prepara o banco e valida o identificador
    await garantirBanco();
    const id = idRecebido(new URL(request.url).searchParams.get("id"));
    const registro = await getD1()
      .prepare("SELECT * FROM conteudos WHERE id = ?")
      .bind(id)
      .first<LinhaConteudo>();
    if (registro) {
      if (!tiposPermitidos.includes(registro.tipo))
        return Response.json({ erro: "Registro não encontrado." }, { status: 404 });
      const { resposta: bloqueio } = await exigirAdministradorApi(recursoConteudo(registro.tipo));
      if (bloqueio) return bloqueio;
      if (registro.tipo === "movimentos" && !movimentoDoAnoAtual(registro))
        return erroMovimentoArquivado();
      if (
        registro.tipo !== "movimentos" &&
        !areaPermitida(usuario, JSON.parse(registro.dados_json).areaResponsavel || "geral")
      )
        return erroArea();
    }
    // o banco conserva os registros que já passaram pelo portal
    await protegerDocumentoOficial(id);
    const d1 = getD1();
    const remocao = d1
      .prepare(
        `DELETE FROM conteudos WHERE id = ?
      AND (tipo <> 'movimentos' OR substr(json_extract(dados_json, '$.data'), 1, 4) = ?) RETURNING id`,
      )
      .bind(id, String(anoDoPortal()));
    const [, removidos] = await d1.batch([marcarRetirados("conteudos", id, null), remocao]);
    if (!removidos.results.length && registro?.tipo === "movimentos")
      return erroMovimentoArquivado();
    if (!removidos.results.length)
      return marcarHistoricoSemAlteracao(Response.json({ removido: true }));
    return Response.json({ removido: true });
  } catch (erro) {
    return respostaErro(erro);
  }
}

// preserva os lançamentos fora do exercício em andamento
function movimentoDoAnoAtual(linha: LinhaConteudo) {
  return String(JSON.parse(linha.dados_json).data || "").startsWith(`${anoDoPortal()}-`);
}

function erroMovimentoArquivado() {
  return Response.json(
    { erro: "Este lançamento está arquivado. Consulte o histórico da Transparência." },
    { status: 409 },
  );
}

// impede alterações paralelas que deixariam o leitor com um pdf diferente
async function protegerDocumentoOficial(id: number) {
  const oficial = await getD1()
    .prepare(
      "SELECT id FROM conteudos WHERE id = ? AND tipo = 'documentos' AND json_extract(dados_json, '$.documentoOficial') IS NOT NULL",
    )
    .bind(id)
    .first();
  if (oficial)
    throw new ErroJsonInvalido("Use a aba Estatuto e Regimento para atualizar este documento.");
}

// confere os endereços antes de publicar os botões opcionais
async function validarBotoes(tipo: TipoConteudo, dados: Record<string, unknown>) {
  if (
    tipo === "agenda" &&
    dados.paginaUrl &&
    !(await paginasPublicadas()).some((pagina) => pagina.url === dados.paginaUrl)
  )
    throw new ErroJsonInvalido(
      "Escolha uma página ou jogo que exista e esteja publicado no portal.",
    );
  if (tipo !== "noticias") return;
  if (dados.botaoInternoAtivo) {
    const endereco = caminhoInterno(String(dados.botaoInternoUrl || ""));
    if (
      !endereco ||
      !(await paginasPublicadas()).some(
        (pagina) => pagina.url === `${endereco.pathname}${endereco.hash}`,
      )
    )
      throw new ErroJsonInvalido("Escolha uma página pública válida para o botão do portal.");
  }
  if (dados.botaoExternoAtivo && !/^https?:\/\//.test(String(dados.botaoExternoUrl || "")))
    throw new ErroJsonInvalido("Informe um endereço completo para o botão externo.");
}

// lê e valida o corpo da chamada
// valida os dados de um conteúdo
function validarCorpo(corpo: Record<string, unknown>, salvo: Record<string, unknown> = {}) {
  // confirma o tipo e o formato dos dados
  const tipo = corpo.tipo as TipoConteudo;
  if (!tiposPermitidos.includes(tipo)) throw new Error("Tipo de conteúdo inválido.");
  if (!corpo.dados || typeof corpo.dados !== "object" || Array.isArray(corpo.dados)) {
    throw new Error("Preencha os dados do registro.");
  }

  // limpa os campos e encontra o título principal
  const entrada = corpo.dados as Record<string, unknown>;
  // a tela mostra o cargo calculado quando a ficha antiga não tem um título próprio
  if (tipo === "membros" && Object.keys(salvo).length)
    salvo = { ...salvo, cargoExibicao: apresentacaoMembro(salvo).titulo };
  const dados = lerCampos(tipo, entrada, salvo);
  // o período e a antecipação são calculados pelo servidor
  delete dados.antecipado;
  delete dados.agendado;
  delete dados.anoGestaoAutorizado;
  delete dados.senhaProximaGestao;
  delete dados.arquivadoAno;
  if (tipo === "chapas") Object.assign(dados, validarMidiaChapa(entrada, salvo));
  // salva a lista de contatos e substitui o campo antigo quando ela é enviada
  if (tipo === "membros" && entrada.contatos !== undefined) {
    dados.contatos = validarContatosEquipe(entrada.contatos);
    delete dados.contato;
  }
  if (tipo === "membros" && entrada.enquadramentoFoto !== undefined) {
    if (!enquadramentoValido(entrada.enquadramentoFoto))
      throw new ErroJsonInvalido("Ajuste novamente o enquadramento da foto.");
    dados.enquadramentoFoto = entrada.enquadramentoFoto;
  }
  validarServico(tipo, dados);
  if (tiposComAno.includes(tipo)) {
    if (
      dados.ano !== undefined &&
      dados.ano !== "" &&
      (!Number.isInteger(Number(dados.ano)) || Number(dados.ano) < 1900 || Number(dados.ano) > 2199)
    )
      throw new ErroJsonInvalido("Informe um ano válido.");
    dados.ano = anoDoRegistro(dados);
  }
  const titulo = obterTitulo(tipo, dados);
  if (!titulo) throw new Error("Informe um título válido.");

  // encontra os campos obrigatórios vazios
  const rascunhoNoticia = tipo === "noticias" && corpo.publicado === false;
  if (rascunhoNoticia && !dados.data)
    dados.data = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
      new Date(),
    );
  const ausentes = (rascunhoNoticia ? ["titulo"] : camposObrigatorios[tipo]).filter(
    (campo) => dados[campo] === "" || dados[campo] === undefined || dados[campo] === null,
  );
  if (ausentes.length) throw new Error(`Preencha os campos obrigatórios: ${ausentes.join(", ")}.`);
  if (tipo === "chapas") validarChapa(dados, salvo);
  if (
    ["noticias", "movimentos", "eventos"].includes(tipo) ||
    (tipo === "documentos" && dados.dataDocumento)
  ) {
    const data = String(tipo === "documentos" ? dados.dataDocumento : dados.data);
    const instante = new Date(`${data}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(data) ||
      Number.isNaN(instante.getTime()) ||
      instante.toISOString().slice(0, 10) !== data
    ) {
      throw new Error("Informe uma data válida para a publicação.");
    }
  }
  // valida os dados próprios das movimentações
  if (tipo === "movimentos") {
    // impede que o antigo aviso seja ativado por uma chamada direta
    if (dados.exemplo) throw new Error("Campo exemplo inválido para movimentações.");
    delete dados.exemplo;
    if (!String(dados.data).startsWith(`${anoDoPortal()}-`))
      throw new ErroJsonInvalido("A data do lançamento deve ser do ano atual.");
    if (!["entrada", "saida"].includes(String(dados.tipo)))
      throw new Error("Escolha entrada ou saída.");
    // o valor antigo só é mantido quando ainda pode ser entendido
    if (!semMudanca(dados.valor, salvo.valor) || centavosSalvos(dados.valor) === null)
      dados.valor = centavos(dados.valor) / 100;
  }
  if (
    tipo === "noticias" &&
    !rascunhoNoticia &&
    dados.imagemUrl &&
    (!dados.imagemAlt || !dados.creditoImagem)
  ) {
    throw new Error("Informe a descrição e o crédito da imagem.");
  }

  // devolve somente os dados aceitos
  return {
    tipo,
    dados,
    publicado: corpo.publicado !== false,
  };
}

// estes campos guardam listas e têm uma conferência própria
const camposCompostos = ["fotos", "links", "contatos", "enquadramentoFoto"];

// confere cada campo enviado e diz o nome dele quando algo não pode ser salvo
function lerCampos(
  tipo: TipoConteudo,
  entrada: Record<string, unknown>,
  salvo: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(entrada).map(([chave, valor]) => {
      if (valor === null || camposCompostos.includes(chave)) return [chave, ""];
      const campo = campoDoConteudo(tipo, chave);
      const rotulo = campo?.rotulo ?? chave;
      const limite = campo?.limite ?? limiteTextoConteudo;
      // um número salvo em campo de texto volta como o texto que a tela mostra
      if (typeof valor === "number" && campo && !["number", "checkbox"].includes(campo.tipo))
        valor = String(valor);
      if (typeof valor === "string") {
        if (!/url|link|contato/i.test(chave))
          return [chave, textoEditado(valor, rotulo, limite, salvo[chave])];
        try {
          return [chave, enderecoRecebido(valor, rotulo, limite, salvo[chave])];
        } catch (erro) {
          // a tela esconde este campo e a pessoa não teria como corrigir
          if (campo?.dependeDe && !entrada[campo.dependeDe]) return [chave, ""];
          throw erro;
        }
      }
      // só o campo de texto do formulário recusa números e opções
      const simples = typeof valor === "number" || typeof valor === "boolean";
      const aceito =
        !campo ||
        campo.tipo === "checkbox" ||
        (campo.tipo === "number" && typeof valor === "number");
      if (simples && aceito) return [chave, valor];
      // o que não faz parte do formulário continua sem ser gravado
      if (!campo) return [chave, ""];
      throw new ErroEntrada(`Confira o campo “${rotulo}”. O formato recebido não é válido.`);
    }),
  );
}

// escolhe o campo usado como título
function obterTitulo(tipo: TipoConteudo, dados: Record<string, unknown>) {
  if (tipo === "membros" || tipo === "chapas") return String(dados.nome ?? "").trim();
  if (tipo === "movimentos") return String(dados.descricao ?? "").trim();
  return String(dados.titulo ?? "").trim();
}

// transforma erros em respostas da api
function respostaErro(erro: unknown) {
  if (erro instanceof Error && erro.message.includes("registro_ja_publicado")) {
    return Response.json(
      { erro: "Este registro já foi publicado. Use a opção Arquivar para retirá-lo do portal." },
      { status: 409 },
    );
  }
  if (erro instanceof ErroArmazenamento)
    return Response.json({ erro: erro.message }, { status: 503 });
  if (erro instanceof ErroJsonInvalido)
    return Response.json({ erro: erro.message }, { status: 400 });
  // usa erro de entrada ou erro interno conforme a mensagem
  const mensagem = erro instanceof Error ? erro.message : "Não foi possível concluir a operação.";
  const status = /inválid|informe|preencha/i.test(mensagem) ? 400 : 500;
  if (status === 500) {
    console.error("Erro na API de conteúdo:", erro);
    return Response.json({ erro: "Não foi possível concluir a operação de conteúdo." }, { status });
  }
  return Response.json({ erro: mensagem }, { status });
}
