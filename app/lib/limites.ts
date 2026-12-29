import { createHmac } from "node:crypto";
import { getD1 } from "../../db";
import { garantirBanco } from "../../db/inicializar";
import { dataDoPortal } from "../conteudo/periodos";
import type { AcaoLimitada, EstadoLimite, SenhaConfirmada } from "./limites-tipos";
import { ConfiguracaoPainelInvalida, segredoSessao } from "./senhas-painel";
import { gerarCodigoOcorrencia, registrar, tipoDoErro } from "./registro";

// guarda os prazos em segundos e o nome do cookie do navegador
const HORA = 60 * 60;
const DIA = 24 * HORA;
const ESPERA_SENHA = 15 * 60;
const COOKIE_NAVEGADOR = "gecep_navegador";

// o colégio inteiro sai por um só endereço e por isso a rede tem uma folga maior
const limitesRede = {
  mensagens: { maximo: 300, periodo: HORA },
  login: { maximo: 40, periodo: ESPERA_SENHA },
};
const avisosRede = {
  mensagens:
    "Muitas mensagens foram enviadas por esta rede neste período. Aguarde até o horário indicado para enviar a sua.",
  login:
    "Houve muitas tentativas de entrada nesta rede. Por segurança, aguarde antes de tentar novamente.",
};
const cincoErros = "Você fez cinco tentativas sem conseguir entrar.";

// descreve um contador salvo no banco
type Contador = { tentativas: number; expira_em: number; bloqueado_ate: number };

// reconhece o navegador sem usar nome contato ou endereço de rede
export function identificarNavegador(request: Request) {
  const recebido = request.headers
    .get("cookie")
    ?.split(";")
    .map((parte) => parte.trim())
    .find((parte) => parte.startsWith(`${COOKIE_NAVEGADOR}=`))
    ?.slice(COOKIE_NAVEGADOR.length + 1);
  return recebido && /^[a-f0-9-]{36}$/.test(recebido) ? recebido : crypto.randomUUID();
}

// mantém o mesmo identificador ao recarregar ou abrir outra aba
export function guardarNavegador(resposta: Response, request: Request, navegador: string) {
  const seguro = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  resposta.headers.append(
    "set-cookie",
    `${COOKIE_NAVEGADOR}=${navegador}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${365 * DIA}${seguro}`,
  );
  resposta.headers.set("cache-control", "no-store");
  return resposta;
}

const lerContador =
  "SELECT tentativas, expira_em, bloqueado_ate FROM limites_navegador WHERE navegador = ? AND acao = ?";

// consulta o prazo sem gastar uma tentativa e considera a rede quando ela é informada
export async function consultarLimite(
  acao: AcaoLimitada,
  navegador: string,
  agora = Math.floor(Date.now() / 1000),
  rede: string | null = null,
) {
  await garantirBanco();
  const banco = getD1();
  const [doNavegador, daRede] = await banco.batch<Contador>([
    banco.prepare(lerContador).bind(navegador, acao),
    banco.prepare(lerContador).bind(rede ?? "", acao),
  ]);
  return maiorEspera(
    estadoDoLimite(acao, doNavegador.results[0], agora),
    estadoDaRede(acao, daRede.results[0], agora),
  );
}

// um navegador em espera não ocupa a vaga da rede nem da conta
const navegadorLivre = `NOT EXISTS (SELECT 1 FROM limites_navegador
  WHERE navegador = ? AND acao = ? AND bloqueado_ate > ?)`;

