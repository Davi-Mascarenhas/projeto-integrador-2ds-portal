import type { Metadata } from "next";
import CabecalhoPagina from "../componentes/CabecalhoPagina";
import ListaNoticias from "../componentes/ListaNoticias";
import { lerNoticiasIniciais, lerUltimoAno } from "../conteudo/consulta-publica";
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
  searchParams: Promise<{ busca?: string; ano?: string }>;
}) {
  // recebe o texto de busca e o ano enviados pela url
  const parametros = await searchParams;
  const iniciais = await lerNoticiasIniciais(parametros.busca, anoInicial(parametros.ano));
  const ultimoAno = await lerUltimoAno({ noticias: iniciais });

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
          iniciais={iniciais}
          buscaInicial={parametros.busca}
          anoEscolhido={parametros.ano}
          ultimoAno={ultimoAno}
        />
      </section>
    </main>
  );
}
