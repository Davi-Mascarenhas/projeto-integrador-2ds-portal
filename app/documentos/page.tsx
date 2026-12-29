import type { Metadata } from "next";
import Link from "next/link";
import CabecalhoPagina from "../componentes/CabecalhoPagina";
import GradeDocumentos from "../componentes/GradeDocumentos";
import { lerDocumentosIniciais } from "../conteudo/consulta-publica";

// define os dados da página de documentos
export const metadata: Metadata = {
  title: "Documentos | GECEP",
  description: "Arquivo público de documentos do GECEP.",
};

// lê o banco a cada visita para mostrar logo o que mudou no painel
export const dynamic = "force-dynamic";

// monta a página de documentos
export default async function PaginaDocumentos() {
  const iniciais = await lerDocumentosIniciais();

  return (
    <main id="conteudo">
      {/* cabeçalho da página */}
      <CabecalhoPagina
        titulo="Documentos"
        resumo="Arquivo público para estatutos, atas, planos de ação, relatórios e outros registros do GECEP."
      />
      {/* arquivos publicados */}
      <section className="limite pagina-conteudo">
        <div className="cabecalho-secao">
          <div>
            <span className="rotulo-secao">ARQUIVO PÚBLICO</span>
            <h2>Documentos disponíveis</h2>
            <p>
              Arquivos oficiais possuem link direto. Espaços ainda sem publicação estão claramente
              identificados.
            </p>
          </div>
        </div>
        <GradeDocumentos iniciais={iniciais} />
      </section>

      {/* espaço das atas e decisões */}
      <section className="secao-cinza" id="atas">
        <div className="limite grade-duas-colunas">
          <div>
            <span className="rotulo-secao">ATAS E DECISÕES</span>
            <h2>Histórico das reuniões</h2>
            <p>
              As atas, os resumos, as decisões e as presenças ficam publicados na página de
              reuniões, com filtros por ano, mês, tipo e situação.
            </p>
          </div>
          <div className="caixa-vazia caixa-vazia-clara">
            <span>ATA</span>
            <div>
              <strong>Atas publicadas na área de reuniões</strong>
              <p>
                Os registros e arquivos de cada encontro ficam disponíveis em Reuniões e atas.
              </p>
              <p>
                <Link prefetch={false} className="link-seta" href="/eventos/reunioes">
                  Ver reuniões e atas ›
                </Link>
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
