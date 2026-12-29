import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ImagemPortal from "../app/componentes/ImagemPortal.tsx";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";

const raiz = process.cwd();

function caminhoPublico(url) {
  return path.join(raiz, "public", url.replace(/^\/+/, ""));
}

function extrairAtributos(html, tag, atributo) {
  const encontrados = [];
  const padraoTag = new RegExp(`<${tag}\\b[^>]*>`, "gi");
  const padraoAttr = new RegExp(`\\b${atributo}="([^"]+)"`, "i");
  for (const trecho of html.match(padraoTag) ?? []) {
    const valor = trecho.match(padraoAttr)?.[1];
    if (valor) encontrados.push(valor);
  }
  return encontrados;
}

function dimensoesPng(bytes) {
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  return {
    largura: bytes.readUInt32BE(16),
    altura: bytes.readUInt32BE(20),
  };
}

test("nenhuma imagem ou ícone do layout vem de outro domínio e todos os arquivos existem em public/", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const visitante = new Map();
    const arquivosCitados = new Set();

    for (const rota of ["/", "/noticias", "/o-gecep", "/privacidade"]) {
      const html = await (await portal.chamar(rota, { jar: visitante })).text();

      const fontesImg = extrairAtributos(html, "img", "src");
      assert.ok(fontesImg.length > 0, `esperava imagens em ${rota}`);
      for (const src of fontesImg) {
        assert.ok(src.startsWith("/"), `imagem externa não esperada em ${rota}: ${src}`);
        assert.doesNotMatch(src, /celepar/i);
        arquivosCitados.add(src);
      }

      for (const srcSet of extrairAtributos(html, "img", "srcset")) {
        for (const entrada of srcSet.split(",")) {
          const url = entrada.trim().split(/\s+/)[0];
          assert.ok(url.startsWith("/"), `srcset externo em ${rota}: ${url}`);
          arquivosCitados.add(url);
        }
      }

      const linksIcone = (html.match(/<link\b[^>]*rel="(?:icon|shortcut icon|apple-touch-icon)"[^>]*>/gi) ?? []);
      assert.ok(linksIcone.length >= 2, `esperava ícones de 32 e 180 px em ${rota}`);
      for (const link of linksIcone) {
        const href = link.match(/\bhref="([^"]+)"/i)?.[1] ?? "";
        assert.ok(href.startsWith("/"), `ícone externo em ${rota}: ${href}`);
        arquivosCitados.add(href);
      }
    }

    for (const url of arquivosCitados) {
      const info = await stat(caminhoPublico(url));
      assert.ok(info.isFile() && info.size > 0, `arquivo ausente em public/: ${url}`);
    }

    // arquivos antigos continuam presentes para registros já salvos no banco
    for (const legado of [
      "/logo-gecep.webp",
      "/logo-gecep.png",
      "/logo-gecep-com-texto.webp",
      "/noticias/copa-cep-2026.jpg",
      "/noticias/patricia-ressurreicao.jpg",
      "/noticias/visita-gamescola.jpg",
    ]) {
      assert.ok((await stat(caminhoPublico(legado))).isFile(), `arquivo legado ausente: ${legado}`);
    }
  } finally {
    await portal.fechar();
  }
});

test("logo do cabeçalho tem até 15 KB, ícones têm 32 e 180 px e ativos novos não trazem metadados", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const html = await (await portal.chamar("/", { jar: new Map() })).text();
    const blocoMarca = html.match(/<a[^>]*class="marca-gecep"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? "";
    const logoCabecalho = blocoMarca.match(/\bsrc="([^"]+)"/)?.[1] ?? "";
    assert.ok(logoCabecalho.startsWith("/"), "logo do cabeçalho deve ser local");
    const tamanhoCabecalho = (await stat(caminhoPublico(logoCabecalho))).size;
    assert.ok(
      tamanhoCabecalho <= 15 * 1024,
      `logo do cabeçalho excede 15 KB: ${tamanhoCabecalho} bytes`,
    );

    const icone32 = dimensoesPng(await readFile(caminhoPublico("/icone-gecep-32-v1.png")));
    assert.deepEqual(icone32, { largura: 32, altura: 32 });
    const icone180 = dimensoesPng(await readFile(caminhoPublico("/icone-gecep-180-v1.png")));
    assert.deepEqual(icone180, { largura: 180, altura: 180 });

    const ativosNovos = [
      "/brasao-cep-v1.png",
      "/logo-gecep-cabecalho-v1.webp",
      "/logo-gecep-com-texto-v1.webp",
      "/logo-gecep-v1.webp",
      "/logo-gecep-rodape-v1.webp",
      "/icone-gecep-32-v1.png",
      "/icone-gecep-180-v1.png",
      "/noticias/copa-cep-2026-480-v1.webp",
      "/noticias/copa-cep-2026-960-v1.webp",
      "/noticias/copa-cep-2026-1400-v1.webp",
      "/noticias/patricia-ressurreicao-480-v1.webp",
      "/noticias/patricia-ressurreicao-960-v1.webp",
      "/noticias/patricia-ressurreicao-1400-v1.webp",
      "/noticias/visita-gamescola-480-v1.webp",
      "/noticias/visita-gamescola-960-v1.webp",
      "/noticias/visita-gamescola-1400-v1.webp",
    ];
    for (const ativo of ativosNovos) {
      const bytes = await readFile(caminhoPublico(ativo));
      for (const marca of ["Exif", "http://ns.adobe.com/xap", "Photoshop", "GIMP", "tEXt", "iTXt", "zTXt", "iCCP"]) {
        assert.equal(bytes.includes(Buffer.from(marca)), false, `${ativo} contém metadado ${marca}`);
      }
    }
  } finally {
    await portal.fechar();
  }
});

