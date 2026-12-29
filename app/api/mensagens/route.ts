import { getD1 } from "../../../db";
import { garantirBanco } from "../../../db/inicializar";
import { anoDoPortal } from "../../conteudo/periodos";
import { exigirAdministradorApi, origemValida } from "../../lib/autorizacao";
import { contemTexto } from "../../lib/busca";
import { lerObjetoJson } from "../../lib/corpo-json";
import { responderErro } from "../../lib/erros-api";
import { idRecebido, textoRecebido } from "../../lib/entrada";
import { gerarCodigoOcorrencia, registrar } from "../../lib/registro";
import {
  comandosCobrancaNoLote,
  condicaoLimite,
  guardarNavegador,
  identificarNavegador,
  identificarRede,
  limiteDoLote,
} from "../../lib/limites";

// define o formato de uma mensagem no banco sem expor chave de envio
type LinhaMensagem = {
  id: number;
  nome: string;
  turma: string;
  assunto: string;
  titulo: string;
  mensagem: string;
  tipo_contato: string | null;
  contato: string | null;
  anonimo: number;
  status: string;
  criado_em: string;
  ano_protocolo: number | null;
};

type ConteudoMensagem = {
  nome: string;
  turma: string;
  assunto: string;
  titulo: string;
  mensagem: string;
  tipoContato: string;
  contato: string;
  anonimo: boolean;
};

// define os estados, contatos e formato aceito para a chave de envio
const estados = ["nova", "em_analise", "respondida", "arquivada"];
const tiposContato = ["whatsapp", "telefone", "email", "instagram", "outro"];
const mensagensPorPagina = 6;
const formatoChaveEnvio = /^[A-Za-z0-9_-]{16,64}$/;
const colunasMensagem =
  "id, nome, turma, assunto, titulo, mensagem, tipo_contato, contato, anonimo, status, criado_em, ano_protocolo";
const expressaoAnoProtocolo = "COALESCE(CAST(ano_protocolo AS TEXT), substr(criado_em, 1, 4))";

// lista as mensagens para o painel
export async function GET(request: Request) {
  // exige um administrador conectado
  const { resposta } = await exigirAdministradorApi("mensagens", request.method !== "GET");
  if (resposta) return resposta;

  try {
    // prepara o banco e lê os filtros
    await garantirBanco();
    const parametrosUrl = new URL(request.url).searchParams;
    const filtro =
      parametrosUrl.get("status") ||
      (parametrosUrl.get("arquivadas") === "1" ? "arquivada" : "nova");
    if (filtro !== "todas" && !estados.includes(filtro))
      return Response.json({ erro: "Escolha um filtro de mensagens válido." }, { status: 400 });
    const busca = normalizarBusca(parametrosUrl.get("busca"));
    const paginaSolicitada = inteiroPositivo(parametrosUrl.get("pagina"));
    // abre pelas novas e permite consultar cada etapa ou todas juntas
    const condicoes = [filtro === "todas" ? "1 = 1" : "status = ?"];
    const parametros: (string | number)[] = filtro === "todas" ? [] : [filtro];

    // adiciona a busca por protocolo preservando mensagens antigas e novas
    const completo = lerProtocolo(busca);
    if (completo) {
      // o protocolo inteiro vai direto à mensagem e confere o ano
      condicoes.push(`id = ? AND ${expressaoAnoProtocolo} = ?`);
      parametros.push(completo.id, completo.ano);
    } else if (busca) {
      const { sql, valores } = contemTexto(
        [`'GECEP-' || ${expressaoAnoProtocolo} || '-' || printf('%05d', id)`],
        busca,
      );
      condicoes.push(sql);
      parametros.push(...valores);
    }

    // conta o total de mensagens encontradas
    const d1 = getD1();
    const onde = condicoes.join(" AND ");
    const consultaTotal = d1.prepare(`SELECT COUNT(*) AS total FROM mensagens WHERE ${onde}`);
    const registroTotal = parametros.length
      ? await consultaTotal.bind(...parametros).first<{ total: number }>()
      : await consultaTotal.first<{ total: number }>();
    // calcula os dados da página atual
    const total = Number(registroTotal?.total ?? 0);
    const totalPaginas = Math.max(1, Math.ceil(total / mensagensPorPagina));
    const pagina = Math.min(paginaSolicitada, totalPaginas);
    const deslocamento = (pagina - 1) * mensagensPorPagina;

    // busca somente as mensagens da página sem trazer chave_envio
    const resultado = await d1
      .prepare(
        `SELECT ${colunasMensagem} FROM mensagens WHERE ${onde} ORDER BY criado_em DESC, id DESC LIMIT ? OFFSET ?`,
      )
      .bind(...parametros, mensagensPorPagina, deslocamento)
      .all<LinhaMensagem>();
    return Response.json({
      mensagens: resultado.results.map(formatarMensagem),
      pagina,
      total,
      totalPaginas,
      porPagina: mensagensPorPagina,
    });
  } catch (erro) {
    return respostaErro(erro);
  }
}