// no mesmo lote o navegador só conta quando a rede ou a conta acabou de aceitar
function contarNavegador(
  acao: AcaoLimitada,
  navegador: string,
  agora: number,
  depoisDeOutra: boolean,
) {
  const periodo = acao === "mensagens" ? HORA : DIA;
  return getD1()
    .prepare(
      `INSERT INTO limites_navegador (navegador, acao, tentativas, expira_em, bloqueado_ate)
    SELECT ?, ?, 1, ?, 0 WHERE ${depoisDeOutra ? "changes() > 0" : "1"}
    ON CONFLICT (navegador, acao) DO UPDATE SET
      tentativas = CASE WHEN expira_em <= ? THEN 1 ELSE tentativas + 1 END,
      bloqueado_ate = CASE
        WHEN expira_em <= ? THEN 0
        WHEN acao = 'mensagens' AND tentativas + 1 >= 3 THEN expira_em
        WHEN acao = 'login' AND tentativas + 1 >= 10 THEN ?
        WHEN acao = 'login' AND tentativas + 1 = 5 THEN ?
        ELSE 0 END,
      expira_em = CASE
        WHEN expira_em <= ? THEN ?
        WHEN acao = 'login' AND tentativas + 1 >= 10 THEN ?
        ELSE expira_em END
    WHERE bloqueado_ate <= ?
    RETURNING tentativas, expira_em, bloqueado_ate`,
    )
    .bind(
      navegador,
      acao,
      agora + periodo,
      agora,
      agora,
      agora + DIA,
      agora + ESPERA_SENHA,
      agora,
      agora + periodo,
      agora + DIA,
      agora,
    );
}

function contarRede(acao: AcaoLimitada, rede: string, navegador: string, agora: number) {
  const { maximo, periodo } = limitesRede[acao];
  return getD1()
    .prepare(
      `INSERT INTO limites_navegador (navegador, acao, tentativas, expira_em, bloqueado_ate)
    SELECT ?, ?, 1, ?, 0 WHERE ${navegadorLivre}
    ON CONFLICT (navegador, acao) DO UPDATE SET
      tentativas = CASE WHEN expira_em <= ? THEN 1 ELSE tentativas + 1 END,
      expira_em = CASE WHEN expira_em <= ? THEN excluded.expira_em ELSE expira_em END
    WHERE expira_em <= ? OR tentativas < ?
    RETURNING tentativas, expira_em, bloqueado_ate`,
    )
    .bind(rede, acao, agora + periodo, navegador, acao, agora, agora, agora, agora, maximo);
}

// condição usada para gravar um registro e cobrar o limite no mesmo lote
export function condicaoLimite(
  acao: AcaoLimitada,
  navegador: string,
  agora: number,
  rede: string | null = null,
) {
  const { maximo } = limitesRede[acao];
  return {
    sql: `${navegadorLivre} AND NOT EXISTS (SELECT 1 FROM limites_navegador
      WHERE navegador = ? AND acao = ? AND expira_em > ? AND tentativas >= ?)`,
    valores: [navegador, acao, agora, rede ?? "", acao, agora, maximo] as (string | number)[],
  };
}

// cobra navegador e rede só quando o comando anterior gravou e lê os dois contadores no mesmo lote
export function comandosCobrancaNoLote(
  acao: AcaoLimitada,
  navegador: string,
  agora: number,
  rede: string | null = null,
) {
  const banco = getD1();
  const { periodo } = limitesRede[acao];
  return [
    contarNavegador(acao, navegador, agora, true),
    ...(rede
      ? [
          banco
            .prepare(
              `INSERT INTO limites_navegador (navegador, acao, tentativas, expira_em, bloqueado_ate)
            SELECT ?, ?, 1, ?, 0 WHERE changes() > 0
            ON CONFLICT (navegador, acao) DO UPDATE SET
              tentativas = CASE WHEN expira_em <= ? THEN 1 ELSE tentativas + 1 END,
              expira_em = CASE WHEN expira_em <= ? THEN excluded.expira_em ELSE expira_em END
            RETURNING tentativas, expira_em, bloqueado_ate`,
            )
            .bind(rede, acao, agora + periodo, agora, agora),
        ]
      : []),
    banco.prepare(lerContador).bind(navegador, acao),
    banco.prepare(lerContador).bind(rede ?? "", acao),
  ];
}

