// a tela e o servidor usam os mesmos nomes e limites
const observacoes = {
  observacoesPublicas: ["Observações públicas", 10_000],
  observacoesInternas: ["Observações internas", 10_000],
} as const;

export const camposEvento = {
  titulo: ["Título", 180],
  subtitulo: ["Subtítulo", 240],
  descricaoCurta: ["Descrição curta", 600],
  descricao: ["Descrição completa", 30_000],
  categoria: ["Categoria", 100],
  imagemCapaUrl: ["Imagem de capa", 1200],
  local: ["Local", 240],
  publicoDestinado: ["Público destinado", 240],
  organizacao: ["Organização responsável", 240],
  programacao: ["Programação", 20_000],
  orientacoes: ["Orientações", 10_000],
  linkExterno: ["Link externo", 1200],
  ...observacoes,
} as const;

export const camposDocumento = {
  titulo: ["Título do documento", 180],
  descricao: ["Descrição do documento", 2000],
  arquivoChave: ["Arquivo", 500],
  arquivoUrl: ["Arquivo", 1200],
  linkExterno: ["Link autorizado", 1200],
} as const;

export const camposCampeonato = {
  nome: ["Nome do campeonato", 180],
  edicao: ["Edição", 100],
  modalidade: ["Esporte", 100],
  categoria: ["Categoria", 100],
  descricao: ["Descrição completa", 30_000],
  premiacao: ["Premiação", 5000],
  regulamento: ["Regulamento", 30_000],
  organizacao: ["Organização", 240],
  locais: ["Local ou locais", 2000],
  faseAtual: ["Fase atual", 120],
  imagemCapaUrl: ["Endereço da imagem de capa", 1200],
  ...observacoes,
} as const;

export const camposAtualizacao = {
  titulo: ["Título", 180],
  texto: ["Texto da atualização", 20_000],
} as const;

export const camposParticipante = {
  nome: ["Turma (série + letras)", 160],
  nomeExibicao: ["Nome exibido na chave", 160],
  apelido: ["Apelido opcional", 100],
} as const;

export const camposFase = { nome: ["Nome", 120] } as const;

export const camposPartida = {
  formaVitoria: ["Forma da vitória", 160],
  rodada: ["Rodada", 100],
  local: ["Local", 240],
  resumo: ["Resumo da partida", 20_000],
  destaques: ["Destaques", 10_000],
  ...observacoes,
} as const;

export const campoMotivo = ["Motivo da correção", 1000] as const;

// o nome da turma acompanha o cadastro do mapa
export const camposRepresentante = {
  nome: ["Nome", 180],
  nomeExibicao: ["Nome de exibição", 180],
  turma: ["Turma", 160],
  nivelEnsino: ["Nível de ensino", 120],
  serie: ["Ano ou série", 80],
  observacaoPublica: ["Observação pública", 4000],
  observacaoInterna: ["Observação interna", 4000],
} as const;

export const camposReuniao = {
  titulo: ["Título", 180],
  local: ["Local", 240],
  descricaoCurta: ["Descrição curta", 600],
  responsaveis: ["Responsáveis", 2000],
  pauta: ["Pauta pública", 30_000],
  pautaInterna: ["Pauta interna", 30_000],
  discussoes: ["Assuntos discutidos", 30_000],
  resumo: ["Resumo público", 30_000],
  decisoes: ["Decisões tomadas", 30_000],
  propostas: ["Propostas apresentadas", 30_000],
  encaminhamentos: ["Encaminhamentos", 30_000],
  ata: ["Ata completa escrita no sistema", 60_000],
  transcricao: ["Transcrição", 60_000],
  ...observacoes,
} as const;

export const camposItem = {
  titulo: ["Título", 180],
  conteudo: ["Conteúdo", 20_000],
  responsaveis: ["Responsáveis", 2000],
} as const;

export const camposVotacao = {
  titulo: ["Título", 180],
  pergunta: ["Pergunta ou proposta", 4000],
  contexto: ["Contexto", 10_000],
  resultado: ["Resultado", 4000],
  decisaoFinal: ["Decisão final", 4000],
  observacaoPublica: ["Observação pública", 4000],
  observacaoInterna: ["Observação interna", 4000],
} as const;

export const limiteOpcao = 300;

export const camposPresenca = {
  nome: ["Nome", 180],
  nivelEnsino: ["Nível de ensino", 120],
  serie: ["Ano ou série", 80],
  turma: ["Turma", 160],
  funcao: ["Função", 80],
  observacaoPublica: ["Observação pública", 2000],
  observacaoInterna: ["Observação interna", 2000],
} as const;