// recebe uma nova mensagem de participação
export async function POST(request: Request) {
  // bloqueia chamadas de outra origem
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });

  try {
    // prepara o banco e lê o corpo recebido
    await garantirBanco();
    const corpo = await lerObjetoJson(request);

    // campo escondido para bloquear robôs simples
    if (String(corpo.site ?? "").trim()) return new Response(null, { status: 204 });

    // aceita pedido sem chave (aba aberta antes da atualização) e recusa formato inválido
    let chaveEnvio: string | null = null;
    if (corpo.chaveEnvio !== undefined && corpo.chaveEnvio !== null) {
      if (typeof corpo.chaveEnvio !== "string" || !formatoChaveEnvio.test(corpo.chaveEnvio)) {
        return Response.json(
          { erro: "A chave de envio tem formato inválido." },
          { status: 400 },
        );
      }
      chaveEnvio = corpo.chaveEnvio;
    }

    // limpa e confere todos os campos
    const anonimo = corpo.anonimo === true;
    const nome = anonimo ? "" : textoRecebido(corpo.nome, "Nome", 100);
    const turma = anonimo ? "" : textoRecebido(corpo.turma, "Turma", 60);
    const assunto = textoRecebido(corpo.assunto, "Tipo de participação", 80);
    const titulo = textoRecebido(corpo.titulo, "Título da mensagem", 160);
    const mensagem = textoRecebido(corpo.mensagem, "Mensagem", 5000);
    const tipoContato = anonimo
      ? ""
      : textoRecebido(corpo.tipoContato, "Tipo de contato", 20).toLowerCase();
    const contato = anonimo ? "" : textoRecebido(corpo.contato, "Meio de contato", 200);

    // confirma os campos obrigatórios
    if ((!anonimo && (!nome || !turma)) || !assunto || !titulo || mensagem.length < 10) {
      return Response.json(
        { erro: "Preencha todos os campos e detalhe um pouco mais a mensagem." },
        { status: 400 },
      );
    }

    // valida o contato opcional
    const erroContato = validarContato(tipoContato, contato);
    if (erroContato) return Response.json({ erro: erroContato }, { status: 400 });

    const dadosMensagem: ConteudoMensagem = {
      nome,
      turma,
      assunto,
      titulo,
      mensagem,
      tipoContato,
      contato,
      anonimo,
    };

    // grava a mensagem, cobra o limite e lê o estado resultante no mesmo lote atômico
    const d1 = getD1();
    const navegador = identificarNavegador(request);
    const instante = new Date();
    const agora = Math.floor(instante.getTime() / 1000);
    const anoProtocolo = anoDoPortal(instante);
    const rede = await identificarRede(request, agora);
    const limiteLivre = condicaoLimite("mensagens", navegador, agora, rede);

    const comandos = [];
    if (chaveEnvio) {
      comandos.push(
        d1
          .prepare(
            `SELECT ${colunasMensagem} FROM mensagens
            WHERE chave_envio = ? AND chave_envio IS NOT NULL AND chave_envio <> ''`,
          )
          .bind(chaveEnvio),
      );
    }
    comandos.push(
      d1
        .prepare(
          `INSERT INTO mensagens (
            nome, turma, assunto, titulo, mensagem, tipo_contato, contato, anonimo, chave_envio, ano_protocolo
          )
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          WHERE ${
            chaveEnvio
              ? "NOT EXISTS (SELECT 1 FROM mensagens WHERE chave_envio = ? AND chave_envio IS NOT NULL AND chave_envio <> '') AND "
              : ""
          }${limiteLivre.sql}
          RETURNING id, criado_em, ano_protocolo`,
        )
        .bind(
          nome,
          turma,
          assunto,
          titulo,
          mensagem,
          tipoContato || null,
          contato || null,
          anonimo ? 1 : 0,
          chaveEnvio,
          anoProtocolo,
          ...(chaveEnvio ? [chaveEnvio] : []),
          ...limiteLivre.valores,
        ),
      ...comandosCobrancaNoLote("mensagens", navegador, agora, rede),
    );

    const resultados = await d1.batch(comandos);
    const limite = limiteDoLote("mensagens", resultados, agora);
    const existente = chaveEnvio
      ? (resultados[0].results[0] as LinhaMensagem | undefined)
      : undefined;

    if (existente) {
      // mesma chave com conteúdo diferente não expõe o protocolo nem altera o registro salvo
      if (!mesmoConteudo(existente, dadosMensagem)) {
        return guardarNavegador(
          Response.json(
            {
              erro: "Esta chave de envio já foi utilizada em outra mensagem. Tente enviar novamente.",
            },
            { status: 409 },
          ),
          request,
          navegador,
        );
      }
      const protocolo = formatarProtocolo(
        existente.id,
        existente.criado_em,
        existente.ano_protocolo,
      );
      return guardarNavegador(
        Response.json(
          { enviado: true, protocolo, criadoEm: existente.criado_em, limite },
          { status: 201 },
        ),
        request,
        navegador,
      );
    }

    const indiceInsercao = chaveEnvio ? 1 : 0;
    const inserida = resultados[indiceInsercao].results[0] as
      | { id: number; criado_em: string; ano_protocolo: number | null }
      | undefined;

    if (!inserida) {
      registrar("limite_atingido", {
        rota: "/api/mensagens",
        status: 429,
        id: gerarCodigoOcorrencia(),
        ponto: "mensagens_limite",
      });
      return guardarNavegador(
        Response.json(
          { erro: limite.aviso, limite },
          {
            status: 429,
            headers: { "retry-after": String(limite.tentarEm) },
          },
        ),
        request,
        navegador,
      );
    }

    const protocolo = formatarProtocolo(inserida.id, inserida.criado_em, inserida.ano_protocolo);
    return guardarNavegador(
      Response.json(
        { enviado: true, protocolo, criadoEm: inserida.criado_em, limite },
        { status: 201 },
      ),
      request,
      navegador,
    );
  } catch (erro) {
    return respostaErro(erro, true);
  }
}