// calcula o estado do limite a partir dos dois últimos contadores lidos no lote
export function limiteDoLote(
  acao: AcaoLimitada,
  resultados: Array<{ results: unknown[] }>,
  agora: number,
): EstadoLimite {
  const doNavegador = resultados.at(-2)?.results[0] as Contador | undefined;
  const daRede = resultados.at(-1)?.results[0] as Contador | undefined;
  return maiorEspera(estadoDoLimite(acao, doNavegador, agora), estadoDaRede(acao, daRede, agora));
}

// só desfaz quando nada mudou depois da reserva para nunca encurtar outro bloqueio
function devolverNavegador(
  acao: AcaoLimitada,
  navegador: string,
  salvo: Contador,
  antes: Contador | undefined,
  agora: number,
) {
  // a décima tentativa troca o prazo e por isso vale o que existia antes dela
  const prazo = antes && antes.expira_em > agora ? antes.expira_em : salvo.expira_em;
  return getD1()
    .prepare(
      `UPDATE limites_navegador
    SET tentativas = tentativas - 1, bloqueado_ate = 0, expira_em = ?
    WHERE navegador = ? AND acao = ?
      AND tentativas = ? AND expira_em = ? AND bloqueado_ate = ?`,
    )
    .bind(prazo, navegador, acao, salvo.tentativas, salvo.expira_em, salvo.bloqueado_ate);
}

// se a devolução falhar o erro que veio antes continua sendo o informado
async function devolver(comandos: D1PreparedStatement[]) {
  if (!comandos.length) return;
  try {
    await getD1().batch(comandos);
  } catch (erro) {
    registrar("servico_indisponivel", {
      rota: "/api/limites",
      status: 503,
      id: gerarCodigoOcorrencia(),
      tipoErro: tipoDoErro(erro),
      ponto: "limites_devolver",
    });
  }
}

// reserva no navegador e na rede ao mesmo tempo ou não reserva em nenhum dos dois
export async function consumirTentativa(
  acao: AcaoLimitada,
  navegador: string,
  agora = Math.floor(Date.now() / 1000),
  rede: string | null = null,
) {
  await garantirBanco();
  const banco = getD1();
  const resultados = await banco.batch<Contador>([
    banco.prepare(lerContador).bind(navegador, acao),
    banco.prepare(lerContador).bind(rede ?? "", acao),
    ...(rede ? [contarRede(acao, rede, navegador, agora)] : []),
    contarNavegador(acao, navegador, agora, Boolean(rede)),
  ]);
  const antes = resultados[0].results[0];
  const salvo = resultados.at(-1)!.results[0];
  const limite = salvo
    ? estadoDoLimite(acao, salvo, agora)
    : maiorEspera(
        estadoDoLimite(acao, antes, agora),
        estadoDaRede(acao, resultados[1].results[0], agora),
      );
  const vagaNavegador = salvo ? [devolverNavegador(acao, navegador, salvo, antes, agora)] : [];
  const vagaRede =
    salvo && rede
      ? [
          banco
            .prepare(
              `UPDATE limites_navegador SET tentativas = MAX(0, tentativas - 1)
            WHERE navegador = ? AND acao = ? AND expira_em = ?`,
            )
            .bind(rede, acao, resultados[2].results[0].expira_em),
        ]
      : [];
  return {
    permitido: Boolean(salvo),
    limite,
    devolver: () => devolver([...vagaRede, ...vagaNavegador]),
    devolverRede: () => devolver(vagaRede),
  };
}

// reinicia as tentativas depois de uma entrada correta
export async function limparTentativasLogin(navegador: string) {
  await limparLogin(navegador).run();
}

function limparLogin(navegador: string) {
  return getD1()
    .prepare("DELETE FROM limites_navegador WHERE navegador = ? AND acao = 'login'")
    .bind(navegador);
}

