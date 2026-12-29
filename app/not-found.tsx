import type { Metadata } from "next";
import Link from "next/link";
import CabecalhoPagina from "./componentes/CabecalhoPagina";

// define o título e a descrição para endereços indisponíveis
export const metadata: Metadata = {
  title: "Página não encontrada | GECEP",
  description: "O endereço procurado não existe ou não está disponível no portal do GECEP.",
};

// exibe o aviso em português mantendo a estrutura principal do portal
export default function PaginaNaoEncontrada() {
  return (
    <main id="conteudo">
      <CabecalhoPagina
        titulo="Página não encontrada"
        resumo="O endereço procurado não existe ou não está disponível no momento."
        caminho="Página não encontrada"
      />
      <section className="limite pagina-conteudo">
        <div className="estado-consulta estado-vazio">
          <strong>Não encontramos o que você procurou.</strong>
          <p>
            Verifique se o endereço está correto ou volte para a página inicial do portal para
            continuar navegando.
          </p>
          <div className="botoes-inicio">
            <Link prefetch={false} className="botao-primario" href="/">
              Voltar para o início
            </Link>
            <Link prefetch={false} className="botao-secundario" href="/contato">
              Fale com o GECEP
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
