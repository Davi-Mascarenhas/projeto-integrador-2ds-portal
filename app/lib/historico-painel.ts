// descreve as ações salvas sem guardar senhas ou o formulário completo
import { getD1 } from "../../db";
import { garantirBanco } from "../../db/inicializar";
import { NOME_COOKIE_SESSAO, obterUsuarioPeloToken, type UsuarioPainel } from "./sessao";
import type { AcessoSalvo } from "./senhas-painel";
import { obterCargo } from "./cargos";

type Objeto = Record<string, unknown>;
type Alvo = { tabela: string; nome: string; cadastrado?: boolean; arquivar?: boolean };
type ContextoAcao = {
  // linha própria deste pedido no histórico
  linha: number;
  usuario: UsuarioPainel;
  recurso: string;
  metodo: string;
  entidade: string;
  acao: string;
  tipo: string;
  id: number;
  cargoAlvo: string;
  dados: Objeto;
  anterior: Objeto | null;
  alvo: Alvo;
};

// lê os dados de exclusão conforme a rota que os consome
function comandoExclusaoDaRota(
  request: Request,
  recurso: string,
  corpo: Objeto,
): { entidade: string; acao: string; id: number } {
  const parametros = new URL(request.url).searchParams;
  const endereco = {
    entidade: parametros.get("entidade"),
    acao: parametros.get("acao"),
    id: parametros.get("id"),
  };
  let origem: { entidade?: unknown; acao?: unknown; id?: unknown };
  if (recurso === "acessos") origem = corpo;
  else if (
    recurso === "mapa" &&
    !(parametros.get("entidade") || parametros.get("id"))
  )
    origem = corpo;
  else origem = endereco;
  return {
    entidade: texto(origem.entidade),
    acao: recurso === "acessos" ? "" : texto(origem.acao),
    id: numeroDoRegistro(origem.id),
  };
}

export const CABECALHO_HISTORICO_SEM_ALTERACAO = "x-gecep-historico-sem-alteracao";

// evita concluir uma exclusão que não apagou registro
export function marcarHistoricoSemAlteracao(resposta: Response) {
  const cabecalhos = new Headers(resposta.headers);
  cabecalhos.set(CABECALHO_HISTORICO_SEM_ALTERACAO, "1");
  return new Response(resposta.body, {
    status: resposta.status,
    statusText: resposta.statusText,
    headers: cabecalhos,
  });
}

// cria uma entrada diferente para cada login correto
export async function registrarEntradaPainel(acesso: Pick<AcessoSalvo, "id" | "nome" | "cargo">) {
  await garantirBanco();
  const linha = await getD1()
    .prepare("INSERT INTO entradas_painel (acesso_id, nome, cargo) VALUES (?, ?, ?) RETURNING id")
    .bind(acesso.id, acesso.nome, acesso.cargo)
    .first<{ id: number }>();
  if (!linha) throw new Error("Não foi possível registrar a entrada no painel.");
  return linha.id;
}

