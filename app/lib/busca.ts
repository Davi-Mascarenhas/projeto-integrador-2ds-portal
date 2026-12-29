// o banco só troca as maiúsculas sem acento por minúsculas
const acentuadas = "ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ";

// procura o texto como foi digitado, em uma ou mais colunas e sem limite de tamanho
export function contemTexto(colunas: string[], termo: string): { sql: string; valores: string[] } {
  let procurado = termo.replace(/[A-Z]/g, (letra) => letra.toLowerCase());
  let campo = "lower(#)";
  // só trata os acentos que o texto procurado tem
  for (const maiuscula of acentuadas) {
    const minuscula = maiuscula.toLowerCase();
    procurado = procurado.replaceAll(maiuscula, minuscula);
    if (procurado.includes(minuscula)) campo = `replace(${campo}, '${maiuscula}', '${minuscula}')`;
  }
  return {
    sql: `(${colunas.map((coluna) => `instr(${campo.replace("#", () => coluna)}, ?) > 0`).join(" OR ")})`,
    valores: colunas.map(() => procurado),
  };
}
