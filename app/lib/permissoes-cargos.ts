// lê as permissões atuais a cada pedido sem guardar acessos antigos em cache
import { getD1 } from "../../db";
import { cargoComPermissoes, cargosProtegidos, obterCargo, type PermissoesCargo } from "./cargos";

export type PermissoesSalvas = { cargo: string; editar_json: string; consultar_json: string };

export async function obterPermissoesCargo(chave: string): Promise<PermissoesCargo> {
  const fixo = !obterCargo(chave) || cargosProtegidos.includes(chave);
  const linha = fixo
    ? null
    : await getD1()
        .prepare("SELECT cargo, editar_json, consultar_json FROM permissoes_cargos WHERE cargo = ?")
        .bind(chave)
        .first<PermissoesSalvas>();
  return permissoesEfetivas(chave, linha);
}

// aplica as mesmas regras à linha salva de um cargo ou à lista inteira
export function permissoesEfetivas(
  chave: string,
  linha?: PermissoesSalvas | null,
): PermissoesCargo {
  const padrao = obterCargo(chave);
  if (!padrao) return { editar: [], consultar: [], publicos: false };
  if (!linha || cargosProtegidos.includes(chave))
    return { editar: padrao.editar, consultar: padrao.consultar, publicos: padrao.publicos };
  try {
    const editar = JSON.parse(linha.editar_json),
      consultar = JSON.parse(linha.consultar_json);
    if (!Array.isArray(editar) || !Array.isArray(consultar))
      throw new Error("Permissões inválidas");
    const efetivo = cargoComPermissoes(chave, { editar, consultar, publicos: false })!;
    return { editar: efetivo.editar, consultar: efetivo.consultar, publicos: false };
  } catch {
    return { editar: [], consultar: [], publicos: false };
  }
}