// identifica o registro e grava a ação como pendente antes de a rota alterar alguma coisa
export async function prepararHistoricoAcao(request: Request): Promise<ContextoAcao | null> {
  const caminho = new URL(request.url);
  const recurso = caminho.pathname.split("/")[2];
  if (
    !["POST", "PUT", "DELETE"].includes(request.method) ||
    ![
      "conteudo",
      "eventos",
      "interclasses",
      "reunioes",
      "representantes",
      "mapa",
      "arquivos",
      "documentos-oficiais",
      "acessos",
      "senha-geral",
      "cargos",
      "mensagens",
      "modulos",
      "calendario",
    ].includes(recurso)
  )
    return null;
  if (recurso === "mensagens" && request.method === "POST") return null;
  const token = tokenDaRota(request.headers.get("cookie") || "");
  if (!token) return null;
  let usuario: UsuarioPainel | null;
  try {
    usuario = await obterUsuarioPeloToken(token);
  } catch {
    return null;
  }
  if (!usuario) return null;
  let corpo: Objeto = {};
  const envioArquivo = recurso === "arquivos" && request.method === "POST";
  if (!envioArquivo && request.body) {
    let recebido: unknown = null;
    try {
      recebido = await request.clone().json();
    } catch {
      if (request.method !== "DELETE") return null;
    }
    if (objeto(recebido) === recebido) corpo = objeto(recebido);
    else if (request.method !== "DELETE") return null;
  }
  let entidade: string;
  let acao: string;
  let id: number;
  if (request.method === "DELETE") {
    ({ entidade, acao, id } = comandoExclusaoDaRota(request, recurso, corpo));
  } else {
    // a consulta pública do mapa vale só para as turmas
    entidade =
      recurso === "mapa" && corpo.acao === "consulta_publica"
        ? "turmas"
        : texto(corpo.entidade || caminho.searchParams.get("entidade"));
    acao =
      recurso === "acessos" ? (corpo.solicitar === true ? "solicitar" : "") : texto(corpo.acao);
    id = numeroDoRegistro(corpo.id ?? caminho.searchParams.get("id"));
  }
  const tipo = texto(corpo.tipo);
  const dados = objeto(corpo.dados);
  // a senha provisória só serve para criar a senha pessoal
  if (usuario.provisoria && (recurso !== "senha-geral" || (acao && acao !== "ativar"))) return null;
  let alvo = alvoDaAcao(recurso, entidade, tipo);
  if (!alvo) return null;
  let anterior: Objeto | null = null;
  if (alvo.tabela && id && (request.method !== "POST" || acao))
    anterior = await getD1()
      .prepare(`SELECT * FROM ${alvo.tabela} WHERE id = ?`)
      .bind(id)
      .first<Objeto>();
  // o tipo verdadeiro da linha mantém exclusões de conteúdos com o nome correto
  if (recurso === "conteudo" && anterior)
    alvo = alvoDaAcao(recurso, "", texto(anterior.tipo)) ?? alvo;
  // conserva somente os sinais usados na frase e nunca os dados de senha
  const contexto = {
    usuario,
    recurso,
    metodo: request.method,
    entidade,
    acao,
    tipo,
    id,
    cargoAlvo: texto(corpo.cargo),
    anterior,
    alvo,
    dados: {
      publicado: corpo.publicado ?? dados.publicado,
      destaque: dados.destaque,
      ativo: dados.ativo,
      status: corpo.status,
      confirmarDiferente: corpo.confirmarDiferente === true,
      visivel: corpo.visivel,
      excluir: caminho.searchParams.get("acao") === "excluir",
    },
  };
  const linha = await getD1()
    .prepare(
      "INSERT INTO acoes_painel (entrada_id, resumo, recurso, situacao) VALUES (?, ?, ?, 'pendente') RETURNING id",
    )
    .bind(usuario.entradaId, resumirTentativa(contexto), recurso)
    .first<{ id: number }>();
  if (!linha) throw new Error("O histórico não devolveu a ação pendente.");
  return { ...contexto, linha: linha.id };
}

// confirma a ação aceita, retira a recusada e mantém a dúvida como pendente
export async function concluirHistoricoAcao(
  contexto: ContextoAcao | null,
  resposta: Response,
  semAlteracao = false,
) {
  if (!contexto) return;
  if (semAlteracao) {
    await getD1()
      .prepare("DELETE FROM acoes_painel WHERE id = ? AND situacao = 'pendente'")
      .bind(contexto.linha)
      .run();
    return;
  }
  if (!resposta.ok) {
    // a importação grava em grupos e um conflito pode chegar depois do primeiro
    const parcial = contexto.acao === "importar" && resposta.status === 409;
    if (resposta.status >= 400 && resposta.status < 500 && !parcial)
      await getD1()
        .prepare("DELETE FROM acoes_painel WHERE id = ? AND situacao = 'pendente'")
        .bind(contexto.linha)
        .run();
    return;
  }
  let resultado: Objeto = {};
  if (resposta.headers.get("content-type")?.includes("application/json"))
    resultado = objeto(await resposta.clone().json());
  const item = objeto(resultado.item);
  const registro = Object.keys(objeto(item.item)).length ? objeto(item.item) : item;
  const nome =
    nomeDoRegistro(registro) || nomeDoRegistro(contexto.anterior) || texto(resultado.nome);
  // a hora passa a ser a do fim da alteração
  await getD1()
    .prepare(
      "UPDATE acoes_painel SET resumo = ?, situacao = 'concluida', criado_em = CURRENT_TIMESTAMP WHERE id = ? AND situacao = 'pendente'",
    )
    .bind(resumirAcao(contexto, nome, registro), contexto.linha)
    .run();
}

