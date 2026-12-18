// mantém as mesmas regras nos formulários e no servidor
export const padraoLogin = "\\p{Ll}+";
export const padraoSenha = "[^\\s_]+";
export const ajudaLogin =
  "Use apenas letras minúsculas, com ou sem acento, sem espaços, números ou símbolos.";
export const ajudaSenha =
  "Use de 12 a 200 caracteres, sem espaços e sem underline (_). Números, pontos e outros símbolos são permitidos.";

// reúne letras acentuadas escritas de formas equivalentes
export function normalizarLogin(valor: string) {
  return valor.normalize("NFC");
}
export function loginValido(valor: string) {
  return valor.length > 0 && valor.length <= 60 && /^\p{Ll}+$/u.test(normalizarLogin(valor));
}
export function senhaPermitida(valor: string) {
  return valor.length > 0 && valor.length <= 200 && !/[\s_]/u.test(valor);
}

// só o primeiro acesso de cada cargo representa a gestão na votação
export const cargosAprovadores = ["presidente", "vice-presidente", "primeiro-secretario"];

export function titularDaSenha(cargo: string, vaga: number) {
  return vaga === 1 && cargosAprovadores.includes(cargo);
}

export type PedidoSenha = {
  id: string;
  autor: string;
  meuPedido: boolean;
  metodo: "POST" | "PUT" | "DELETE";
  cargo: string;
  alvoId: number;
  nome: string;
  login: string;
  criadoEm: number;
  expiraEm: number;
  votos: { cargo: string; aprovado: boolean; meu: boolean }[];
};
