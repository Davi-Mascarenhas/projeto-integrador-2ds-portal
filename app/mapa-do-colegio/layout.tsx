import "../estilos/mapa.css";

// carrega os estilos do mapa do colégio apenas nesta rota
export default function LayoutMapaColegio({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