const tentativas = new Map([
  ["duplicar", "duplicação"],
  ["importar", "importação"],
  ["arquivar", "arquivamento"],
  ["destituir", "encerramento do mandato"],
  ["adicionar_turmas", "inclusão de turmas"],
  ["trocar_turmas", "troca de turmas da chave"],
  ["gerar_chave", "geração da chave"],
  ["registrar_resultado", "registro de resultado"],
  ["atualizar_jogo", "atualização de jogo"],
  ["definir_campeao", "definição do campeão"],
  ["gerar_presencas", "geração da lista de presença"],
  ["publicacao_presencas", "mudança na visibilidade da lista de presença"],
  ["status_presencas", "mudança nas situações de presença"],
  ["consulta_publica", "mudança na consulta pública"],
  ["solicitar", "solicitação aos três titulares"],
  ["ativar", "definição da senha pessoal"],
  ["aprovar", "aprovação"],
  ["recusar", "recusa"],
  ["cancelar", "cancelamento"],
]);

// diz o que foi tentado sem afirmar que aconteceu e sem citar o que veio no formulário
function resumirTentativa(contexto: Omit<ContextoAcao, "linha">) {
  const { recurso, metodo, entidade, acao, dados, anterior, alvo } = contexto;
  // a mensagem é citada só pelo número para não mostrar quem escreveu
  if (recurso === "mensagens")
    return `Mensagem #${contexto.id}: tentativa de ${metodo === "DELETE" ? "exclusão" : "mudança de situação"}`;
  if (recurso === "cargos") {
    const cargo = obterCargo(contexto.cargoAlvo)?.nome;
    return `Permissões do cargo${cargo ? ` “${cargo}”` : ""}: tentativa de mudança`;
  }
  const nome = nomeDoRegistro(anterior);
  const quem =
    recurso === "senha-geral" && acao !== "ativar"
      ? "Solicitação de acesso"
      : `${recurso === "senha-geral" ? "Acesso" : alvo.nome}${nome ? ` “${nome}”` : ""}`;
  let tentativa = tentativas.get(acao);
  if (!tentativa) {
    if (metodo === "DELETE" || (entidade === "participantes" && dados.ativo === false))
      tentativa = alvo.arquivar && !dados.excluir ? "arquivamento" : "exclusão";
    else if (recurso === "acessos")
      tentativa = metodo === "POST" ? "criação" : "substituição da senha";
    else if (recurso === "arquivos")
      tentativa = metodo === "POST" ? "envio à biblioteca" : "mudança de visibilidade";
    else if (metodo === "POST") tentativa = "cadastro";
    else tentativa = alvo.tabela ? "edição" : "atualização";
  }
  return `${quem}: tentativa de ${tentativa}`;
}

