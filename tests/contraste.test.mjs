import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const ARQUIVOS_CSS = [
  "app/estilos/base.css",
  "app/estilos/noticias.css",
  "app/estilos/mapa.css",
  "app/estilos/painel.css",
  "app/servicos.css",
  "app/interclasses.css",
  "app/eventos.css",
  "app/painel-eventos.css",
];

// folhas legadas de componentes do painel incluídas na conferência de foco e cobertura de arquivos
const ARQUIVOS_CSS_COMPONENTES = [
  "app/componentes/aprovacao-senha.css",
  "app/componentes/eventos-painel.css",
  "app/componentes/membros-presentes-reuniao.css",
  "app/componentes/painel-cargos.css",
  "app/componentes/painel-consulta.css",
  "app/componentes/painel-mensagens.css",
];

// lista todas as folhas css dentro de app/ para impedir que uma folha nova fique fora da varredura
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

// lê um arquivo css do portal
function lerCss(caminho) {
  return readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");
}

// remove comentários para facilitar a leitura das regras
function semComentarios(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

// converte cor hexadecimal em rgb
function hexParaRgb(hex) {
  let limpo = hex.trim().replace(/^#/, "");
  if (limpo.length === 3) {
    limpo = limpo
      .split("")
      .map((c) => c + c)
      .join("");
  }
  const valor = Number.parseInt(limpo, 16);
  return [(valor >> 16) & 255, (valor >> 8) & 255, valor & 255];
}

// interpreta hex ou rgba sobre um fundo conhecido
function corParaRgb(cor, fundoHex = "#ffffff") {
  const texto = cor.trim().toLowerCase();
  if (texto === "white") return [255, 255, 255];
  if (texto === "black") return [0, 0, 0];
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/.test(texto)) {
    return hexParaRgb(texto);
  }
  const rgba = texto.match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/,
  );
  if (!rgba) return null;
  const r = Number(rgba[1]);
  const g = Number(rgba[2]);
  const b = Number(rgba[3]);
  const a = rgba[4] === undefined ? 1 : Number(rgba[4]);
  const fundo = hexParaRgb(fundoHex);
  return [
    Math.round(r * a + fundo[0] * (1 - a)),
    Math.round(g * a + fundo[1] * (1 - a)),
    Math.round(b * a + fundo[2] * (1 - a)),
  ];
}