// troca o endereço por um código que muda todo dia e não permite voltar ao original
export async function identificarRede(request: Request, agora = Math.floor(Date.now() / 1000)) {
  // só este cabeçalho é escrito pela hospedagem e não pode ser forjado
  const rede = agruparEndereco(request.headers.get("cf-connecting-ip")?.trim() ?? "");
  // o servidor local informa o próprio computador e não uma rede
  if (!rede || rede.startsWith("127.") || rede === "0:0:0:0") return null;
  try {
    const dia = dataDoPortal(new Date(agora * 1000));
    const codigo = createHmac("sha256", segredoSessao()).update(`limite-rede:${dia}:${rede}`);
    return `rede:${codigo.digest("hex")}`;
  } catch (erro) {
    if (!(erro instanceof ConfiguracaoPainelInvalida)) throw erro;
    // sem a chave continua valendo o limite por navegador
    registrar("falha_interna", {
      rota: "/api/limites",
      status: 500,
      id: gerarCodigoOcorrencia(),
      tipoErro: "ConfiguracaoPainelInvalida",
      ponto: "limites_rede",
    });
    return null;
  }
}

// no ipv6 cada aparelho troca o final do endereço e só os quatro primeiros grupos são da rede
function agruparEndereco(endereco: string) {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(endereco))
    return endereco.split(".").every((numero) => Number(numero) <= 255) ? endereco : "";
  if (!endereco.includes(":") || !URL.canParse(`http://[${endereco}]`)) return "";
  const [inicio, fim] = new URL(`http://[${endereco}]`).hostname
    .slice(1, -1)
    .split("::")
    .map((parte) => parte.split(":").filter(Boolean));
  const zeros = Array<string>(8 - inicio.length - (fim?.length ?? 0)).fill("0");
  const grupos = fim ? [...inicio, ...zeros, ...fim] : inicio;
  // um ipv4 escrito como ipv6 continua sendo o mesmo endereço
  if (grupos.slice(0, 6).join(":") === "0:0:0:0:0:ffff")
    return grupos
      .slice(6)
      .flatMap((grupo) => [parseInt(grupo, 16) >> 8, parseInt(grupo, 16) & 255])
      .join(".");
  return grupos.slice(0, 4).join(":");
}

function estadoDaRede(acao: AcaoLimitada, contador: Contador | undefined, agora: number): EstadoLimite {
  const tentativas = contador && contador.expira_em > agora ? contador.tentativas : 0;
  const restantes = Math.max(0, limitesRede[acao].maximo - tentativas);
  const bloqueado = restantes === 0;
  return {
    bloqueado,
    tentarEm: bloqueado ? contador!.expira_em - agora : 0,
    restantes,
    aviso: bloqueado ? avisosRede[acao] : "",
  };
}

// quando há dois bloqueios vale o que termina por último
function maiorEspera(primeiro: EstadoLimite, segundo: EstadoLimite) {
  return segundo.tentarEm > primeiro.tentarEm ? segundo : primeiro;
}

// arredonda para cima para não prometer menos do que falta
export function tempoDeEspera(segundos: number) {
  const minutos = Math.ceil(segundos / 60);
  const horas = Math.ceil(minutos / 60);
  if (minutos >= 60) return horas === 1 ? "1 hora" : `${horas} horas`;
  return minutos === 1 ? "1 minuto" : `${minutos} minutos`;
}

