import "../estilos/noticias.css";

// carrega os estilos de notícias apenas nas rotas de notícias
export default function LayoutNoticias({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