// usa frases previsíveis para facilitar a leitura do histórico
function resumirAcao(contexto: ContextoAcao, nome: string, registro: Objeto) {
  const { recurso, metodo, entidade, acao, dados, anterior, alvo } = contexto;
  const feminino = [
    "Notícia",
    "Turma",
    "Sala ou local",
    "Categoria do mapa",
    "Fase do campeonato",
    "Partida",
    "Atualização do campeonato",
    "Reunião",
    "Votação",
    "Presença",
  ].includes(alvo.nome);
  const flexionar = (verbo: string) =>
    feminino && verbo.endsWith("o") ? `${verbo.slice(0, -1)}a` : verbo;
  const citado = nome ? ` “${nome}”` : "";
  if (recurso === "arquivos")
    return metodo === "POST"
      ? `Arquivo${citado} enviado à biblioteca`
      : metodo === "DELETE"
        ? "Arquivo removido da biblioteca"
        : "Visibilidade de arquivo atualizada";
  if (recurso === "documentos-oficiais") return "Versão de documento oficial atualizada no portal";
  if (recurso === "senha-geral") {
    if (acao === "ativar") return "Senha pessoal do titular definida";
    if (acao === "aprovar") return "Solicitação de acesso aprovada";
    if (acao === "recusar") return "Solicitação de acesso recusada";
    return "Solicitação de acesso cancelada";
  }
  if (recurso === "acessos" && acao === "solicitar")
    return "Solicitação de acesso enviada aos três titulares";
  if (recurso === "acessos")
    return metodo === "POST"
      ? "Novo acesso criado no registro de senhas"
      : metodo === "DELETE"
        ? `Acesso${citado} revogado`
        : `Senha do acesso${citado} substituída`;
  if (recurso === "modulos") return "Páginas e setores do portal atualizados";
  if (recurso === "calendario") return "Calendário escolar atualizado";
  if (recurso === "cargos") return `Permissões do cargo${citado} atualizadas`;
  if (recurso === "mensagens")
    return metodo === "DELETE"
      ? `Mensagem #${contexto.id} excluída`
      : `Situação da mensagem #${contexto.id} atualizada`;
  if (acao === "consulta_publica")
    return `${alvo.nome}${citado} de ${Number(anterior?.ano)} ${
      dados.visivel ? `${flexionar("devolvido")} à` : `${flexionar("retirado")} da`
    } consulta pública`;
  const especiais: Record<string, string> = {
    duplicar: `${alvo.nome}${citado} ${flexionar("duplicado")} como rascunho`,
    importar: "Dados do mapa importados",
    adicionar_turmas: "Turmas adicionadas ao campeonato",
    trocar_turmas: "Turmas da chave do campeonato trocadas",
    gerar_chave: "Chave do campeonato gerada",
    registrar_resultado: "Resultado de partida registrado",
    atualizar_jogo: "Jogo do campeonato atualizado",
    definir_campeao: dados.confirmarDiferente
      ? "Campeão diferente do vencedor da final definido"
      : "Campeão do campeonato definido",
    gerar_presencas: "Lista de presença gerada para a reunião",
    publicacao_presencas: "Visibilidade da lista de presença atualizada",
    status_presencas: "Situações de presença atualizadas em lote",
  };
  if (especiais[acao]) return especiais[acao];
  if (metodo === "DELETE" || (entidade === "participantes" && dados.ativo === false)) {
    const verbo = alvo.arquivar && !dados.excluir ? "arquivado" : "excluído";
    return `${alvo.nome}${citado} ${flexionar(verbo)}`;
  }
  // explica quando uma turma sai do público ou volta do arquivo
  if (recurso === "mapa" && entidade === "turmas" && metodo === "PUT") {
    if (dados.ativo === false) return `Turma${citado} arquivada`;
    if (anterior?.ativo === 0 && dados.ativo === true) return `Turma${citado} restaurada`;
    if (dados.publicado === false && anterior?.publicado === 1)
      return `Turma${citado} retirada do público`;
  }
  if (recurso === "conteudo" && (contexto.tipo === "noticias" || anterior?.tipo === "noticias")) {
    const antigos = objetoJson(anterior?.dados_json);
    if (dados.publicado === false)
      return antigos.jaPublicada || anterior?.publicado
        ? `Notícia${citado} arquivada`
        : `Rascunho da notícia${citado} salvo`;
    if (dados.destaque === false && antigos.destaque)
      return `Destaque da notícia${citado} encerrado`;
  }
  const antesPublicado = anterior?.publicado;
  if (metodo === "PUT" && antesPublicado === 0 && dados.publicado === true)
    return `${alvo.nome}${citado} ${flexionar("publicado")}`;
  if (metodo === "POST")
    return `${alvo.nome}${citado} ${flexionar(alvo.cadastrado ? "cadastrado" : registro.publicado ? "publicado" : "criado")}`;
  return `${alvo.nome}${citado} ${flexionar("atualizado")}`;
}