// altera o estado de uma mensagem
export async function PUT(request: Request) {
  // exige uma chamada válida de administrador
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const { resposta } = await exigirAdministradorApi("mensagens", request.method !== "GET");
  if (resposta) return resposta;

  try {
    // prepara o banco e lê os dados recebidos
    await garantirBanco();
    const corpo = await lerObjetoJson(request);
    // valida o identificador e o novo estado
    const id = idRecebido(corpo.id, "Dados inválidos.");
    const status = String(corpo.status ?? "");
    if (!estados.includes(status)) {
      return Response.json({ erro: "Dados inválidos." }, { status: 400 });
    }
    // atualiza o estado da mensagem
    const resultado = await getD1()
      .prepare("UPDATE mensagens SET status = ? WHERE id = ? RETURNING id")
      .bind(status, id)
      .first<{ id: number }>();
    if (!resultado) return Response.json({ erro: "Mensagem não encontrada." }, { status: 404 });
    return Response.json({ atualizado: true });
  } catch (erro) {
    return respostaErro(erro, true);
  }
}

// preserva as mensagens mesmo quando a exclusão é pedida diretamente
export async function DELETE(request: Request) {
  // exige uma chamada válida de administrador
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const { resposta } = await exigirAdministradorApi("mensagens", request.method !== "GET");
  if (resposta) return resposta;

  return Response.json(
    { erro: "As mensagens não podem ser apagadas. Arquive a mensagem para mantê-la no histórico." },
    { status: 405, headers: { Allow: "GET, POST, PUT" } },
  );
}

