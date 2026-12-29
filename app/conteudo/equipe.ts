import { anoDoPortal } from "./periodos";

// lê os integrantes publicados sem usar nomes ou dados do registro de senhas
import { getD1 } from "../../db";
import { garantirBanco } from "../../db/inicializar";
import { ErroJsonInvalido } from "../lib/corpo-json";
import { enquadramentoDaFoto } from "./foto-equipe";
import {
  apresentacaoCargo,
  apresentacaoMembro,
  dadosMembroEquipe,
  obterCargoEquipe,
  turnoDoCargo,
  turnosEquipe,
  vagasDoCargo,
  type MembroEquipePresenca,
} from "../lib/equipe";

type LinhaEquipe = { id: number; tipo: string; dados_json: string; criado_em: string };

export async function listarMembrosEquipe(
  ano = anoDoPortal(),
): Promise<Array<MembroEquipePresenca & { nomeExibicao?: string }>> {
  await garantirBanco();
  const linhas = await getD1()
    .prepare(
      `SELECT id, tipo, dados_json, criado_em FROM conteudos WHERE tipo = 'membros' AND publicado = 1
       AND CAST(COALESCE(json_extract(dados_json, '$.ano'), substr(criado_em, 1, 4)) AS INTEGER) = ? ORDER BY id`,
    )
    .bind(ano)
    .all<LinhaEquipe>();
  return linhas.results.flatMap((linha) => {
    try {
      const dados = JSON.parse(linha.dados_json);
      const anoDoMembro = Number(dados.ano || linha.criado_em.slice(0, 4));
      if (anoDoMembro !== ano) return [];
      const membro = dadosMembroEquipe(linha.id, dados);
      const nomeExibicao = String(dados.nomeExibicao || "").trim();
      return membro ? [{ ...membro, ...(nomeExibicao && { nomeExibicao }) }] : [];
    } catch {
      return [];
    }
  });
}

// confere o cargo e a vaga antes de publicar um integrante da equipe
export async function prepararMembroEquipe(
  dados: Record<string, unknown>,
  publicado: boolean,
  id?: number,
  anterior?: Record<string, unknown>,
) {
  const cargo = obterCargoEquipe(dados);
  if (!cargo)
    throw new ErroJsonInvalido("Escolha um cargo do registro de senhas para este integrante.");
  const vagas = vagasDoCargo(cargo.chave);
  const vaga =
    vagas.find((item) => item.chave === dados.vaga) ||
    (!dados.vaga && vagas.length === 1 ? vagas[0] : undefined);
  if (!vaga) throw new ErroJsonInvalido("Escolha a vaga deste integrante no cargo.");
  if (!turnosEquipe.some((turno) => turno.chave === String(dados.turno || "")))
    throw new ErroJsonInvalido("Escolha um turno válido para este integrante.");
  if (String(dados.nomeExibicao ?? "").length > 180)
    throw new ErroJsonInvalido("Informe um nome de exibição com até 180 caracteres.");
  // mantém o título publicado separado do cargo usado nas atas e nas senhas
  const mesmoCargo = anterior && obterCargoEquipe(anterior)?.chave === cargo.chave;
  const titulo = dados.cargoExibicao ?? (mesmoCargo ? apresentacaoMembro(anterior).titulo : "");
  if (typeof titulo !== "string" || titulo.trim().length > 120)
    throw new ErroJsonInvalido("Informe um cargo com até 120 caracteres.");
  const apresentacao = apresentacaoCargo(cargo);
  dados.cargoExibicao = titulo.trim() || apresentacao.titulo;
  dados.diretoria = apresentacao.area;
  dados.cargoChave = cargo.chave;
  dados.vaga = vaga.chave;
  dados.cargo = cargo.nome;
  dados.turno = turnoDoCargo(cargo.chave) || String(dados.turno || "");
  // uma foto nova começa no centro e a ficha sempre usa o arquivo original
  if (dados.fotoUrl) {
    const anteriorDaFoto =
      anterior?.fotoUrl === dados.fotoUrl ? anterior?.enquadramentoFoto : undefined;
    dados.enquadramentoFoto = enquadramentoDaFoto(dados.enquadramentoFoto ?? anteriorDaFoto);
  } else {
    delete dados.enquadramentoFoto;
  }
  if (!publicado || cargo.chave === "apoio") return;
  const ocupante = (await listarMembrosEquipe(Number(dados.ano) || anoDoPortal())).find(
    (membro) => membro.id !== id && membro.cargoChave === cargo.chave && membro.vaga === vaga.chave,
  );
  if (ocupante)
    throw new ErroJsonInvalido(
      `A vaga ${vaga.nome} de ${cargo.nome} já está publicada com ${ocupante.nome}. Retire o integrante anterior do público antes de publicar a substituição.`,
    );
}

// evita que dois salvamentos ao mesmo tempo publiquem a mesma vaga
export const condicaoVagaLivre = `(? <> 'membros' OR ? = 0 OR json_extract(?, '$.cargoChave') = 'apoio' OR NOT EXISTS (
  SELECT 1 FROM conteudos AS equipe WHERE equipe.tipo = 'membros' AND equipe.publicado = 1 AND equipe.id <> ?
  AND json_extract(equipe.dados_json, '$.cargoChave') = json_extract(?, '$.cargoChave')
  AND json_extract(equipe.dados_json, '$.vaga') = json_extract(?, '$.vaga')
  AND CAST(COALESCE(json_extract(equipe.dados_json, '$.ano'), substr(equipe.criado_em, 1, 4)) AS INTEGER) = CAST(json_extract(?, '$.ano') AS INTEGER)
))`;