// escolhe apenas tabelas conhecidas para buscar os nomes dos registros
function alvoDaAcao(recurso: string, entidade: string, tipo: string): Alvo | null {
  if (recurso === "conteudo")
    return {
      tabela: "conteudos",
      nome:
        (
          {
            agenda: "Compromisso do calendário",
            cardapios: "Item de cardápio",
            noticias: "Notícia",
            projetos: "Projeto",
            documentos: "Documento",
            membros: "Integrante",
            chapas: "Chapa eleita",
            movimentos: "Lançamento financeiro",
            canais: "Canal de contato",
            eventos: "Evento",
          } as Record<string, string>
        )[tipo] || "Conteúdo",
      cadastrado: ["membros", "movimentos", "canais"].includes(tipo),
    };
  if (recurso === "mapa")
    return (
      (
        {
          turmas: { tabela: "turmas_atividades", nome: "Turma", cadastrado: true },
          locais: { tabela: "locais_colegio", nome: "Sala ou local", cadastrado: true },
          ensalamentos: { tabela: "ensalamentos", nome: "Ensalamento", cadastrado: true },
          categorias: { tabela: "categorias_mapa", nome: "Categoria do mapa", cadastrado: true },
        } as Record<string, Alvo>
      )[entidade] || { tabela: "", nome: "Mapa" }
    );
  if (recurso === "eventos")
    return entidade === "documentos"
      ? { tabela: "documentos_eventos", nome: "Documento de evento", arquivar: true }
      : { tabela: "eventos_internos", nome: "Evento", arquivar: true };
  if (recurso === "interclasses")
    return (
      (
        {
          documentos: {
            tabela: "documentos_campeonato",
            nome: "Documento do campeonato",
            arquivar: true,
          },
          participantes: {
            tabela: "participantes_campeonato",
            nome: "Participante do campeonato",
            cadastrado: true,
            arquivar: true,
          },
          fases: { tabela: "fases_campeonato", nome: "Fase do campeonato", arquivar: true },
          partidas: { tabela: "partidas", nome: "Partida", arquivar: true },
          atualizacoes: {
            tabela: "atualizacoes_campeonato",
            nome: "Atualização do campeonato",
            arquivar: true,
          },
        } as Record<string, Alvo>
      )[entidade] || { tabela: "campeonatos", nome: "Campeonato", arquivar: true }
    );
  if (recurso === "reunioes")
    return (
      (
        {
          documentos: {
            tabela: "documentos_reuniao",
            nome: "Documento de reunião",
            arquivar: true,
          },
          itens: { tabela: "itens_reuniao", nome: "Item de reunião", arquivar: true },
          votacoes: { tabela: "votacoes_reuniao", nome: "Votação", arquivar: true },
          presencas: {
            tabela: "presencas_reuniao",
            nome: "Presença",
            cadastrado: true,
            arquivar: true,
          },
        } as Record<string, Alvo>
      )[entidade] || { tabela: "reunioes", nome: "Reunião", arquivar: true }
    );
  return (
    (
      {
        modulos: { tabela: "", nome: "Páginas e módulos" },
        calendario: { tabela: "", nome: "Calendário escolar" },
        representantes: {
          tabela: "representantes",
          nome: "Representante",
          cadastrado: true,
          arquivar: true,
        },
        acessos: { tabela: "acessos_painel", nome: "Acesso" },
        "senha-geral": { tabela: "", nome: "Aprovação" },
        cargos: { tabela: "", nome: "Cargo" },
        arquivos: { tabela: "", nome: "Arquivo" },
        "documentos-oficiais": { tabela: "", nome: "Documento oficial" },
        mensagens: { tabela: "mensagens", nome: "Mensagem" },
      } as Record<string, Alvo>
    )[recurso] || null
  );
}
function objeto(valor: unknown): Objeto {
  return valor && typeof valor === "object" && !Array.isArray(valor) ? (valor as Objeto) : {};
}
// um id malformado não acha registro e a própria rota recusa o pedido
function numeroDoRegistro(valor: unknown) {
  try {
    const numero = Number(valor);
    return Number.isSafeInteger(numero) ? numero : 0;
  } catch {
    return 0;
  }
}
// com o cookie repetido a rota usa o último legível e o histórico precisa ver a mesma sessão
function tokenDaRota(cookies: string) {
  let token = "";
  for (const parte of cookies.split(";").map((item) => item.trim())) {
    if (!parte.startsWith(`${NOME_COOKIE_SESSAO}=`)) continue;
    try {
      token = decodeURIComponent(parte.slice(NOME_COOKIE_SESSAO.length + 1));
    } catch {
      // um valor quebrado também é ignorado pela rota
    }
  }
  return token;
}
function objetoJson(valor: unknown) {
  try {
    return objeto(JSON.parse(String(valor || "{}")));
  } catch {
    return {};
  }
}
function texto(valor: unknown) {
  return typeof valor === "string"
    ? valor
        .replace(/[\u0000-\u001f]/g, " ")
        .trim()
        .slice(0, 180)
    : "";
}
function nomeDoRegistro(registro: Objeto | null) {
  return registro
    ? texto(registro.nome || registro.titulo || registro.nome_exibicao || registro.descricao)
    : "";
}
