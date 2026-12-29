import type { Metadata } from "next";
import CabecalhoPagina from "../componentes/CabecalhoPagina";
import MapaColegioInterativo from "../componentes/MapaColegioInterativo";
import { lerAnosIniciais } from "../conteudo/consulta-publica";
import { anoDoPortal } from "../conteudo/periodos";
import { lerMapaInicial } from "../mapa/consulta-publica";

// define os dados da página do mapa
export const metadata: Metadata = {
  title: "Mapa do Colégio | GECEP",
  description:
    "Consulte onde ficam turmas, atividades, salas e espaços do Colégio Estadual do Paraná.",
};

// lê o banco a cada visita para mostrar logo o que mudou no painel
export const dynamic = "force-dynamic";

// monta a página do mapa do colégio
export default async function PaginaMapaDoColegio({
  searchParams,
}: {
  searchParams: Promise<{ turmaId?: string | string[] }>;
}) {
  const { turmaId } = await searchParams;
  const turmaInicial =
    typeof turmaId === "string" && /^[1-9]\d{0,14}$/.test(turmaId) ? Number(turmaId) : undefined;
  const [iniciais, anosIniciais] = await Promise.all([lerMapaInicial(), lerAnosIniciais("turmas")]);
  return (
    <main id="conteudo">
      {/* cabeçalho da página */}
      <CabecalhoPagina
        titulo="Mapa do Colégio"
        resumo="Encontre turmas, atividades, salas e espaços do colégio pelas informações de ensalamento publicadas."
        caminho="Mais / Mapa do Colégio"
      />
      {/* busca e visualização do mapa */}
      <MapaColegioInterativo
        anoAtual={anoDoPortal()}
        iniciais={iniciais}
        anosIniciais={anosIniciais}
        turmaInicial={turmaInicial}
      />
    </main>
  );
}
