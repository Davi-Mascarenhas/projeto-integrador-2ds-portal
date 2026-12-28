// mantém os anexos privados dentro da área que os enviou
import { areaRestrita } from "../lib/cargos";
import type { UsuarioPainel } from "../lib/sessao";
import { obterAmbiente } from "../../worker/ambiente";
import { possuiReferenciaPublica } from "./publicacao";
import { ErroJsonInvalido } from "../lib/corpo-json";

export async function podeUsarArquivo(
  chave: string,
  usuario: UsuarioPainel,
  metadados?: Record<string, string>,
) {
  const area = areaRestrita(usuario.cargo);
  if (!area) return true;
  const dados = metadados ?? (await obterAmbiente().BUCKET?.get(chave))?.customMetadata;
  return dados?.areaResponsavel === area || (await possuiReferenciaPublica(chave));
}

// separa a recusa por área de um endereço escrito errado
export class ErroArquivoPrivado extends ErroJsonInvalido {}

// lê a chave de um arquivo da biblioteca e recusa endereços malformados
export function chaveDoEndereco(endereco: string) {
  const caminho = endereco.trim().match(/^\/api\/arquivos\/([^/?#]+)(?:[?#].*)?$/);
  if (!caminho) return null;
  try {
    const chave = decodeURIComponent(caminho[1]);
    if (chave.length <= 500) return chave;
  } catch {
    // a mensagem abaixo também cobre endereços longos demais
  }
  throw new ErroJsonInvalido("Arquivo inválido.");
}

// confere também os arquivos escolhidos por uma chamada direta à api
export async function validarArquivosDoCargo(valor: unknown, usuario: UsuarioPainel) {
  if (!areaRestrita(usuario.cargo)) return;
  const chaves = new Set<string>();
  function visitar(item: unknown) {
    if (typeof item === "string") {
      const chave = chaveDoEndereco(item);
      if (chave) chaves.add(chave);
    } else if (Array.isArray(item)) item.forEach(visitar);
    else if (item && typeof item === "object") {
      const objeto = item as Record<string, unknown>;
      // os documentos aceitam os dois nomes para a chave do arquivo
      for (const chave of [objeto.arquivoChave, objeto.chave])
        if (typeof chave === "string" && chave.trim()) chaves.add(chave.trim());
      Object.values(item).forEach(visitar);
    }
  }
  visitar(valor);
  for (const chave of chaves)
    if (!(await podeUsarArquivo(chave, usuario)))
      throw new ErroArquivoPrivado("Este arquivo é privado de outra área do grêmio.");
}
