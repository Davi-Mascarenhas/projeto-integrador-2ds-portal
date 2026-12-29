import type { Metadata } from "next";
import CabecalhoPagina from "../componentes/CabecalhoPagina";
import ListaNoticias from "../componentes/ListaNoticias";
import { lerNoticiasIniciais } from "../conteudo/consulta-publica";
import { paginasNoticiasValidas, primeiroParametro } from "../conteudo/noticias-publicas";
import { anoInicial } from "../conteudo/periodos";

// define os dados da página de notícias
export const metadata: Metadata = {
  title: "Notícias | GECEP",
  description: "Notícias, campanhas e ações do Grêmio Estudantil do CEP.",
};

// lê o banco a cada visita para mostrar logo o que mudou no painel
export const dynamic = "force-dynamic";

// monta a página de notícias
export default async function PaginaNoticias({
  searchParams,
}: {
  searchParams: Promise<{
    busca?: string | string[];
    ano?: string | string[];
    pagina?: string | string[];
  }>;
}) {
  // recebe o texto de busca, o ano e as páginas abertas do endereço
  const parametros = await searchParams;
  const busca = primeiroParametro(parametros.busca);
  const ano = anoInicial(primeiroParametro(parametros.ano));
  const paginas = paginasNoticiasValidas(parametros.pagina);
  const iniciais = await lerNoticiasIniciais(busca, ano, paginas);

  return (
    <main id="conteudo">
      {/* cabeçalho da página */}
      <CabecalhoPagina
        titulo="Notícias"
        resumo="Ações, campanhas, eventos e decisões relacionadas à representação estudantil no CEP."
      />
      {/* lista filtrada de notícias */}
      <section className="limite pagina-conteudo">
        <ListaNoticias
          key={`${busca}\0${ano}\0${paginas}`}
          iniciais={iniciais}
          buscaInicial={busca}
          anoEscolhido={ano}
          paginasIniciais={paginas}
        />
      </section>
    </main>
  );
}