test("srcset aplica-se só às fotos fixas do portal e preserva arquivos da gestão e imagens externas", () => {
  for (const nome of ["copa-cep-2026", "patricia-ressurreicao", "visita-gamescola"]) {
    const html = renderToStaticMarkup(
      createElement(ImagemPortal, {
        src: `/noticias/${nome}.jpg`,
        alt: "Foto da notícia",
        sizes: "(max-width: 780px) calc(100vw - 32px), 370px",
      }),
    );
    assert.match(html, new RegExp(`src="/noticias/${nome}-960-v1\\.webp"`));
    assert.match(
      html,
      new RegExp(
        `srcSet="/noticias/${nome}-480-v1\\.webp 480w, /noticias/${nome}-960-v1\\.webp 960w, /noticias/${nome}-1400-v1\\.webp 1400w"`,
        "i",
      ),
    );
    assert.match(html, /sizes="\(max-width: 780px\) calc\(100vw - 32px\), 370px"/);
  }

  for (const externoOuGestao of ["/api/arquivos/foto-1.webp", "https://exemplo.org/foto.jpg"]) {
    const html = renderToStaticMarkup(
      createElement(ImagemPortal, {
        src: externoOuGestao,
        alt: "Foto",
        sizes: "370px",
      }),
    );
    assert.match(html, new RegExp(`src="${externoOuGestao.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
    assert.doesNotMatch(html, /srcset=/i);
    assert.doesNotMatch(html, /sizes=/i);
  }
});

test("public/_headers aplica cache de um ano só aos nomes versionados", async () => {
  const cabecalhos = await readFile(path.join(raiz, "public/_headers"), "utf8");
  assert.match(cabecalhos, /^\/\*-[a-z0-9]+\.png\s*\n\s*Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/m);
  assert.match(cabecalhos, /^\/\*-[a-z0-9]+\.webp\s*\n\s*Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/m);
  assert.doesNotMatch(cabecalhos, /^\/noticias\/\*\.jpg/m);
  assert.doesNotMatch(cabecalhos, /^\/logo-gecep\./m);
});

test("/_vinext/image responde 404 com cabeçalhos de proteção", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const visitante = new Map();
    for (const metodo of ["GET", "HEAD"]) {
      const resposta = await portal.chamar("/_vinext/image?url=%2Flogo-gecep.png&w=640&q=75", {
        method: metodo,
        jar: visitante,
        esperado: 404,
      });
      assert.equal(resposta.headers.get("x-content-type-options"), "nosniff");
      assert.equal(resposta.headers.get("x-frame-options"), "SAMEORIGIN");
      assert.match(resposta.headers.get("cache-control") ?? "", /no-store/);
      const corpo = await resposta.text();
      if (metodo === "HEAD") assert.equal(corpo, "");
    }
  } finally {
    await portal.fechar();
  }
});

test("página de privacidade não cita mais o brasão como recurso externo", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const html = await (await portal.chamar("/privacidade", { jar: new Map() })).text();
    const principal = html.match(/<main[\s\S]*<\/main>/)?.[0] ?? "";
    assert.doesNotMatch(principal, /brasão do colégio/i);
    assert.match(principal, /PDF do Estatuto/);
  } finally {
    await portal.fechar();
  }
});
