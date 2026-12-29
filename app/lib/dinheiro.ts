const moeda = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

// lê um lançamento já salvo; null avisa que o valor não pode ser entendido
export function centavosSalvos(valor: unknown): number | null {
  if (typeof valor !== "number" && (typeof valor !== "string" || !valor.trim())) return null;
  const reais = Number(valor);
  const total = Math.round(Number(`${reais.toFixed(6)}e2`));
  return reais >= 0 && Number.isSafeInteger(total) ? total : null;
}

export function formatarCentavos(total: number | null) {
  return total === null ? "Valor a conferir" : moeda.format(total / 100);
}
