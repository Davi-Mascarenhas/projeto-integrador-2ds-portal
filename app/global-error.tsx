"use client";

import "./globals.css";
import "./eventos.css";

// abre em português mesmo se o layout principal falhar, sem depender do banco
export default function ErroGlobalPortal({
  reset,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
}) {
  function tentarNovamente() {
    if (typeof reset === "function") {
      reset();
      return;
    }
    if (typeof window !== "undefined") window.location.reload();
  }

  return (
    <html lang="pt-BR">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Portal temporariamente indisponível | GECEP</title>
      </head>
      <body>
        <main id="conteudo">
          <section className="topo-pagina">
            <div className="limite topo-pagina-conteudo">
              <span className="traco-titulo" aria-hidden="true" />
              <h1>Portal temporariamente indisponível</h1>
              <p>
                Ocorreu uma instabilidade ao carregar o portal do Grêmio Estudantil do Colégio
                Estadual do Paraná.
              </p>
            </div>
          </section>
          <section className="limite pagina-conteudo">
            <div className="estado-consulta estado-erro" role="alert">
              <strong>Não foi possível abrir esta página agora.</strong>
              <p>
                Tente novamente em alguns instantes ou volte para a página inicial do portal.
              </p>
              <button type="button" onClick={tentarNovamente}>
                Tentar novamente
              </button>
            </div>
            <div className="botoes-inicio">
              {/* usa navegação direta porque o layout principal pode estar indisponível */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a className="botao-primario" href="/">
                Voltar para o início
              </a>
              <a className="botao-secundario" href="/contato">
                Fale com o GECEP
              </a>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
