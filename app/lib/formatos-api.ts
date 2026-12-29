// confere cada resposta do portal antes de a tela usar os dados
import { avisoGeral, ErroRequisicao } from "./requisicao";

// os nomes vêm do tipo e os valores ainda precisam ser conferidos
export type Recebido<T> = { [Campo in keyof T]?: unknown };

function recusar(): never {
  throw new ErroRequisicao(avisoGeral, 0, "resposta");
}

export function registro<T>(valor: unknown): Recebido<T> {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) recusar();
  return valor as Recebido<T>;
}

export function inteiroPositivo(valor: unknown): number {
  return Number.isSafeInteger(valor) && Number(valor) > 0 ? Number(valor) : recusar();
}

// o vínculo opcional chega como nulo e nunca some da resposta
export function vinculoOuNulo(valor: unknown) {
  return valor === null ? null : inteiroPositivo(valor);
}

// sem valor padrão o campo é obrigatório
export function numero(valor: unknown, padrao?: number): number {
  if (valor == null && padrao !== undefined) return padrao;
  return typeof valor === "number" && Number.isFinite(valor) ? valor : recusar();
}

export function texto(valor: unknown): string {
  if (valor == null) return "";
  if (typeof valor !== "string") recusar();
  return valor.trim() ? valor : "";
}

export function simOuNao(valor: unknown, padrao = false): boolean {
  if (valor == null) return padrao;
  return typeof valor === "boolean" ? valor : recusar();
}

export function umDe<T extends string>(valor: unknown, opcoes: readonly T[], padrao?: T): T {
  if (valor == null && padrao !== undefined) return padrao;
  return opcoes.find((opcao) => opcao === valor) ?? recusar();
}

export function lista<T>(valor: unknown, ler: (item: unknown) => T): T[] {
  return Array.isArray(valor) ? valor.map((item) => ler(item)) : recusar();
}

// lê a resposta { itens } usada nas listas do portal
export function lerLista<T>(resposta: unknown, ler: (item: unknown) => T): T[] {
  return lista(registro<{ itens: T[] }>(resposta).itens, ler);
}

// lê a resposta { item } devolvida ao abrir ou salvar um registro
export function lerItem<T>(ler: (item: unknown) => T) {
  return (resposta: unknown) => ler(registro<{ item: T }>(resposta).item);
}
