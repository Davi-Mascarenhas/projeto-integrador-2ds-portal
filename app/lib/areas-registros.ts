// protege o assunto dos registros além de proteger o menu
import { areaRestrita, areasPainel } from "./cargos";
import type { UsuarioPainel } from "./sessao";

export function areaPermitida(usuario: UsuarioPainel, area: unknown) {
  const restrita = areaRestrita(usuario.cargo);
  return !restrita || area === restrita;
}
export function escolherArea(usuario: UsuarioPainel, recebida: unknown, anterior = "geral") {
  const restrita = areaRestrita(usuario.cargo);
  if (restrita) return restrita;
  return areasPainel.some((area) => area.chave === recebida) ? String(recebida) : anterior;
}
export function erroArea() {
  return Response.json({ erro: "Este registro pertence a outra área do grêmio." }, { status: 403 });
}
