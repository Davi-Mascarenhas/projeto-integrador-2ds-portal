import "../eventos.css";

// carrega os estilos públicos de eventos apenas nas páginas de eventos
export default function LayoutEventos({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
