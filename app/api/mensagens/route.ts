import { getD1 } from "../../../db";
import { garantirBanco } from "../../../db/inicializar";
import { exigirAdministradorApi, origemValida } from "../../lib/autorizacao";
import { contemTexto } from "../../lib/busca";
import { ErroJsonInvalido, lerObjetoJson } from "../../lib/corpo-json";
import { idRecebido, textoRecebido } from "../../lib/entrada";
import {
  consumirTentativa,
  guardarNavegador,
  identificarNavegador,
  identificarRede,
} from "../../lib/limites";

// define o formato de uma mensagem no banco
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
};

// define os estados contatos e tamanho da página
const estados = ["nova", "em_analise", "respondida", "arquivada"];
const tiposContato = ["whatsapp", "telefone", "email", "instagram", "outro"];
const mensagensPorPagina = 6;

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

    // adiciona a busca por protocolo
    const completo = lerProtocolo(busca);
    if (completo) {
      // o protocolo inteiro vai direto à mensagem e confere o ano
      condicoes.push("id = ? AND substr(criado_em, 1, 4) = ?");
      parametros.push(completo.id, completo.ano);
    } else if (busca) {
      const { sql, valores } = contemTexto(
        ["'GECEP-' || substr(criado_em, 1, 4) || '-' || printf('%05d', id)"],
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

    // busca somente as mensagens da página
    const resultado = await d1
      .prepare(
        `SELECT * FROM mensagens WHERE ${onde} ORDER BY criado_em DESC, id DESC LIMIT ? OFFSET ?`,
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

    // aplica o limite no servidor mesmo que a pessoa tente enviar por outra aba
    const navegador = identificarNavegador(request);
    const agora = Math.floor(Date.now() / 1000);
    const rede = await identificarRede(request, agora);
    const tentativa = await consumirTentativa("mensagens", navegador, agora, rede);
    if (!tentativa.permitido) {
      return guardarNavegador(
        Response.json(
          { erro: tentativa.limite.aviso, limite: tentativa.limite },
          {
            status: 429,
            headers: { "retry-after": String(tentativa.limite.tentarEm) },
          },
        ),
        request,
        navegador,
      );
    }

    // salva a mensagem e devolve seu protocolo
    let resultado;
    try {
      resultado = await getD1()
        .prepare(
          `INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem, tipo_contato, contato, anonimo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, criado_em`,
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
        )
        .first<{ id: number; criado_em: string }>();
      if (!resultado) throw new Error("A mensagem não foi salva.");
    } catch (erro) {
      // devolve a tentativa quando o banco não consegue salvar a mensagem
      await tentativa.devolver();
      throw erro;
    }

    const protocolo = formatarProtocolo(resultado?.id ?? 0, resultado?.criado_em);
    return guardarNavegador(
      Response.json(
        { enviado: true, protocolo, criadoEm: resultado?.criado_em, limite: tentativa.limite },
        { status: 201 },
      ),
      request,
      navegador,
    );
  } catch (erro) {
    return respostaErro(erro);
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
    return respostaErro(erro);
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
    protocolo: formatarProtocolo(linha.id, linha.criado_em),
    tipoContato: linha.anonimo ? "" : (linha.tipo_contato ?? ""),
    contato: linha.anonimo ? "" : (linha.contato ?? ""),
    anonimo: Boolean(linha.anonimo),
    status: linha.status,
    criadoEm: linha.criado_em,
  };
}

// cria o protocolo com ano e identificador
function formatarProtocolo(id: number, criadoEm?: string) {
  const anoCriacao = criadoEm?.match(/^\d{4}/)?.[0];
  const ano = anoCriacao ?? String(new Date().getFullYear());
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
function respostaErro(erro: unknown) {
  if (erro instanceof ErroJsonInvalido)
    return Response.json({ erro: erro.message }, { status: 400 });
  console.error("Erro na API de mensagens:", erro);
  return Response.json({ erro: "Não foi possível concluir a operação." }, { status: 500 });
}
