import { imagemAnimada, tipoArquivoValido } from "../arquivos/formatos";

const QUALIDADE = 0.82;

// deixa a foto mais leve antes do envio e devolve a original quando não compensa
export async function reduzirImagem(arquivo: File, maximo = 1600): Promise<File> {
  if (!/\.(jpe?g|png|webp)$/i.test(arquivo.name)) return arquivo;
  let endereco = "";
  try {
    const bytes = new Uint8Array(await arquivo.arrayBuffer());
    // o servidor explica o problema de um arquivo cortado ou trocado
    const tipo = tipoArquivoValido(arquivo.name, arquivo.type, bytes);
    if (imagemAnimada(bytes)) return arquivo;
    endereco = URL.createObjectURL(arquivo);
    // o navegador já entrega a imagem na posição registrada pela câmera
    const imagem = new Image();
    imagem.src = endereco;
    await imagem.decode();
    const { naturalWidth: largura, naturalHeight: altura } = imagem;
    if (!largura || !altura) return arquivo;
    const escala = Math.min(1, maximo / Math.max(largura, altura));
    if (escala === 1 && tipo === "image/webp") return arquivo;
    const tela = document.createElement("canvas");
    tela.width = Math.max(1, Math.round(largura * escala));
    tela.height = Math.max(1, Math.round(altura * escala));
    const desenho = tela.getContext("2d");
    if (!desenho) return arquivo;
    desenho.imageSmoothingQuality = "high";
    desenho.drawImage(imagem, 0, 0, tela.width, tela.height);
    const menor = await new Promise<Blob | null>((entregar) =>
      tela.toBlob(entregar, "image/webp", QUALIDADE),
    );
    // alguns navegadores entregam png no lugar do webp sem avisar
    if (!menor || menor.type !== "image/webp" || menor.size >= arquivo.size) return arquivo;
    return new File([menor], arquivo.name.replace(/\.[^.]+$/, ".webp"), {
      type: "image/webp",
      lastModified: arquivo.lastModified,
    });
  } catch {
    return arquivo;
  } finally {
    if (endereco) URL.revokeObjectURL(endereco);
  }
}