// calcula luminância relativa no padrão wcag
function luminancia([r, g, b]) {
  const canal = (v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
}

// calcula a razão de contraste entre duas cores
function razaoContraste(corA, corB, fundoBase = "#ffffff") {
  const rgbA = Array.isArray(corA) ? corA : corParaRgb(corA, fundoBase);
  const rgbB = Array.isArray(corB) ? corB : corParaRgb(corB, fundoBase);
  assert.ok(rgbA, `cor inválida: ${corA}`);
  assert.ok(rgbB, `cor inválida: ${corB}`);
  const l1 = luminancia(rgbA);
  const l2 = luminancia(rgbB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// extrai variáveis declaradas em :root
function extrairVariaveisRoot(css) {
  const limpo = semComentarios(css);
  const bloco = limpo.match(/:root\s*\{([\s\S]*?)\}/);
  assert.ok(bloco, "bloco :root não encontrado em app/estilos/base.css");
  const mapa = new Map();
  for (const [, nome, valor] of bloco[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    mapa.set(nome.trim(), valor.trim());
  }
  return mapa;
}

// extrai regras simples, inclusive dentro de blocos @media
function extrairRegras(css) {
  const limpo = semComentarios(css);
  const regras = [];
  let i = 0;

  function lerBloco() {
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

      const cabecalho = limpo.slice(inicio, i).trim();
      i++; // pula '{'

      if (cabecalho.startsWith("@media") || cabecalho.startsWith("@supports")) {
        lerBloco();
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
        regras.push({ seletor: cabecalho, corpo });
      }
    }
  }

  lerBloco();
  return regras;
}

// resolve var(--nome) a partir de :root
function resolverValor(valor, variaveis) {
  return valor.replace(/var\((--[\w-]+)\)/g, (_, nome) => variaveis.get(nome) ?? `var(${nome})`);
}

// divide lista de seletores respeitando parênteses de :is() e :not()
function dividirSeletores(texto) {
  const partes = [];
  let atual = "";
  let nivel = 0;
  for (const ch of texto) {
    if (ch === "(") nivel++;
    else if (ch === ")") nivel--;
    if (ch === "," && nivel === 0) {
      partes.push(atual.trim().replace(/\s+/g, " "));
      atual = "";
    } else {
      atual += ch;
    }
  }
  if (atual.trim()) {
    partes.push(atual.trim().replace(/\s+/g, " "));
  }
  return partes;
}

test("todas as folhas css em app/ estão incluídas na varredura de contraste", () => {
  const encontradas = listarCssEmApp("app");
  const cobertas = [...ARQUIVOS_CSS, ...ARQUIVOS_CSS_COMPONENTES].sort();
  assert.deepEqual(
    encontradas,
    cobertas,
    "toda folha css em app/ precisa constar na varredura de contraste",
  );
});

test("variáveis em :root atendem aos mínimos de contraste sobre #ffffff e #eef4f6", () => {
  const variaveis = extrairVariaveisRoot(lerCss("app/estilos/base.css"));

  const foco = variaveis.get("--foco");
  const textoSuave = variaveis.get("--texto-suave");
  const bordaCampo = variaveis.get("--borda-campo");

  assert.equal(foco, "#075f96", "--foco deve ser #075f96");
  assert.equal(textoSuave, "#566a72", "--texto-suave deve ser #566a72");
  assert.equal(bordaCampo, "#7a8b93", "--borda-campo deve ser #7a8b93");

  for (const fundo of ["#ffffff", "#eef4f6"]) {
    assert.ok(
      razaoContraste(foco, fundo) >= 3,
      `--foco (${foco}) sobre ${fundo} deve ter contraste >= 3:1`,
    );
    assert.ok(
      razaoContraste(bordaCampo, fundo) >= 3,
      `--borda-campo (${bordaCampo}) sobre ${fundo} deve ter contraste >= 3:1`,
    );
    assert.ok(
      razaoContraste(textoSuave, fundo) >= 4.5,
      `--texto-suave (${textoSuave}) sobre ${fundo} deve ter contraste >= 4,5:1`,
    );
  }
});

test("rodapé, menu do painel e etiquetas de transparência têm contraste adequado", () => {
  const baseCss = lerCss("app/estilos/base.css");
  const painelEventosCss = lerCss("app/painel-eventos.css");
  const variaveis = extrairVariaveisRoot(baseCss);
  const azul = variaveis.get("--azul") ?? "#0072bb";

  const regrasBase = extrairRegras(baseCss);
  const regrasPainel = extrairRegras(painelEventosCss);
  const todasRegras = ARQUIVOS_CSS.flatMap((arquivo) => extrairRegras(lerCss(arquivo)));

  // texto do rodapé sobre fundo azul
  const regraRodape = regrasBase.find((r) =>
    dividirSeletores(r.seletor).includes(".redes-rodape a"),
  );
  assert.ok(regraRodape, "regra de texto do rodapé não encontrada");
  const corRodape = resolverValor(
    regraRodape.corpo.match(/(?:^|;)\s*color\s*:\s*([^;]+)/)?.[1] ?? "",
    variaveis,
  );
  assert.equal(corRodape.toLowerCase(), "#ffffff", "texto do rodapé deve ser #ffffff");
  assert.ok(razaoContraste(corRodape, azul) >= 4.5);

  // rótulos de grupo do menu do painel sobre #064f7b
  const regraGrupoMenu = regrasPainel.find((r) =>
    dividirSeletores(r.seletor).includes(".grupo-menu-painel"),
  );
  assert.ok(regraGrupoMenu, "regra .grupo-menu-painel não encontrada");
  const corGrupo = resolverValor(
    regraGrupoMenu.corpo.match(/(?:^|;)\s*color\s*:\s*([^;]+)/)?.[1] ?? "",
    variaveis,
  );
  assert.ok(
    razaoContraste(corGrupo, "#064f7b", "#064f7b") >= 4.5,
    `cor de .grupo-menu-painel (${corGrupo}) sobre #064f7b deve ter >= 4,5:1`,
  );

  // regra genérica de span na tabela não pode sobrescrever as etiquetas de entrada e saída
  const regraSpanTabela = todasRegras.find((r) =>
    dividirSeletores(r.seletor).includes(".tabela-movimentos td > span"),
  );
  assert.equal(
    regraSpanTabela,
    undefined,
    ".tabela-movimentos td > span não pode sobrescrever .tipo-movimento",
  );
});

test("parágrafos em seção cinza, números de valores e editor de chaves atingem 4,5:1", () => {
  const baseCss = lerCss("app/estilos/base.css");
  const painelEventosCss = lerCss("app/painel-eventos.css");
  const variaveis = extrairVariaveisRoot(baseCss);
  const cinzaClaro = variaveis.get("--cinza-claro") ?? "#f3f5f6";

  const regrasBase = extrairRegras(baseCss);
  const regrasPainel = extrairRegras(painelEventosCss);

  const lerCor = (regras, seletor, propriedade = "color") => {
    const regra = regras.find((r) => dividirSeletores(r.seletor).includes(seletor));
    assert.ok(regra, `regra ${seletor} não encontrada`);
    const valor = resolverValor(
      regra.corpo.match(new RegExp(`(?:^|;)\\s*${propriedade}\\s*:\\s*([^;]+)`))?.[1] ?? "",
      variaveis,
    );
    assert.ok(valor, `propriedade ${propriedade} ausente em ${seletor}`);
    return valor.trim();
  };

  // .cabecalho-secao p sobre fundo cinza e branco (Início, Transparência e demais seções)
  const corCabecalhoP = lerCor(regrasBase, ".cabecalho-secao p");
  for (const fundo of [cinzaClaro, "#ffffff"]) {
    assert.ok(
      razaoContraste(corCabecalhoP, fundo, fundo) >= 4.5,
      `.cabecalho-secao p (${corCabecalhoP}) sobre ${fundo} deve ter >= 4,5:1`,
    );
  }

  // legenda da logo em O GECEP e ajuda dos filtros de representantes sobre o fundo azulado
  const regrasEventos = extrairRegras(lerCss("app/eventos.css"));
  for (const [regras, seletor] of [
    [regrasBase, ".quadro-logo-interno small"],
    [regrasEventos, ".filtros-representantes .ajuda-busca"],
  ]) {
    const cor = lerCor(regras, seletor);
    assert.ok(
      razaoContraste(cor, "#eef4f6") >= 4.5,
      `${seletor} (${cor}) sobre #eef4f6 deve ter >= 4,5:1`,
    );
  }

  // .grade-valores article > span sobre fundo branco (Transparência e O GECEP)
  const corValorSpan = lerCor(regrasBase, ".grade-valores article > span");
  assert.ok(
    razaoContraste(corValorSpan, "#ffffff") >= 4.5,
    `.grade-valores article > span (${corValorSpan}) sobre #ffffff deve ter >= 4,5:1`,
  );

  // botões e números das etapas do editor de chaves sobre o fundo da barra .pev-etapas
  const fundoEtapas = lerCor(regrasPainel, ".pev-etapas", "background");
  const corEtapaBotao = lerCor(regrasPainel, ".pev-etapas button");
  assert.ok(
    razaoContraste(corEtapaBotao, fundoEtapas, fundoEtapas) >= 4.5,
    `.pev-etapas button (${corEtapaBotao}) sobre ${fundoEtapas} deve ter >= 4,5:1`,
  );

  const corEtapaConcluida = lerCor(regrasPainel, ".pev-etapas button.concluida span");
  const fundoEtapaConcluida = lerCor(
    regrasPainel,
    ".pev-etapas button.concluida span",
    "background",
  );
  assert.ok(
    razaoContraste(corEtapaConcluida, fundoEtapaConcluida, fundoEtapaConcluida) >= 4.5,
    `.pev-etapas button.concluida span (${corEtapaConcluida} sobre ${fundoEtapaConcluida}) deve ter >= 4,5:1`,
  );

  // small e p do fieldset de regras de sorteio sobre seu fundo claro
  const fundoFieldset = lerCor(regrasPainel, ".ic-regras-sorteio", "background");
  const corSmallFieldset = lerCor(regrasPainel, ".ic-limitar-series small");
  const corPFieldset = lerCor(regrasPainel, ".ic-regras-sorteio p");
  for (const [nome, cor] of [
    [".ic-limitar-series small", corSmallFieldset],
    [".ic-regras-sorteio p", corPFieldset],
  ]) {
    assert.ok(
      razaoContraste(cor, fundoFieldset, fundoFieldset) >= 4.5,
      `${nome} (${cor}) sobre ${fundoFieldset} deve ter >= 4,5:1`,
    );
  }

  // números decorativos dos cartões do Início ficam ocultos para leitores de tela
  const inicioTsx = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(
    inicioTsx,
    /<span aria-hidden="true">\{area\.numero\}<\/span>/,
    "números decorativos de .cartao-area devem ter aria-hidden='true'",
  );
});

test("foco visível usa --foco com halo branco e cobre o seletor de status das mensagens", () => {
  const baseCss = lerCss("app/estilos/base.css");
  const variaveis = extrairVariaveisRoot(baseCss);
  const todasRegras = [...ARQUIVOS_CSS, ...ARQUIVOS_CSS_COMPONENTES].flatMap((arquivo) =>
    extrairRegras(lerCss(arquivo)).map((regra) => ({ arquivo, ...regra })),
  );

  // regra global :focus-visible
  const focoGlobal = todasRegras.find(
    (r) => r.arquivo === "app/estilos/base.css" && r.seletor.trim() === ":focus-visible",
  );
  assert.ok(focoGlobal, "regra global :focus-visible não encontrada");
  const outlineGlobal = resolverValor(
    focoGlobal.corpo.match(/(?:^|;)\s*outline\s*:\s*([^;]+)/)?.[1] ?? "",
    variaveis,
  );
  const sombraGlobal = resolverValor(
    focoGlobal.corpo.match(/(?:^|;)\s*box-shadow\s*:\s*([^;]+)/)?.[1] ?? "",
    variaveis,
  );
  assert.match(outlineGlobal, /#075f96/i, ":focus-visible deve usar --foco (#075f96)");
  assert.match(sombraGlobal, /#ffffff|white/i, ":focus-visible deve incluir halo #ffffff");

  // seletor de estado das mensagens precisa receber foco visível
  const focoStatusMensagem = todasRegras.find((r) =>
    dividirSeletores(r.seletor).some((s) =>
      /^\.lista-mensagens-painel\s+select:focus-visible$/.test(s),
    ),
  );
  assert.ok(
    focoStatusMensagem,
    ".lista-mensagens-painel select precisa de regra explícita de :focus-visible",
  );
  const outlineStatus = resolverValor(
    focoStatusMensagem.corpo.match(/(?:^|;)\s*outline\s*:\s*([^;]+)/)?.[1] ?? "",
    variaveis,
  );
  const sombraStatus = resolverValor(
    focoStatusMensagem.corpo.match(/(?:^|;)\s*box-shadow\s*:\s*([^;]+)/)?.[1] ?? "",
    variaveis,
  );
  assert.match(
    outlineStatus,
    /#075f96/i,
    "foco de .lista-mensagens-painel select deve usar --foco (#075f96)",
  );
  assert.match(
    sombraStatus,
    /#ffffff|white/i,
    "foco de .lista-mensagens-painel select deve incluir halo #ffffff",
  );

  const areasEscuras = [
    { seletor: ".barra-governo-conteudo :focus-visible", fundo: "#46565d" },
    { seletor: ".menu-principal :focus-visible", fundo: "#0072bb" },
    { seletor: ".faixa-titulo :focus-visible", fundo: "#075f96" },
    { seletor: ".secao-agenda-inicial :focus-visible", fundo: "#075f96" },
    { seletor: ".topo-pagina :focus-visible", fundo: "#075f96" },
    { seletor: ".quadro-destaque :focus-visible", fundo: "#0874b7" },
    { seletor: ".faixa-dados-gecep :focus-visible", fundo: "#075f96" },
    { seletor: ".secao-azul-interna :focus-visible", fundo: "#075f96" },
    { seletor: ".caixa-vazia:not(.caixa-vazia-clara) :focus-visible", fundo: "#075f96" },
    { seletor: ".cartao-documento-grande :focus-visible", fundo: "#075f96" },
    { seletor: ".secao-calendario :focus-visible", fundo: "#075f96" },
    { seletor: ".resumo-financeiro .cartao-prestacao :focus-visible", fundo: "#075f96" },
    { seletor: ".tabela-movimentos thead :focus-visible", fundo: "#075f96" },
    { seletor: ".acesso-rapido :focus-visible", fundo: "#07547f" },
    { seletor: ".rodape :focus-visible", fundo: "#0072bb" },
    { seletor: ".rodape-final :focus-visible", fundo: "#054b77" },
    { seletor: ".menu-painel :focus-visible", fundo: "#064f7b" },
    { seletor: ".topo-resultado-mapa :focus-visible", fundo: "#076ca8" },
    { seletor: ".grade-documentos-oficiais article :focus-visible", fundo: "#075f96" },
    { seletor: ".servicos-portal .mes-escolar-topo button:focus-visible", fundo: "#075f96" },
    { seletor: ".servicos-painel .mes-escolar-topo button:focus-visible", fundo: "#075f96" },
    { seletor: ".grade-merenda > article > header :focus-visible", fundo: "#075f96" },
    { seletor: ".tabela-eventos thead :focus-visible", fundo: "#075f96" },
  ];

  const seletoresAreaEscura = new Set([
    ...areasEscuras.map((item) => item.seletor),
    ".menu-painel nav button:focus-visible",
    ".menu-painel nav a:focus-visible",
  ]);

  // cada área de fundo escuro precisa usar anel claro de 3 px com contraste >= 3:1
  for (const { seletor, fundo } of areasEscuras) {
    const regra = todasRegras.find((r) => dividirSeletores(r.seletor).includes(seletor));
    assert.ok(regra, `regra de foco em área escura não encontrada: ${seletor}`);
    const outline = resolverValor(
      regra.corpo.match(/(?:^|;)\s*outline\s*:\s*([^;]+)/)?.[1] ?? "",
      variaveis,
    );
    assert.match(outline, /^3px\s+solid\s+#ffffff$/i, `${seletor} deve usar outline 3px branco`);
    assert.ok(
      razaoContraste("#ffffff", fundo, fundo) >= 3,
      `${seletor}: anel branco deve ter contraste >= 3:1 sobre ${fundo}`,
    );
  }

  // blocos claros dentro de áreas escuras mantêm o foco escuro
  for (const seletor of [
    ".menu-principal .submenu :focus-visible",
    ".secao-agenda-inicial .lista-eventos-inicial :focus-visible",
    ".secao-calendario .calendario :focus-visible",
    ".secao-calendario .detalhes-evento :focus-visible",
  ]) {
    const regra = todasRegras.find((r) => dividirSeletores(r.seletor).includes(seletor));
    assert.ok(regra, `regra de foco em bloco claro interno não encontrada: ${seletor}`);
    const outline = resolverValor(
      regra.corpo.match(/(?:^|;)\s*outline\s*:\s*([^;]+)/)?.[1] ?? "",
      variaveis,
    );
    assert.match(outline, /^3px\s+solid\s+#075f96$/i, `${seletor} deve manter --foco (#075f96)`);
  }

  // no celular o submenu fica azul escuro e volta para o anel branco
  const regrasSubmenu = todasRegras.filter((r) =>
    dividirSeletores(r.seletor).includes(".menu-principal .submenu :focus-visible"),
  );
  assert.ok(
    regrasSubmenu.some((r) =>
      /^3px\s+solid\s+#ffffff$/i.test(
        resolverValor(r.corpo.match(/(?:^|;)\s*outline\s*:\s*([^;]+)/)?.[1] ?? "", variaveis),
      ),
    ),
    "submenu no celular deve usar anel claro de 3px",
  );

  // todo outline explícito em foco nos cinco arquivos precisa ter contraste >= 3:1
  for (const regra of todasRegras) {
    if (!/:focus/.test(regra.seletor)) continue;
    const match = regra.corpo.match(/(?:^|;)\s*outline\s*:\s*([^;]+)/);
    if (!match) continue;
    const valor = resolverValor(match[1], variaveis);
    if (/^(0|none)\b/i.test(valor.trim())) continue;
    const corMatch = valor.match(/(#[0-9a-fA-F]{3,6}|rgba?\([^)]+\)|\bwhite\b)/i);
    if (!corMatch) continue;
    const cor = corMatch[1];
    const seletores = dividirSeletores(regra.seletor);
    const emFundoEscuro = seletores.every(
      (s) =>
        seletoresAreaEscura.has(s) ||
        (s === ".menu-principal .submenu :focus-visible" && /^#ffffff$/i.test(cor)),
    );
    if (emFundoEscuro) {
      assert.ok(
        razaoContraste(cor, "#0072bb", "#0072bb") >= 3,
        `${regra.arquivo} (${regra.seletor}): outline ${cor} com baixo contraste sobre fundo azul`,
      );
    } else {
      for (const fundo of ["#ffffff", "#eef4f6"]) {
        assert.ok(
          razaoContraste(cor, fundo, fundo) >= 3,
          `${regra.arquivo} (${regra.seletor}): outline ${cor} com baixo contraste sobre ${fundo}`,
        );
      }
    }
  }
});

test("foco visível preserva as sombras próprias de cartões e botões", () => {
  const todasRegras = ARQUIVOS_CSS.flatMap((arquivo) =>
    extrairRegras(lerCss(arquivo)).map((regra) => ({ arquivo, ...regra })),
  );

  const preservacoes = [
    { seletor: ".cartao-servico:focus-visible", trecho: /inset\s+0\s+-4px\s+0/ },
    { seletor: ".cartao-area:focus-visible", trecho: /inset\s+0\s+-4px\s+0/ },
    { seletor: ".cartao-documento:focus-visible", trecho: /0\s+7px\s+18px/ },
    { seletor: ".grade-formularios a:focus-visible", trecho: /inset\s+0\s+-4px\s+0/ },
    { seletor: ".botao-voltar-topo:focus-visible", trecho: /0\s+3px\s+10px/ },
    { seletor: ".grade-canais-contato .cartao-canal:focus-visible", trecho: /inset\s+0\s+-4px\s+0/ },
    { seletor: ".menu-painel nav button:focus-visible", trecho: /inset\s+4px\s+0\s+0/ },
    {
      seletor: '.grade-mes-escolar button[aria-pressed="true"]:focus-visible',
      trecho: /inset\s+0\s+0\s+0\s+1px\s+white/,
    },
    { seletor: ".ic-jogo:focus-within", trecho: /0\s+3px\s+9px/ },
    { seletor: ".atalhos-eventos a:focus-visible", trecho: /0\s+10px\s+24px/ },
    { seletor: ".cartao-reuniao:focus-visible", trecho: /0\s+9px\s+22px/ },
    { seletor: "a.partida-chave:focus-visible", trecho: /0\s+6px\s+15px/ },
    { seletor: ".pev-resumo button:focus-visible", trecho: /inset\s+4px\s+0\s+0/ },
  ];

  for (const { seletor, trecho } of preservacoes) {
    const regra = todasRegras.findLast((r) => dividirSeletores(r.seletor).includes(seletor));
    assert.ok(regra, `regra de preservação de sombra não encontrada: ${seletor}`);
    const sombra = regra.corpo.match(/(?:^|;)\s*box-shadow\s*:\s*([^;]+)/)?.[1] ?? "";
    assert.match(sombra, trecho, `${seletor} deve preservar sua sombra própria`);
  }
});

test("nenhuma regra remove outline sem indicador substituto de foco", () => {
  const todasRegras = [...ARQUIVOS_CSS, ...ARQUIVOS_CSS_COMPONENTES].flatMap((arquivo) =>
    extrairRegras(lerCss(arquivo)).map((regra) => ({ arquivo, ...regra })),
  );

  // reúne seletores que possuem indicador de foco substituto
  const seletoresComIndicador = [];
  for (const regra of todasRegras) {
    if (!/:focus/.test(regra.seletor)) continue;
    const temIndicador =
      /(?:^|;)\s*outline\s*:\s*(?!0\b|none\b)[^;]+/i.test(regra.corpo) ||
      (/(?:^|;)\s*border(-color|-bottom-color)?\s*:/i.test(regra.corpo) &&
        /(?:^|;)\s*box-shadow\s*:/i.test(regra.corpo));
    if (!temIndicador) continue;
    for (const sel of dividirSeletores(regra.seletor)) {
      seletoresComIndicador.push(sel);
    }
  }

  for (const regra of todasRegras) {
    if (!/(?:^|;)\s*outline\s*:\s*(0|none)\b/i.test(regra.corpo)) continue;
    for (const sel of dividirSeletores(regra.seletor)) {
      const base = sel.replace(/:(focus|focus-visible|focus-within)\b/g, "").trim();
      const temSubstituto = seletoresComIndicador.some((alvo) => {
        if (alvo === `${base}:focus` || alvo === `${base}:focus-visible`) return true;
        // cobre seletores com :is(...) como ".pev-filtros :is(input, select):focus"
        const prefixo = base.replace(/\s+(input|select|textarea)\b.*$/, "");
        if (
          prefixo !== base &&
          alvo.startsWith(prefixo) &&
          /:focus(-visible|-within)?$/.test(alvo)
        ) {
          return true;
        }
        return false;
      });
      assert.ok(
        temSubstituto,
        `${regra.arquivo}: "${sel}" remove outline sem indicador substituto`,
      );
    }
  }
});

test("campos de formulário usam bordas com contraste mínimo de 3:1", () => {
  const variaveis = extrairVariaveisRoot(lerCss("app/estilos/base.css"));
  const todasRegras = ARQUIVOS_CSS.flatMap((arquivo) =>
    extrairRegras(lerCss(arquivo)).map((regra) => ({ arquivo, ...regra })),
  );

  for (const regra of todasRegras) {
    const seletores = dividirSeletores(regra.seletor);
    const ehCampo = seletores.some(
      (s) =>
        /\b(input|select|textarea)\b/.test(s) &&
        !/:focus|:disabled|:hover/.test(s) &&
        !/\.alto-contraste\b/.test(s),
    );
    if (!ehCampo) continue;

    const bordaMatch = regra.corpo.match(/(?:^|;)\s*border(?:-[a-z]+)?\s*:\s*([^;]+)/i);
    if (!bordaMatch) continue;
    const valor = resolverValor(bordaMatch[1], variaveis);
    if (/^(0|none)\b/i.test(valor.trim())) continue;
    const corMatch = valor.match(/(#[0-9a-fA-F]{3,6}|rgba?\([^)]+\))/i);
    if (!corMatch) continue;

    for (const fundo of ["#ffffff", "#eef4f6"]) {
      assert.ok(
        razaoContraste(corMatch[1], fundo, fundo) >= 3,
        `${regra.arquivo} (${regra.seletor}): borda ${corMatch[1]} abaixo de 3:1 sobre ${fundo}`,
      );
    }
  }
});
