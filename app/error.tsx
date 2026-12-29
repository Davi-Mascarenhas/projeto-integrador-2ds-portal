"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition } from "react";
import CabecalhoPagina from "./componentes/CabecalhoPagina";

// exibe o aviso de falha dentro do layout do portal sem mostrar detalhes técnicos
export default function ErroPortal({
  reset,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
}) {
  const router = useRouter();

  function tentarNovamente() {
    // recarrega os dados do servidor antes de limpar o limite de erro
    startTransition(() => {
      router.refresh();
      if (typeof reset === "function") reset();
    });
  }

  return (
    <main id="conteudo">
      <title>Erro temporário | GECEP</title>
      <CabecalhoPagina
        titulo="Não foi possível carregar esta página"
        resumo="Ocorreu uma instabilidade temporária ao abrir as informações do portal."
        caminho="Erro temporário"
      />
      <section className="limite pagina-conteudo">
        <div className="estado-consulta estado-erro" role="alert">
          <strong>As informações estão temporariamente indisponíveis.</strong>
          <p>
            Tente novamente em alguns instantes. Se o problema continuar, você pode voltar ao início
            ou entrar em contato com a gestão.
          </p>
          <button type="button" onClick={tentarNovamente}>
            Tentar novamente
          </button>
        </div>
        <div className="botoes-inicio">
          <Link prefetch={false} className="botao-primario" href="/">
            Voltar para o início
          </Link>
          <Link prefetch={false} className="botao-secundario" href="/contato">
            Fale com o GECEP
          </Link>
        </div>
      </section>
    </main>
  );
}
