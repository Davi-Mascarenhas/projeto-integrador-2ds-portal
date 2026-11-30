// usa os mesmos cargos do registro de senhas para compor a equipe
import { cargosPainel, obterCargo, type CargoPainel } from "./cargos";

export type VagaEquipe = { chave: string; nome: string };
export type MembroEquipePresenca = {
  id: number;
  nome: string;
  cargoChave: string;
  cargo: string;
  vaga: string;
  vagaNome: string;
  turno: string;
};

const diretoriasDuplas = new Set([
  "social",
  "comunicacao",
  "esportes",
  "saude",
  "cultura",
  "academico",
  "tecnico",
]);

export const gruposEquipe = [
  {
    chave: "executiva",
    nome: "Diretoria Executiva",
    descricao: "Presidência, vice-presidência, secretaria e tesouraria.",
  },
  {
    chave: "plena",
    nome: "Diretoria Plena",
    descricao: "As sete diretorias que cuidam das áreas de atuação do grêmio.",
  },
  {
    chave: "coe",
    nome: "Comissão Eleitoral",
    descricao: "Integrantes responsáveis pela organização do processo eleitoral do grêmio.",
  },
  { chave: "outros", nome: "Outras funções", descricao: "Conselhos e apoio à gestão." },
] as const;
type GrupoEquipe = (typeof gruposEquipe)[number]["chave"];
const areasExecutivas: Record<string, string> = {
  presidente: "Presidência",
  "vice-presidente": "Vice-presidência",
  "primeiro-secretario": "Secretaria",
  "segundo-secretario": "Secretaria",
  "primeiro-tesoureiro": "Tesouraria",
  "segundo-tesoureiro": "Tesouraria",
};

// usa a mesma vaga do painel e separa o nome da área do título da pessoa
export function apresentacaoCargo(cargo: CargoPainel): {
  grupo: GrupoEquipe;
  area: string;
  titulo: string;
  opcao: string;
} {
  const chave = cargo.chave;
  if (diretoriasDuplas.has(chave))
    return {
      grupo: "plena",
      area: cargo.nome,
      titulo: cargo.nome.replace(/^Diretoria/, "Diretor"),
      opcao: cargo.nome,
    };
  const area = areasExecutivas[chave];
  if (area) {
    const opcao = area === "Secretaria" || area === "Tesouraria" ? `${area} · ${cargo.nome}` : area;
    return { grupo: "executiva", area, titulo: cargo.nome, opcao };
  }
  if (chave.startsWith("conselho-fiscal-"))
    return {
      grupo: "outros",
      area: "Conselho Fiscal",
      titulo: "Conselheiro fiscal",
      opcao: cargo.nome,
    };
  if (chave.startsWith("coe-"))
    return {
      grupo: "coe",
      area: "Comissão Eleitoral",
      titulo: `${cargo.nome.split(" — ")[1]} da Comissão Eleitoral`,
      opcao: cargo.nome,
    };
  const tecnica = chave === "geral";
  const outraArea = tecnica ? "Administração do portal" : "Apoio da diretoria";
  return {
    grupo: "outros",
    area: outraArea,
    titulo: tecnica ? "Responsável técnico pelo portal" : "Integrante de apoio",
    opcao: outraArea,
  };
}
export const turnosEquipe = [
  { chave: "", nome: "Não informado" },
  { chave: "manha", nome: "Manhã" },
  { chave: "tarde", nome: "Tarde" },
  { chave: "noite", nome: "Noite" },
] as const;

// segue as vagas dos artigos 43, 44 e 70 sem limitar os apoios voluntários
export function vagasDoCargo(chave: string): VagaEquipe[] {
  if (!obterCargo(chave)) return [];
  if (diretoriasDuplas.has(chave))
    return [
      { chave: "diretor-1", nome: "Diretor 1" },
      { chave: "diretor-2", nome: "Diretor 2" },
    ];
  if (chave.startsWith("conselho-fiscal-"))
    return [
      { chave: "efetivo", nome: "Efetivo" },
      { chave: "suplente", nome: "Suplente" },
    ];
  if (chave === "apoio") return [{ chave: "apoio", nome: "Apoio voluntário" }];
  if (chave === "geral")
    return [1, 2, 3].map((numero) => ({
      chave: `tecnico-${numero}`,
      nome: `Responsável técnico ${numero}`,
    }));
  return [{ chave: "titular", nome: "Titular" }];
}

