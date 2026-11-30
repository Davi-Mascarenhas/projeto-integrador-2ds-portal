export type EnquadramentoFoto = { x: number; y: number; zoom: number };
export const enquadramentoInicial: EnquadramentoFoto = { x: 50, y: 50, zoom: 1 };
export const zoomMaximoFoto = 3;

// guarda só a posição do recorte e a ampliação da foto
export function enquadramentoValido(valor: unknown): valor is EnquadramentoFoto {
  if (!valor || typeof valor !== "object") return false;
  const { x, y, zoom } = valor as Partial<EnquadramentoFoto>;
  return dentro(x, 0, 100) && dentro(y, 0, 100) && dentro(zoom, 1, zoomMaximoFoto);
}

function dentro(valor: unknown, minimo: number, maximo: number) {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= minimo && valor <= maximo;
}

// fotos antigas começam centralizadas e sem ampliação
export function enquadramentoDaFoto(valor: unknown): EnquadramentoFoto {
  if (!enquadramentoValido(valor)) return enquadramentoInicial;
  return { x: valor.x, y: valor.y, zoom: valor.zoom };
}

// move a foto só até a borda que ainda cobre o quadrado
export function moverEnquadramento(
  inicio: EnquadramentoFoto,
  proporcao: number,
  lado: number,
  dx: number,
  dy: number,
): EnquadramentoFoto {
  function deslocar(posicao: number, tamanho: number, distancia: number) {
    const sobra = lado * (inicio.zoom * tamanho - 1);
    if (sobra <= 0) return posicao;
    return Math.max(0, Math.min(100, posicao - (100 * distancia) / sobra));
  }
  return {
    x: deslocar(inicio.x, Math.max(1, proporcao), dx),
    y: deslocar(inicio.y, Math.max(1, 1 / proporcao), dy),
    zoom: inicio.zoom,
  };
}
