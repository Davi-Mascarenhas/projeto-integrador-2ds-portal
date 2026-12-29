import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const FOLHAS_CSS_ESTILOS = [
  "app/estilos/base.css",
  "app/estilos/noticias.css",
  "app/estilos/mapa.css",
  "app/estilos/painel.css",
  "app/eventos.css",
  "app/painel-eventos.css",
  "app/interclasses.css",
  "app/servicos.css",
];

function listarCssEmApp(pasta = "app") {
  const raiz = new URL(`../${pasta}`, import.meta.url);
  const encontrados = [];
  for (const entrada of readdirSync(raiz)) {
    const relativo = path.posix.join(pasta, entrada);
    const completo = new URL(`../${relativo}`, import.meta.url);
    if (statSync(completo).isDirectory()) {
      encontrados.push(...listarCssEmApp(relativo));
    } else if (entrada.endsWith(".css")) {
      encontrados.push(relativo);
    }
  }
  return encontrados.sort();
}

// lê um arquivo do repositório como texto
function lerArquivo(caminho) {
  return readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");
}

// remove comentários de css para leitura das regras
function semComentariosCss(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

// extrai regras de css preservando a condição @media em que cada uma está
function extrairRegras(css) {
  const limpo = semComentariosCss(css);
  const regras = [];
  let i = 0;

  function lerBloco(mediaAtual) {
    while (i < limpo.length) {
      while (i < limpo.length && /\s/.test(limpo[i])) i++;
      if (i >= limpo.length) break;
      if (limpo[i] === "}") {
        i++;
        return;
      }

      const inicio = i;
      while (i < limpo.length && limpo[i] !== "{" && limpo[i] !== ";" && limpo[i] !== "}") {
        i++;
      }
      if (i >= limpo.length) break;
      if (limpo[i] === ";") {
        i++;
        continue;
      }
      if (limpo[i] === "}") {
        i++;
        return;
      }

      const cabecalho = limpo.slice(inicio, i).trim().replace(/\s+/g, " ");
      i++;

      if (cabecalho.startsWith("@media") || cabecalho.startsWith("@supports")) {
        const proximaMedia = cabecalho.startsWith("@media") ? cabecalho : mediaAtual;
        lerBloco(proximaMedia);
        continue;
      }

      const inicioCorpo = i;
      let profundidade = 1;
      while (i < limpo.length && profundidade > 0) {
        if (limpo[i] === "{") profundidade++;
        else if (limpo[i] === "}") profundidade--;
        i++;
      }
      const corpo = limpo.slice(inicioCorpo, i - 1).trim();
      if (!cabecalho.startsWith("@")) {
        regras.push({ seletor: cabecalho, corpo, media: mediaAtual });
      }
    }
  }

  lerBloco(null);
  return regras;
}

// confere se a media query restringe os 16 px a telas estreitas ou de toque
function ehMediaCelularOuToque(media) {
  return (
    typeof media === "string" &&
    /^@media\s+\(max-width:\s*780px\)\s*,\s*\(pointer:\s*coarse\)$/.test(media)
  );
}

test("main e dialog quebram textos longos sem quebrar palavras curtas em botões, menus, etiquetas e tabelas", () => {
  const regrasBase = extrairRegras(lerArquivo("app/estilos/base.css"));

  const regraBase = regrasBase.find(
    (r) =>
      /\bmain\b/.test(r.seletor) &&
      /\bdialog\b/.test(r.seletor) &&
      /overflow-wrap\s*:\s*anywhere\b/.test(r.corpo),
  );
  assert.ok(regraBase, "app/estilos/base.css deve declarar main, dialog { overflow-wrap: anywhere }");

  const regraProtecao = regrasBase.find(
    (r) =>
      /overflow-wrap\s*:\s*normal\b/.test(r.corpo) &&
      /\bbutton\b/.test(r.seletor) &&
      /\bnav\s+a\b/.test(r.seletor) &&
      /\.selo-situacao\b/.test(r.seletor) &&
      /\btable\b/.test(r.seletor),
  );
  assert.ok(
    regraProtecao,
    "app/estilos/base.css deve preservar overflow-wrap: normal em botões, menus, etiquetas e tabelas",
  );
});

test("itens de grade e blocos principais possuem min-width: 0 nas folhas de estilo", () => {
  const verificacoes = [
    {
      arquivo: "app/estilos/base.css",
      seletores: [".grade-projetos > *"],
    },
    {
      arquivo: "app/estilos/painel.css",
      seletores: [".lista-painel > article", ".biblioteca-envio", ".biblioteca-envio > *"],
    },
    {
      arquivo: "app/eventos.css",
      seletores: [
        ".grade-resumos-central > *",
        ".lista-definicoes > *",
        ".lista-partidas-publicas > *",
      ],
    },
    {
      arquivo: "app/painel-eventos.css",
      seletores: [".pev-lista > *", ".pev-cartao", ".pev-cartao > *"],
    },
  ];

  for (const { arquivo, seletores } of verificacoes) {
    const regras = extrairRegras(lerArquivo(arquivo));
    for (const sel of seletores) {
      const encontrou = regras.some(
        (r) => r.seletor.includes(sel) && /min-width\s*:\s*0\b/.test(r.corpo),
      );
      assert.ok(encontrou, `${arquivo} deve definir min-width: 0 para ${sel}`);
    }
  }
});

test("campos usam 16 px em um único bloco de celular/toque e não mudam a fonte no computador", () => {
  const regrasBase = extrairRegras(lerArquivo("app/estilos/base.css"));

  const regrasCampos16 = regrasBase.filter(
    (r) =>
      ehMediaCelularOuToque(r.media) &&
      /\binput\b/.test(r.seletor) &&
      /\bselect\b/.test(r.seletor) &&
      /\btextarea\b/.test(r.seletor) &&
      /font-size\s*:\s*1rem\b/.test(r.corpo),
  );
  assert.equal(
    regrasCampos16.length,
    1,
    "app/estilos/base.css deve concentrar o ajuste de 16 px em uma única regra dentro de @media (max-width: 780px), (pointer: coarse)",
  );
  assert.match(
    regrasCampos16[0].seletor,
    /:not\(\s*\.ic-placar-edicao\s+input\s*\)/,
    "a regra de 16 px deve preservar o tamanho próprio do placar em edição",
  );

  const todasFolhas = listarCssEmApp("app");
  for (const folha of FOLHAS_CSS_ESTILOS) {
    assert.ok(todasFolhas.includes(folha), `folha esperada ausente: ${folha}`);
  }

  // fora de telas estreitas ou de toque, nenhuma folha pode impor 1rem aos campos
  for (const arquivo of todasFolhas) {
    const regras = extrairRegras(lerArquivo(arquivo));
    for (const regra of regras) {
      if (ehMediaCelularOuToque(regra.media)) continue;
      if (!/\b(input|select|textarea)\b/.test(regra.seletor)) continue;
      assert.doesNotMatch(
        regra.corpo,
        /(?:^|;)\s*(?:font-size\s*:\s*1rem|font\s*:\s*1rem)\b/,
        `${arquivo} (${regra.seletor}): não deve alterar a fonte dos campos fora de @media (max-width: 780px), (pointer: coarse)`,
      );
    }
  }

  // os campos de computador originais permanecem com seus tamanhos originais
  const caixaBusca = regrasBase.find((r) => r.seletor === ".caixa-busca input");
  assert.ok(caixaBusca, ".caixa-busca input não encontrada");
  assert.match(caixaBusca.corpo, /font-size\s*:\s*0\.8125rem\b/);

  const formParticipacao = regrasBase.find((r) =>
    r.seletor.includes(".formulario-participacao input"),
  );
  assert.ok(formParticipacao, ".formulario-participacao input não encontrada");
  assert.match(formParticipacao.corpo, /font\s*:\s*0\.8125rem\b/);

  const regrasPainelEventos = extrairRegras(lerArquivo("app/painel-eventos.css"));
  const pevFiltros = regrasPainelEventos.find((r) => r.seletor.includes(".pev-filtros input"));
  assert.ok(pevFiltros, ".pev-filtros input não encontrada");
  assert.match(pevFiltros.corpo, /font\s*:\s*0\.8125rem\b/);
});