// identifica registros antigos apenas quando o nome corresponde a um cargo conhecido
function simplificar(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function obterCargoEquipe(dados: Record<string, unknown>) {
  if (typeof dados.cargoChave === "string" && dados.cargoChave) return obterCargo(dados.cargoChave);
  const nome = simplificar(String(dados.cargo || ""));
  const correspondencia = cargosPainel.find((cargo) => simplificar(cargo.nome) === nome);
  if (correspondencia) return correspondencia;
  const aliases: Record<string, string> = {
    "diretor social": "social",
    "diretora social": "social",
    "diretor de esportes": "esportes",
    "diretora de esportes": "esportes",
    "diretor de comunicacao": "comunicacao",
    "diretora de comunicacao": "comunicacao",
    "diretor de cultura": "cultura",
    "diretora de cultura": "cultura",
    "diretor de saude e meio ambiente": "saude",
    "diretora de saude e meio ambiente": "saude",
    apoio: "apoio",
  };
  return obterCargo(aliases[nome] || "");
}

// reconhece títulos antigos na ficha sem atribuir novas vagas nas atas
export function cargoDaFicha(dados: Record<string, unknown>) {
  const oficial = obterCargoEquipe(dados);
  if (oficial || dados.cargoChave) return oficial;
  const nome = simplificar(String(dados.cargo || "")).replace(/^diretora\b/, "diretor");
  if (nome === "presidencia") return obterCargo("presidente");
  if (nome === "vice presidencia") return obterCargo("vice-presidente");
  return cargosPainel.find(
    (cargo) =>
      !cargo.chave.startsWith("conselho-fiscal-") &&
      simplificar(apresentacaoCargo(cargo).titulo) === nome,
  );
}

// aproveita os títulos antigos mesmo quando o cadastro não informa a vaga
export function apresentacaoMembro(dados: {
  cargo?: unknown;
  diretoria?: unknown;
  cargoChave?: unknown;
  cargoExibicao?: unknown;
}) {
  const cargo = cargoDaFicha(dados);
  const antigo = String(dados.cargo || "").trim();
  const areaAntiga = String(dados.diretoria || "").trim();
  const escrito = String(dados.cargoExibicao || "").trim();
  if (!cargo) {
    const nomes = [areaAntiga, antigo].map(simplificar);
    const grupo =
      gruposEquipe.find((item) => nomes.includes(simplificar(item.nome)))?.chave ??
      cargosPainel.map(apresentacaoCargo).find((item) => nomes.includes(simplificar(item.area)))
        ?.grupo ??
      "outros";
    return { grupo, area: areaAntiga, titulo: escrito || antigo };
  }
  const { grupo, area, titulo } = apresentacaoCargo(cargo);
  const manterTitulo =
    antigo && ![cargo.nome, area].some((nome) => simplificar(nome) === simplificar(antigo));
  return { grupo, area, titulo: escrito || (manterTitulo ? antigo : titulo) };
}

// deixa o turno do conselho fiscal ligado ao próprio cargo
export function turnoDoCargo(chave: string) {
  return chave.startsWith("conselho-fiscal-") ? chave.slice("conselho-fiscal-".length) : "";
}

// preserva os nomes públicos e identifica a vaga quando o registro já a informa
export function dadosMembroEquipe(
  id: number,
  dados: Record<string, unknown>,
): MembroEquipePresenca | null {
  const cargo = obterCargoEquipe(dados);
  if (!cargo || !String(dados.nome || "").trim()) return null;
  const vagas = vagasDoCargo(cargo.chave);
  const vaga =
    vagas.find((item) => item.chave === dados.vaga) ||
    (!dados.vaga && vagas.length === 1 ? vagas[0] : undefined);
  if (!vaga) return null;
  return {
    id,
    nome: String(dados.nome).trim(),
    cargoChave: cargo.chave,
    cargo: cargo.nome,
    vaga: vaga.chave,
    vagaNome: vaga.nome,
    turno:
      turnoDoCargo(cargo.chave) ||
      (turnosEquipe.some((turno) => turno.chave === dados.turno) ? String(dados.turno || "") : ""),
  };
}