// conta as confirmações de quem está conectado mesmo que troque de navegador
export async function reservarConfirmacao(
  navegador: string,
  acessoId: number,
  senha: SenhaConfirmada,
  agora = Math.floor(Date.now() / 1000),
) {
  await garantirBanco();
  const banco = getD1();
  const conta = `conta:${acessoId}`;
  // cada confirmação tem sua linha e devolver uma delas não mexe no prazo das outras
  const vaga = `senha-${senha}:${crypto.randomUUID()}`;
  const [doNavegador, daConta, , , reserva] = await banco.batch<Contador>([
    banco.prepare(lerContador).bind(navegador, "login"),
    banco
      .prepare(
        `SELECT COUNT(*) AS tentativas, COALESCE(MAX(expira_em), 0) AS expira_em, 0 AS bloqueado_ate
      FROM limites_navegador WHERE navegador = ?`,
      )
      .bind(conta),
    // os erros valem juntos até quinze minutos depois do último
    banco
      .prepare(
        `DELETE FROM limites_navegador WHERE navegador = ?
      AND NOT EXISTS (SELECT 1 FROM limites_navegador WHERE navegador = ? AND expira_em > ?)`,
      )
      .bind(conta, conta, agora),
    banco
      .prepare(
        `INSERT INTO limites_navegador (navegador, acao, tentativas, expira_em, bloqueado_ate)
      SELECT ?, ?, 1, ?, 0
      WHERE (SELECT COUNT(*) FROM limites_navegador WHERE navegador = ?) < 5 AND ${navegadorLivre}`,
      )
      .bind(conta, vaga, agora + ESPERA_SENHA, conta, navegador, "login", agora),
    contarNavegador("login", navegador, agora, true),
  ]);
  const antes = doNavegador.results[0];
  const salvo = reserva.results[0];
  if (salvo) {
    const vagas = [
      banco
        .prepare("DELETE FROM limites_navegador WHERE navegador = ? AND acao = ?")
        .bind(conta, vaga),
      devolverNavegador("login", navegador, salvo, antes, agora),
    ];
    return { permitido: true, tentarEm: 0, aviso: "", devolver: () => devolver(vagas) };
  }
  const { tentativas, expira_em } = daConta.results[0];
  const esperaConta = tentativas >= 5 ? Math.max(0, expira_em - agora) : 0;
  const esperaNavegador = estadoDoLimite("login", antes, agora).tentarEm;
  const tentarEm = Math.max(esperaConta, esperaNavegador);
  const motivo =
    esperaNavegador > esperaConta && antes.tentativas >= 10
      ? "O limite de tentativas foi atingido novamente."
      : cincoErros;
  return {
    permitido: false,
    tentarEm,
    aviso: `${motivo} Por segurança, aguarde ${tempoDeEspera(tentarEm)} antes de tentar novamente.`,
    devolver: async () => {},
  };
}

// todas as telas que pedem a senha seguem as mesmas regras de contagem
export async function conferirComLimite(
  navegador: string,
  acessoId: number,
  senha: SenhaConfirmada,
  conferir: () => Promise<boolean>,
) {
  const reserva = await reservarConfirmacao(navegador, acessoId, senha);
  if (!reserva.permitido) return { correta: false, bloqueio: reserva };
  try {
    const correta = await conferir();
    // acertar uma senha não esquece os erros feitos com a outra
    if (correta)
      await getD1().batch([
        limparLogin(navegador),
        getD1()
          .prepare("DELETE FROM limites_navegador WHERE navegador = ? AND acao LIKE ?")
          .bind(`conta:${acessoId}`, `senha-${senha}:%`),
      ]);
    return { correta, bloqueio: null };
  } catch (erro) {
    // uma falha do servidor não é um erro de senha
    await reserva.devolver();
    throw erro;
  }
}

// traduz o contador em uma mensagem simples para quem está usando o portal
function estadoDoLimite(
  acao: AcaoLimitada,
  contador: Contador | undefined,
  agora: number,
): EstadoLimite {
  const tentativas = contador && contador.expira_em > agora ? contador.tentativas : 0;
  // a espera pode passar um pouco do período quando o quinto erro acontece no fim dele
  const tentarEm = contador ? Math.max(0, contador.bloqueado_ate - agora) : 0;
  const bloqueado = tentarEm > 0;
  const restantes = acao === "mensagens" ? Math.max(0, 3 - tentativas) : 5 - (tentativas % 5);
  const aviso = !bloqueado
    ? ""
    : acao === "mensagens"
      ? "Você já enviou três participações neste período. Obrigado por contribuir! Aguarde até o horário indicado para enviar outra mensagem."
      : tentativas >= 10
        ? "O limite de tentativas foi atingido novamente. Por segurança, o acesso neste navegador ficará bloqueado por 24 horas."
        : `${cincoErros} Por segurança, aguarde 15 minutos antes de tentar novamente.`;
  return { bloqueado, tentarEm, restantes, aviso };
}
