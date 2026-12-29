// usa o horário do paraná sem montar o formato de novo em cada consulta
const fuso = "America/Sao_Paulo";
const formatoAno = new Intl.DateTimeFormat("pt-BR", { year: "numeric", timeZone: fuso });
const formatoData = new Intl.DateTimeFormat("en-CA", { timeZone: fuso });
const formatoInstante = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: fuso,
});
const formatoDiaInstante = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeZone: fuso,
});

export function anoDoPortal(data = new Date()) {
  return Number(formatoAno.format(data));
}

export function dataDoPortal(data = new Date()) {
  return formatoData.format(data);
}

export function dataSqlDoPortal(data = new Date()) {
  return `'${dataDoPortal(data)}'`;
}

// interpreta instantes utc do banco sem deslocar pelo fuso do computador
export function lerInstante(utc?: string | null) {
  const texto = String(utc ?? "").trim();
  if (!texto) return null;
  const normalizado = texto.replace(" ", "T");
  const semFuso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(normalizado);
  const data = new Date(semFuso ? `${normalizado}Z` : normalizado);
  return Number.isNaN(data.getTime()) ? null : data;
}

// formata data civil escolhida no calendário sem aplicar fuso
export function formatarDataSimples(valor?: string | null): string {
  const texto = String(valor ?? "").trim();
  if (!texto) return "";
  const partes = texto.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : texto;
}

// formata data e hora de um instante utc sempre no horário do paraná
export function formatarInstante(utc: string): string {
  const texto = String(utc ?? "").trim();
  if (!texto) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return formatarDataSimples(texto);
  const data = lerInstante(texto);
  return data ? formatoInstante.format(data) : texto;
}

// formata apenas o dia de um instante utc no horário do paraná
export function formatarDataDoInstante(utc: string): string {
  const texto = String(utc ?? "").trim();
  if (!texto) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return formatarDataSimples(texto);
  const data = lerInstante(texto);
  return data ? formatoDiaInstante.format(data) : texto;
}

// converte um instante utc para a data civil (yyyy-mm-dd) no paraná
export function dataDoInstante(utc?: string | null): string {
  const texto = String(utc ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;
  const data = lerInstante(texto);
  return data ? dataDoPortal(data) : "";
}

// só o ano que já passou vai para o arquivo
export function situacaoDoAno(ano: number, atual = anoDoPortal()) {
  return ano < atual ? "arquivado" : ano > atual ? "futuro" : "atual";
}

// o que começa em dezembro e termina em janeiro continua atual até o fim
export function situacaoDoPeriodo(inicio: string, fim = "", atual = anoDoPortal()) {
  if (!inicio) return "atual";
  if (situacaoDoAno(Number((fim || inicio).slice(0, 4)), atual) === "arquivado")
    return "arquivado";
  return situacaoDoAno(Number(inicio.slice(0, 4)), atual) === "futuro" ? "futuro" : "atual";
}

// no painel o que não tem data também fica no arquivo para poder ser encontrado
export function arquivadoNoPainel(inicio: string | number | null, fim = "") {
  return !inicio || situacaoDoPeriodo(String(inicio), fim) === "arquivado";
}

// mostra para qual ano ficou o que ainda está por vir
export function seloAgendado(situacao = "", inicio: string | number | null = "") {
  const data = String(inicio ?? "");
  const futuro = situacoesFuturas.includes(situacao) && situacaoDoPeriodo(data) === "futuro";
  return futuro ? `Agendado para ${data.slice(0, 4)}` : "";
}

// junta o ano atual e os seguintes nos filtros
export const anoEmDiante = "em-diante";
export const situacoesFuturas = ["proximo", "agendada"];

// acompanha a situação escolhida sem trocar um ano que a pessoa informou
export function anoDaSituacao(situacao: string, ano: string, anterior = "") {
  const atual = String(anoDoPortal());
  const automatico = ano === anoEmDiante || (!ano && anterior === "arquivado");
  const escolhido = automatico ? atual : ano;
  if (situacao === "arquivado") return Number(escolhido) >= Number(atual) ? "" : escolhido;
  return situacoesFuturas.includes(situacao) && escolhido === atual ? anoEmDiante : escolhido;
}

// sem o ano a consulta começa no atual e segue pelos próximos
export function anoDaConsulta(ano: string) {
  return ano === anoEmDiante ? "" : ano || "todos";
}

// procura o último ano com publicações quando o atual ainda está vazio
export function anoAnteriorPublicado(
  anos: number[],
  informado: number | null = null,
  atual = anoDoPortal(),
) {
  const publicados = anos.filter((ano) => ano <= atual);
  const ultimo = publicados.length ? Math.max(...publicados) : informado;
  return ultimo !== null && ultimo < atual ? ultimo : null;
}

// aceita todos os anos ou um ano válido informado no endereço
export function anoInicial(valor?: string) {
  return valor === "todos" || /^(19|20|21)\d{2}$/.test(valor || "")
    ? valor!
    : String(anoDoPortal());
}

// reúne o histórico e permite preparar o próximo ano
export function anosDisponiveis(datas: string[], selecionado: string, atual = anoDoPortal()) {
  const ano = Number(selecionado) || atual;
  return [
    ...new Set([
      atual,
      atual + 1,
      ano - 1,
      ano,
      ano + 1,
      ...datas.map((data) => Number(data.slice(0, 4))),
    ]),
  ]
    .filter((valor) => Number.isInteger(valor) && valor >= 1900 && valor <= 2199)
    .sort((a, b) => b - a);
}

// filtra um período mantendo os outros registros no banco
export function pertenceAoAno(data: string, ano: string) {
  return ano === "todos" || data.slice(0, 4) === ano;
}

// confere o prazo do destaque até o final do dia no paraná
export function destaqueValido(
  noticia: { destaque: boolean; destaqueAte?: string },
  agora = new Date(),
) {
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
  return noticia.destaque && (!noticia.destaqueAte || noticia.destaqueAte >= hoje);
}
