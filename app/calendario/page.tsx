import "../servicos.css";
import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import CabecalhoPagina from "../componentes/CabecalhoPagina";
import CalendarioPortal from "../componentes/CalendarioPortal";
import { metadadosNaoEncontrado } from "../lib/endereco-portal";
import { obterCalendarios, obterModulos } from "../servicos/banco";

const lerModulos = cache(obterModulos);

export async function generateMetadata(): Promise<Metadata> {
  if (!(await lerModulos()).calendario) return metadadosNaoEncontrado;
  return {
    title: "Calendário | GECEP",
    description: "Agenda do GECEP, calendário escolar anual e semestral e calculadora de faltas.",
  };
}

export const dynamic = "force-dynamic";

// abre o calendário habilitado pela gestão com as datas publicadas
export default async function PaginaCalendario() {
  if (!(await lerModulos()).calendario) notFound();
  return (
    <main id="conteudo">
      <CabecalhoPagina
        titulo="Calendário"
        resumo="Acompanhe as datas do colégio e do GECEP e organize sua vida escolar."
        caminho="Calendário"
      />
      <CalendarioPortal calendarios={await obterCalendarios()} />
    </main>
  );
}
