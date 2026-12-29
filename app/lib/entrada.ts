import { ErroJsonInvalido } from "./corpo-json";

// o motivo já vem escrito para a pessoa que preencheu o campo
export class ErroEntrada extends ErroJsonInvalido {
  status = 400;
}

export const valorMaximo = 10_000_000;

// a quebra de linha conta uma vez, como na tela
const contar = (texto: string) => [...texto.replaceAll("\r\n", "\n")].length;

function limpar(valor: unknown, campo: string) {
  if (valor === undefined || valor === null) return "";
  if (typeof valor !== "string")
    throw new ErroEntrada(`Confira o campo “${campo}”. Escreva um texto.`);
  return valor.replaceAll("\0", "").trim();
}

// o emoji conta como um caractere e nunca é partido
export function textoRecebido(valor: unknown, campo: string, limite: number): string {
  const texto = limpar(valor, campo);
  // só conta letra por letra quando o texto pode ter passado do limite
  if (texto.length > limite && contar(texto) > limite)
    throw new ErroEntrada(
      `O campo “${campo}” aceita até ${limite.toLocaleString("pt-BR")} caracteres. Reduza o texto e tente novamente.`,
    );
  return texto;
}

// o registro antigo pode manter o que já tinha e a regra vale para o que mudou
export function textoEditado(
  valor: unknown,
  campo: string,
  limite: number,
  salvo: unknown,
): string {
  return semMudanca(valor, salvo) ? limpar(valor, campo) : textoRecebido(valor, campo, limite);
}

const semEspacos = (texto: string) => texto.replaceAll("\0", "").replace(/\r\n?/g, "\n").trim();

export function semMudanca(valor: unknown, salvo: unknown) {
  return typeof valor === "string" && typeof salvo === "string"
    ? semEspacos(valor) === semEspacos(salvo)
    : valor !== undefined && valor === salvo;
}

// uma lista ou um valor lógico não pode virar número sozinho
export function idRecebido(valor: unknown, mensagem = "Registro inválido."): number {
  const texto =
    typeof valor === "number" ? String(valor) : typeof valor === "string" ? valor.trim() : "";
  const id = /^\d+$/.test(texto) ? Number(texto) : 0;
  if (!Number.isSafeInteger(id) || id <= 0) throw new ErroEntrada(mensagem);
  return id;
}

export const ajudaEndereco =
  "Use um endereço completo, que comece com https:// ou http://, ou uma página do portal, que comece com /.";

// aceita páginas do portal e endereços web e recusa o que o navegador levaria para outro lugar
export function enderecoRecebido(
  valor: unknown,
  campo: string,
  limite: number,
  salvo?: unknown,
): string {
  const texto = textoEditado(valor, campo, limite, salvo);
  if (!texto) return "";
  const portal = "https://portal.invalid";
  try {
    if (texto.startsWith("/")) {
      if (new URL(texto, portal).origin === portal) return texto;
    } else {
      const url = new URL(texto);
      if (url.protocol === "http:" || url.protocol === "https:") return url.toString();
    }
  } catch {
    // o aviso abaixo também cobre endereços incompletos
  }
  if (semMudanca(valor, salvo)) return texto;
  throw new ErroEntrada(`Confira o campo “${campo}”. ${ajudaEndereco}`);
}

// a conta em centavos evita as sobras das somas com vírgula
export function centavos(valor: unknown): number {
  const texto =
    typeof valor === "number" ? String(valor) : typeof valor === "string" ? valor.trim() : "";
  const [, reais, decimais = ""] = texto.match(/^(\d{1,8})(?:\.(\d{1,2}))?$/) ?? [];
  const total = reais ? Number(reais) * 100 + Number(decimais.padEnd(2, "0")) : NaN;
  if (!(total <= valorMaximo * 100))
    throw new ErroEntrada(
      "Confira o campo “Valor em reais”. Use um número de 0 até 10.000.000,00, com no máximo duas casas depois da vírgula.",
    );
  return total;
}

// uma lista com um número dentro continua sendo uma lista
export function numeroRecebido(valor: unknown): number {
  if (typeof valor === "string") return valor.trim() ? Number(valor) : NaN;
  return typeof valor === "number" ? valor : NaN;
}

export type CamposTexto = Record<string, readonly [rotulo: string, limite: number]>;

// lê os campos de uma tabela que a tela também usa para limitar a digitação
export function leitorDeTextos<C extends CamposTexto>(
  campos: C,
  dados: Record<string, unknown>,
  salvo?: object | null,
) {
  return (chave: keyof C & string, valor: unknown = dados[chave]) => {
    const [rotulo, limite] = campos[chave];
    const texto = typeof valor === "number" ? String(valor) : valor;
    const antes = (salvo as Record<string, unknown> | null | undefined)?.[chave];
    return textoEditado(texto, rotulo, limite, antes).replace(/\r\n?/g, "\n");
  };
}
