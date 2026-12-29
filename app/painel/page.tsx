import "../estilos/painel.css";
import "../painel-eventos.css";
import type { Metadata } from "next";
import PainelAdministrativo from "../componentes/PainelAdministrativo";
import { AvisosPublicacao } from "../componentes/ResultadoPublicacao";
import { exigirUsuarioPainel } from "../lib/sessao";

// evita gerar uma cópia fixa da página privada
export const dynamic = "force-dynamic";
// define os dados da página privada
export const metadata: Metadata = {
  title: "Painel da gestão | GECEP",
  robots: { index: false, follow: false },
  alternates: null,
  openGraph: null,
};

// monta a página protegida do painel
export default async function PaginaPainel() {
  // exige uma sessão válida antes de abrir o painel
  const usuario = await exigirUsuarioPainel("/painel");
  // entrega o nome do usuário ao painel
  return (
    <main id="conteudo">
      <AvisosPublicacao>
        <PainelAdministrativo usuario={usuario} />
      </AvisosPublicacao>
    </main>
  );
}
