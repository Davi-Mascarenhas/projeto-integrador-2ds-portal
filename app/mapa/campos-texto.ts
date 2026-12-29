// a tela e o servidor usam os mesmos nomes e limites
export const camposLocal = {
  nome: ["Nome", 160],
  numero: ["Número da sala", 30],
  nomeAlternativo: ["Nome alternativo ou apelido", 240],
  andar: ["Andar", 80],
  bloco: ["Bloco", 100],
  setor: ["Setor", 100],
  corredor: ["Corredor", 100],
  referencia: ["Ponto de referência", 1000],
  descricao: ["Descrição", 4000],
  instrucoes: ["Instruções de como chegar", 4000],
  observacoes: ["Observações deste local", 4000],
  acessibilidade: ["Informações de acessibilidade", 2000],
  horario: ["Horário ou funcionamento", 1000],
  imagemUrl: ["Imagem ou mapa relacionado", 1000],
} as const;

export const camposTurma = {
  nome: ["Nome da turma", 160],
  nomeNormalizado: ["Nome para busca", 160],
  aliases: ["Outros nomes", 2000],
  curso: ["Curso", 160],
  serie: ["Ano ou série", 80],
  turma: ["Turma", 80],
  descricao: ["Descrição", 4000],
  observacoes: ["Observações", 4000],
} as const;

export const camposCategoria = { nome: ["Nome da categoria", 100] } as const;

export const camposEnsalamento = { observacoes: ["Observações", 4000] } as const;
