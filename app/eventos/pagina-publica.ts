import { garantirBanco } from "../../db/inicializar";
import { ErroEventos } from "./validacao";

// carrega o registro público; devolve nulo só quando ele não existe ou não está publicado
export async function carregarPublicacao<T>(carregar: () => Promise<T>): Promise<T | null> {
  await garantirBanco();
  try {
    return await carregar();
  } catch (erro) {
    if (erro instanceof ErroEventos && erro.status === 404) return null;
    throw erro;
  }
}
