import "../../interclasses.css";

// carrega os estilos públicos da chave apenas nas rotas de interclasses
export default function LayoutInterclasses({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
