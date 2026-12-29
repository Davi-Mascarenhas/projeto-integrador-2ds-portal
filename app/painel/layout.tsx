import "../estilos/noticias.css";
import "../estilos/mapa.css";
import "../eventos.css";
import "../interclasses.css";
import "../servicos.css";

// carrega antes da folha do painel os estilos públicos reutilizados em prévias e componentes
export default function LayoutPainel({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