// transforma uma linha do banco em resposta da api
function formatarMensagem(linha: LinhaMensagem) {
  return {
    id: linha.id,
    nome: linha.anonimo ? "" : linha.nome,
    turma: linha.anonimo ? "" : linha.turma,
    assunto: linha.assunto,
    titulo: linha.titulo,
    mensagem: linha.mensagem,
    protocolo: formatarProtocolo(linha.id, linha.criado_em, linha.ano_protocolo),
    tipoContato: linha.anonimo ? "" : (linha.tipo_contato ?? ""),
    contato: linha.anonimo ? "" : (linha.contato ?? ""),
    anonimo: Boolean(linha.anonimo),
    status: linha.status,
    criadoEm: linha.criado_em,
  };
}

// confere se um reenvio com a mesma chave carrega exatamente o mesmo conteúdo
function mesmoConteudo(salva: LinhaMensagem, recebida: ConteudoMensagem) {
  return (
    Boolean(salva.anonimo) === recebida.anonimo &&
    salva.nome === recebida.nome &&
    salva.turma === recebida.turma &&
    salva.assunto === recebida.assunto &&
    salva.titulo === recebida.titulo &&
    salva.mensagem === recebida.mensagem &&
    (salva.tipo_contato ?? "") === recebida.tipoContato &&
    (salva.contato ?? "") === recebida.contato
  );
}

// cria o protocolo com ano e identificador
function formatarProtocolo(id: number, criadoEm?: string, anoProtocolo?: number | null) {
  const ano =
    typeof anoProtocolo === "number" && Number.isInteger(anoProtocolo)
      ? String(anoProtocolo)
      : (criadoEm?.match(/^\d{4}/)?.[0] ?? String(anoDoPortal()));
  return `GECEP-${ano}-${String(id).padStart(5, "0")}`;
}

// separa o ano e o identificador de um protocolo inteiro
function lerProtocolo(busca: string) {
  const [, ano, numero] = busca.match(/^GECEP-(\d{4})-(\d{5,})$/) ?? [];
  const id = Number(numero);
  // zeros a mais ou números grandes demais não são de um protocolo
  if (!ano || !Number.isSafeInteger(id) || String(id).padStart(5, "0") !== numero) return null;
  return { id, ano };
}

// limpa o texto usado para buscar um protocolo
function normalizarBusca(valor: string | null) {
  // mantém somente letras números e traços
  return String(valor ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 40);
}

// transforma a página recebida em número positivo
function inteiroPositivo(valor: string | null) {
  const numero = Number(valor);
  return Number.isInteger(numero) && numero > 0 ? numero : 1;
}

// valida o meio de contato informado
function validarContato(tipo: string, contato: string) {
  if (!tipo && !contato) return "";
  if (!tiposContato.includes(tipo)) return "Escolha um tipo de contato válido.";
  if (!contato) return "Informe o meio de contato ou selecione “Não informar”.";

  // valida o formato de cada tipo de contato
  if (tipo === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contato)) {
    return "Informe um endereço de e-mail válido.";
  }
  if (
    (tipo === "whatsapp" || tipo === "telefone") &&
    !/^\d{10,11}$/.test(contato.replace(/\D/g, ""))
  ) {
    return "Informe um telefone com DDD e 10 ou 11 dígitos.";
  }
  if (tipo === "instagram" && !/^@[A-Za-z0-9._]{1,30}$/.test(contato)) {
    return "Informe um usuário válido do Instagram, como @usuario.";
  }
  return "";
}

// transforma erros em respostas da api
function respostaErro(erro: unknown, escrita = false) {
  return responderErro(erro, "/api/mensagens", { escrita });
}
