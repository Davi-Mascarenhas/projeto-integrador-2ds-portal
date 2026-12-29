import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import { anoVigente } from "../tests/apoio/relogio.mjs";

// guarda o endereço usado pelos testes
const testarStart = process.argv.includes("--start");
const portaTeste = process.env.GECEP_TEST_PORT || (testarStart ? "4173" : "5173");
const endereco = `http://127.0.0.1:${portaTeste}`;
// usa uma cópia pequena e descartável sem os dados nem as senhas do site
const pasta = await mkdtemp(join(tmpdir(), "gecep-teste-"));
const loginTeste = "gestaoteste";
const senhaTeste = randomBytes(24).toString("hex");
// a carga inicial do mapa é de 2026 e precisa ser conferida naquele ano
const instanteDoMapa =
  anoVigente() === 2026 ? new Date().toISOString() : "2026-12-28T12:00:00-03:00";
try {
  const itens = [
    "app",
    "db",
    "drizzle",
    "public",
    "scripts",
    "worker",
    "package.json",
    "vite.config.ts",
    "next.config.ts",
    "postcss.config.mjs",
    "tsconfig.json",
    "wrangler.jsonc",
  ];
  if (testarStart) itens.push("dist", ".wrangler/deploy/config.json");
  for (const item of itens) await cp(item, join(pasta, item), { recursive: true });
  await prepararRelogio();
  await symlink(resolve("node_modules"), join(pasta, "node_modules"), "junction");
  await writeFile(
    join(pasta, ".dev.vars"),
    [
      `ADMIN_LOGIN=${loginTeste}`,
      `ADMIN_PASSWORD=${senhaTeste}`,
      `SESSION_SECRET=${randomBytes(32).toString("hex")}`,
    ].join("\n"),
    { mode: 0o600 },
  );
} catch (erro) {
  await rm(pasta, { recursive: true, force: true });
  throw erro;
}

// inicia o servidor local
const servidor = spawn(
  process.execPath,
  [
    "scripts/comando-local.mjs",
    testarStart ? "start" : "vite",
    "--port",
    portaTeste,
    "--strictPort",
  ],
  {
    cwd: pasta,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  },
);

// guarda as mensagens do servidor
let registro = "";
// recebe as mensagens normais do servidor
servidor.stdout.on("data", (parte) => {
  registro += parte.toString();
});
// recebe as mensagens de erro do servidor
servidor.stderr.on("data", (parte) => {
  registro += parte.toString();
});

// executa a sequência completa de testes
try {
  // espera o servidor ficar disponível
  await esperarServidor();

  // verifica a tela inicial
  const inicio = await fetch(`${endereco}/`);
  assert.equal(inicio.status, 200);
  assert.match(await inicio.text(), /GECEP/);

  // no servidor de desenvolvimento, arquivos sensíveis e externos nunca podem sair por /@fs/
  if (!testarStart) await testarProtecaoFsLocal();

  // verifica a tela de entrada
  const login = await fetch(`${endereco}/login`);
  assert.equal(login.status, 200);
  await login.text();

  // verifica a proteção do painel
  const painelSemLogin = await fetch(`${endereco}/painel`, { redirect: "manual" });
  assert.ok([302, 303, 307, 308].includes(painelSemLogin.status));
  assert.match(painelSemLogin.headers.get("location") ?? "", /\/login/);

  // verifica o conteúdo público
  const conteudoPublico = await fetch(`${endereco}/api/conteudo?tipo=noticias`);
  assert.equal(conteudoPublico.status, 200);
  const dadosPublicos = await conteudoPublico.json();
  assert.ok(Array.isArray(dadosPublicos.itens));

  // verifica a proteção do conteúdo privado
  const protegido = await fetch(`${endereco}/api/conteudo?tipo=noticias&todos=1`);
  assert.equal(protegido.status, 401);

  // verifica o mapa antes da entrada
  await testarMapaPublicoSemLogin();
  await acertarServidor(new Date().toISOString());

  // verifica as novas áreas públicas e suas proteções antes da entrada
  await testarSistemaEventosSemLogin();

  // entra no painel com a senha temporária
  const senha = senhaTeste;
  const formulario = new URLSearchParams({
    login: loginTeste,
    senha,
    geral: "1",
    returnTo: "/painel",
  });
  const respostaLogin = await fetch(`${endereco}/api/login`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: formulario,
  });
  assert.equal(respostaLogin.status, 303);
  // separa o cookie recebido pelo login
  const cookie = (respostaLogin.headers.get("set-cookie") ?? "").split(";")[0];
  assert.match(cookie, /^gecep_sessao=/);

  // verifica o painel após a entrada
  const painelComLogin = await fetch(`${endereco}/painel`, { headers: { cookie } });
  assert.equal(painelComLogin.status, 200);
  assert.match(await painelComLogin.text(), /Mensagens recebidas/);

  // executa os testes das áreas privadas
  await testarJsonInvalido(cookie);
  await testarDatasEPeriodos(cookie);
  await testarMapa(cookie);
  await testarSistemaEventos(cookie);
  await testarTrocasComFolgas(cookie);
  await testarAvancoComRodadaImpar(cookie);
  await testarLimiteSeries(cookie);
  await testarAtualizacaoPublicada(cookie);
  await testarConteudo(cookie);
  await testarGestaoNoticias(cookie);
  await testarPublicacoes2027(cookie);
  await testarMensagens(cookie);
  await testarArquivos(cookie);
  await testarBiblioteca(cookie);
  await testarLimitesNavegador(cookie, senha);
  await testarViradaDoAno(cookie);

  console.log("Servidor local, banco, login, mapa, eventos, painel, CRUD e arquivos: OK");
} catch (erro) {
  // mostra o registro quando algum teste falha
  console.error(registro);
  throw erro;
} finally {
  // encerra o servidor mesmo após uma falha
  await encerrarServidor();
  await rm(pasta, { recursive: true, force: true });
}

// troca a entrada só na cópia descartável para o servidor aceitar outra data
async function prepararRelogio() {
  const entrada = join(pasta, testarStart ? "dist/server/index.js" : "worker/index.ts");
  const original = testarStart ? "portal-original.js" : "portal-original.ts";
  await rename(entrada, join(entrada, "..", original));
  await cp("tests/apoio/relogio.mjs", join(entrada, "../relogio.mjs"));
  await writeFile(
    entrada,
    `import { acertarRelogio } from "./relogio.mjs";
import portal from "./${original}";
let acertado = false;
export default {
  fetch(request, env, ctx) {
    // a hospedagem só informa a hora depois que chega um pedido
    if (!acertado) acertarRelogio("${instanteDoMapa}");
    acertado = true;
    const url = new URL(request.url);
    if (url.pathname !== "/relogio-de-teste") return portal.fetch(request, env, ctx);
    acertarRelogio(url.searchParams.get("agora"));
    return new Response(new Date().toISOString());
  },
};
`,
  );
}

// garante que /@fs/ recuse arquivos sensíveis do projeto e arquivos externos
async function testarProtecaoFsLocal() {
  const pastaExterna = await mkdtemp(join(tmpdir(), "gecep-fs-externo-"));
  const arquivoExterno = join(pastaExterna, "fora.txt");
  try {
    await mkdir(join(pasta, ".wrangler"), { recursive: true });
    await writeFile(join(pasta, ".wrangler/teste-privado.txt"), "privado-wrangler\n");
    await mkdir(join(pasta, "copias"), { recursive: true });
    await writeFile(join(pasta, "copias/teste-copia.sql"), "SELECT 1;\n");
    await writeFile(arquivoExterno, "segredo-externo\n");

    const caminhos = [
      join(pasta, ".dev.vars"),
      join(pasta, ".wrangler/teste-privado.txt"),
      join(pasta, "copias/teste-copia.sql"),
      arquivoExterno,
    ];
    for (const caminho of caminhos) {
      const urlFs = `/@fs/${caminho.replace(/\\/g, "/").replace(/^\/+/, "")}`;
      const resposta = await fetch(`${endereco}${urlFs}`);
      const corpo = await resposta.text();
      assert.equal(resposta.status, 403, `${urlFs} deveria responder 403`);
      assert.doesNotMatch(corpo, new RegExp(`${senhaTeste}|privado-wrangler|SELECT 1|segredo-externo`));
    }
  } finally {
    await rm(pastaExterna, { recursive: true, force: true });
  }
}

// muda a data vista pelo servidor sem mexer no relógio do computador
async function acertarServidor(instanteISO) {
  const resposta = await fetch(
    `${endereco}/relogio-de-teste?agora=${encodeURIComponent(instanteISO)}`,
  );
  assert.equal(resposta.status, 200);
  const diferenca = Date.parse(await resposta.text()) - Date.parse(instanteISO);
  assert.ok(Math.abs(diferenca) < 5000, "O servidor não aceitou a data do teste.");
}

// confere a troca do ano no horário do paraná com o servidor e o banco reais
async function testarViradaDoAno(cookie) {
  const ano = anoVigente();
  const nome = `Turma da virada ${Date.now()}`;
  const { item } = await requisicaoMapa(
    cookie,
    "POST",
    {
      entidade: "turmas",
      dados: { nome, ano, turno: "manha", tipo: "aula_regular", ativo: true, publicado: true },
    },
    201,
  );
  const publicada = async (chave) =>
    (await obterMapaPublico(chave)).turmas.some((turma) => turma.id === item.id);
  const { item: movimento } = await requisicaoDominio(
    cookie,
    "/api/conteudo",
    "POST",
    {
      tipo: "movimentos",
      dados: {
        data: `${ano}-01-02`,
        tipo: "entrada",
        descricao: "Lançamento da virada",
        categoria: "Teste",
        valor: 10,
        comprovanteUrl: "",
      },
    },
    201,
  );
  const consulta = "/api/conteudo?tipo=movimentos";
  const abreNaConsulta = async (filtro = "") =>
    (await requisicaoPublica(consulta + filtro)).itens.some(({ id }) => id === movimento.id);

  await acertarServidor(`${ano}-12-31T23:59:00-03:00`);
  assert.equal(await publicada("antes da virada"), true);
  assert.equal(await abreNaConsulta(), true);
  await acertarServidor(`${ano + 1}-01-01T00:01:00-03:00`);
  assert.equal(await publicada("depois da virada"), false);
  // o exercício encerrado sai da abertura e continua aberto pelo ano
  assert.equal(await abreNaConsulta(), false);
  assert.equal(await abreNaConsulta(`&ano=${ano}`), true);
  console.log(`Virada de ${ano} para ${ano + 1} no horário do Paraná: OK`);
}

// testa os bloqueios reais das apis sem esperar os prazos no relógio
async function testarLimitesNavegador(cookieAdministrador, senha) {
  const inicio = await fetch(`${endereco}/api/limites?acao=mensagens`);
  assert.equal(inicio.status, 200);
  const navegador = inicio.headers
    .getSetCookie()
    .find((item) => item.startsWith("gecep_navegador="))
    ?.split(";")[0];
  assert.ok(navegador);
  assert.equal(inicio.headers.get("cache-control"), "no-store");
  const ids = [];
  try {
    // confirma o anonimato mesmo quando alguém envia dados pessoais diretamente à api
    for (let indice = 0; indice < 3; indice += 1) {
      const resposta = await fetch(`${endereco}/api/mensagens`, {
        method: "POST",
        headers: { cookie: navegador, "content-type": "application/json" },
        body: JSON.stringify({
          anonimo: true,
          nome: "Não guardar",
          turma: "Não guardar",
          contato: "Não guardar",
          tipoContato: "email",
          assunto: "Teste",
          titulo: `Limite temporário ${indice}`,
          mensagem: "Mensagem temporária para verificar o limite por navegador.",
        }),
      });
      assert.equal(resposta.status, 201);
      const dados = await resposta.json();
      ids.push(Number(dados.protocolo.split("-").at(-1)));
    }
    const bloqueada = await fetch(`${endereco}/api/mensagens`, {
      method: "POST",
      headers: { cookie: navegador, "content-type": "application/json" },
      body: JSON.stringify({
        anonimo: true,
        assunto: "Teste",
        titulo: "Não deve salvar",
        mensagem: "Esta quarta mensagem deve ser bloqueada pelo servidor.",
      }),
    });
    assert.equal(bloqueada.status, 429);
    assert.ok(Number(bloqueada.headers.get("retry-after")) > 0);
    const recarregada = await fetch(`${endereco}/api/limites?acao=mensagens`, {
      headers: { cookie: navegador },
    });
    assert.equal((await recarregada.json()).limite.bloqueado, true);
  } finally {
    // arquiva as mensagens de teste sem permitir apagar o histórico
    for (const id of ids)
      await requisicaoDominio(cookieAdministrador, "/api/mensagens", "PUT", {
        id,
        status: "arquivada",
      });
  }

  // verifica o primeiro bloqueio e impede até uma senha correta durante a espera
  const preparoLogin = await fetch(`${endereco}/api/limites?acao=login`);
  const navegadorLogin = preparoLogin.headers
    .getSetCookie()
    .find((item) => item.startsWith("gecep_navegador="))
    ?.split(";")[0];
  assert.ok(navegadorLogin);
  for (let indice = 0; indice < 5; indice += 1) {
    const resposta = await fetch(`${endereco}/api/login`, {
      method: "POST",
      redirect: "manual",
      headers: { cookie: navegadorLogin },
      body: new URLSearchParams({
        login: loginTeste,
        senha: `${senha}-incorreta`,
        geral: "1",
        returnTo: "/painel",
      }),
    });
    assert.equal(resposta.status, 303);
    assert.match(resposta.headers.get("location"), indice < 4 ? /erro=1/ : /erro=limite/);
  }
  const bloqueioLogin = await fetch(`${endereco}/api/login`, {
    method: "POST",
    redirect: "manual",
    headers: { cookie: navegadorLogin },
    body: new URLSearchParams({
      login: loginTeste,
      senha,
      geral: "1",
      returnTo: "/painel",
    }),
  });
  assert.match(bloqueioLogin.headers.get("location"), /erro=limite/);
  assert.ok(!bloqueioLogin.headers.getSetCookie().some((item) => item.startsWith("gecep_sessao=")));
}

// devolve as últimas linhas úteis do registro sem expor senhas ou segredos
function resumirRegistro(texto) {
  const limpas = stripVTControlCharacters(texto)
    .replace(/\r/g, "")
    .split("\n")
    .map((linha) => linha.trimEnd())
    .filter(Boolean)
    .slice(-12)
    .map((linha) =>
      linha
        .replace(
          /\b(ADMIN_PASSWORD|SESSION_SECRET|gecep_sessao|cookie|authorization)\s*[:=]\s*[^\s;]+/gi,
          "$1=[oculto]",
        )
        .replaceAll(senhaTeste, "[oculto]"),
    );
  return limpas.length ? limpas.join("\n") : "(sem saída do servidor)";
}

// espera o servidor responder
async function esperarServidor() {
  const prazoFinal = Date.now() + 60_000;
  let ultimoMotivo = "o endereço local ainda não apareceu";
  // tenta acessar o servidor dentro do prazo total sem atrasar máquinas rápidas
  while (Date.now() < prazoFinal) {
    // encerra imediatamente quando o processo já falhou
    if (servidor.exitCode !== null) {
      throw new Error(
        `O servidor foi encerrado antes de iniciar (código ${servidor.exitCode}).\nÚltimas linhas do registro:\n${resumirRegistro(registro)}`,
      );
    }
    // espera a porta do nosso processo para nunca usar outro site que já esteja aberto
    if (!stripVTControlCharacters(registro).includes("Local:")) {
      await new Promise((resolver) => setTimeout(resolver, 250));
      continue;
    }
    const restante = prazoFinal - Date.now();
    if (restante <= 0) break;
    try {
      const resposta = await fetch(`${endereco}/`, {
        signal: AbortSignal.timeout(Math.min(10_000, restante)),
      });
      if (resposta.ok) return;
      ultimoMotivo = `HTTP ${resposta.status}`;
    } catch (erro) {
      ultimoMotivo = erro instanceof Error ? erro.message : String(erro);
    }
    if (servidor.exitCode !== null) {
      throw new Error(
        `O servidor foi encerrado antes de iniciar (código ${servidor.exitCode}).\nÚltimas linhas do registro:\n${resumirRegistro(registro)}`,
      );
    }
    // cria um pequeno intervalo entre tentativas
    await new Promise((resolver) => setTimeout(resolver, 250));
  }
  throw new Error(
    `O servidor local não respondeu dentro do tempo esperado (${ultimoMotivo}).\nÚltimas linhas do registro:\n${resumirRegistro(registro)}`,
  );
}

// encerra o servidor iniciado pelo teste
async function encerrarServidor() {
  // ignora quando o servidor já terminou
  if (servidor.exitCode !== null) return;
  servidor.kill("SIGTERM");
  // espera o encerramento ou o limite de tempo
  await Promise.race([
    new Promise((resolver) => servidor.once("exit", resolver)),
    new Promise((resolver) => setTimeout(resolver, 3000)),
  ]);
}

// testa os dados públicos e as proteções do mapa
async function testarMapaPublicoSemLogin() {
  // verifica a página pública do mapa
  const pagina = await fetch(`${endereco}/mapa-do-colegio`);
  assert.equal(pagina.status, 200);
  const html = await pagina.text();
  assert.match(html, /Mapa do Colégio/);
  // as turmas e as salas já chegam com a página
  assert.match(html, /Preencha os três campos/);
  assert.match(html, /nome\\?":\\?"3J\\?"/);
  assert.doesNotMatch(html, /Carregando informações do colégio/);

  // verifica a primeira leitura dos dados
  const respostaPublica = await fetch(`${endereco}/api/mapa`);
  assert.equal(respostaPublica.status, 200);
  const dados = await respostaPublica.json();
  assert.ok(dados.locais.length >= 67);
  assert.ok(dados.turmas.length >= 100);
  assert.ok(dados.ensalamentos.length >= 112);
  assert.ok(dados.categorias.some((item) => item.slug === "aula_regular"));
  assert.ok(dados.locais.every((item) => !("chaveImportacao" in item)));

  // verifica se uma nova leitura não repete os dados
  const segundaLeitura = await fetch(`${endereco}/api/mapa?teste=idempotencia`);
  assert.equal(segundaLeitura.status, 200);
  const dadosRepetidos = await segundaLeitura.json();
  assert.equal(dadosRepetidos.locais.length, dados.locais.length);
  assert.equal(dadosRepetidos.turmas.length, dados.turmas.length);
  assert.equal(dadosRepetidos.ensalamentos.length, dados.ensalamentos.length);

  // verifica a sala de uma turma conhecida
  const turma3J = dados.turmas.find((item) => item.nome === "3J" && item.turno === "manha");
  assert.ok(turma3J);
  const ensalamento3J = dados.ensalamentos.find((item) => item.turmaAtividadeId === turma3J.id);
  const local3J = dados.locais.find((item) => item.id === ensalamento3J?.localId);
  assert.equal(local3J?.numero, "216");

  // verifica a busca por turma
  const buscaTurma = await fetch(
    `${endereco}/api/mapa?busca=${encodeURIComponent("3º J")}&turno=manha&tipo=aula_regular`,
  );
  assert.equal(buscaTurma.status, 200);
  const resultadoTurma = await buscaTurma.json();
  assert.ok(resultadoTurma.turmas.some((item) => item.nome === "3J"));

  // verifica a classificação das turmas
  const nomesTurmasEmOutro = [
    ...new Set(dados.turmas.filter((item) => item.tipo === "outro").map((item) => item.nome)),
  ];
  assert.deepEqual(nomesTurmasEmOutro, ["Reforço"]);
  assert.ok(dados.turmas.some((item) => item.nome === "2PD" && item.tipo === "aula_regular"));
  assert.ok(dados.turmas.some((item) => item.nome === "CURCEP" && item.tipo === "aula_regular"));

  // verifica a busca por sala
  const buscaSala = await fetch(`${endereco}/api/mapa?busca=${encodeURIComponent("Sala 214")}`);
  assert.equal(buscaSala.status, 200);
  const resultadoSala = await buscaSala.json();
  assert.ok(resultadoSala.locais.some((item) => item.numero === "214"));

  // verifica a busca por locais especiais
  for (const pesquisa of [
    { termo: "Laboratório", nome: /Laboratório/i },
    { termo: "DANCEP", nome: /DANCEP/i },
    { termo: "Coro", nome: /Coro/i },
    { termo: "SRM - DI", nome: /SRM\s*-\s*DI/i },
  ]) {
    const resposta = await fetch(
      `${endereco}/api/mapa?busca=${encodeURIComponent(pesquisa.termo)}`,
    );
    assert.equal(resposta.status, 200);
    const resultado = await resposta.json();
    assert.ok(
      resultado.locais.some((item) => pesquisa.nome.test(item.nome)),
      `${pesquisa.termo} deve encontrar um local publicado`,
    );
  }

  // verifica a busca pela atividade de reforço
  const buscaReforco = await fetch(
    `${endereco}/api/mapa?busca=${encodeURIComponent("Reforço")}&tipo=outro`,
  );
  assert.equal(buscaReforco.status, 200);
  assert.ok((await buscaReforco.json()).turmas.some((item) => item.nome === "Reforço"));

  // verifica filtros usados ao mesmo tempo
  const filtroCombinado = await fetch(`${endereco}/api/mapa?turno=manha&tipo=idiomas`);
  assert.equal(filtroCombinado.status, 200);
  const resultadoCombinado = await filtroCombinado.json();
  assert.deepEqual(resultadoCombinado.locais.map((item) => item.numero).sort(), ["113B", "213B"]);
  assert.ok(
    resultadoCombinado.ensalamentos.every(
      (item) => item.turno === "manha" && item.tipo === "idiomas",
    ),
  );

  // rejeita um turno que não existe
  const turnoInvalido = await fetch(`${endereco}/api/mapa?turno=inexistente`);
  assert.equal(turnoInvalido.status, 400);

  // protege a lista administrativa
  const listaProtegida = await fetch(`${endereco}/api/mapa?todos=1`);
  assert.equal(listaProtegida.status, 401);
  const escritaProtegida = await fetch(`${endereco}/api/mapa`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      entidade: "locais",
      dados: { nome: "Não deve ser criado", tipo: "outro" },
    }),
  });
  assert.equal(escritaProtegida.status, 401);
}

// testa as páginas públicas e a proteção uniforme do domínio de eventos
async function testarSistemaEventosSemLogin() {
  for (const area of ["internos", "interclasses", "reunioes"]) {
    for (const identificador of ["teste-nao-existe-404", "999999999"]) {
      const resposta = await fetch(`${endereco}/eventos/${area}/${identificador}`);
      assert.equal(resposta.status, 404, `Detalhe ausente em ${area} deve responder 404.`);
      await resposta.text();
    }
  }
  // todas as entradas principais devem abrir sem sessão
  for (const rota of [
    "/eventos",
    "/eventos/internos",
    "/eventos/interclasses",
    "/eventos/reunioes",
    "/representantes",
    "/calendario",
  ]) {
    const resposta = await fetch(`${endereco}${rota}`);
    assert.equal(resposta.status, 200, `A rota pública ${rota} deve responder.`);
    await resposta.text();
  }

  // as páginas especializadas mostram as publicações antes do arquivo de filtros
  for (const [rota, titulos] of [
    [
      "/eventos/internos",
      ["Acontecendo agora", "Próximos eventos", "Eventos recentes", "Procurar outro evento"],
    ],
    [
      "/eventos/interclasses",
      [
        "Interclasses acontecendo agora",
        "Últimos resultados",
        "Campeonatos encerrados",
        "Procurar campeonato",
      ],
    ],
    [
      "/eventos/reunioes",
      [
        "Últimas reuniões",
        "Próximas reuniões",
        "Reuniões internas do GECEP",
        "Procurar reunião ou ata",
      ],
    ],
  ]) {
    const pagina = await fetch(`${endereco}${rota}`);
    const html = await pagina.text();
    for (const titulo of titulos)
      assert.match(html, new RegExp(titulo), `${rota} deve apresentar ${titulo}.`);
  }

  // links de "ver todos" mantêm o arquivo aberto e expõem os filtros correspondentes
  for (const [rota, filtro] of [
    ["/eventos/internos?situacao=encerrado", "Público destinado"],
    ["/eventos/interclasses?situacao=encerrado", "Buscar campeonato"],
    ["/eventos/reunioes?tipo=interna_gecep", "Buscar reunião"],
  ]) {
    const pagina = await fetch(`${endereco}${rota}`);
    const html = await pagina.text();
    assert.match(html, /aria-expanded="true"/);
    assert.match(html, new RegExp(filtro));
  }

  // as coleções públicas devem responder no mesmo formato paginado
  for (const api of ["/api/eventos", "/api/interclasses", "/api/reunioes", "/api/representantes"]) {
    const respostaPublica = await fetch(`${endereco}${api}`);
    assert.equal(respostaPublica.status, 200, `A leitura pública de ${api} deve responder.`);
    const lista = await respostaPublica.json();
    assert.ok(Array.isArray(lista.itens));
    assert.equal(typeof lista.paginacao?.total, "number");

    // a inclusão de rascunhos e dados internos exige autenticação
    const respostaAdministrativa = await fetch(`${endereco}${api}?todos=1`);
    assert.equal(respostaAdministrativa.status, 401, `${api}?todos=1 deve ser protegido.`);

    // todos os verbos de escrita devem ser bloqueados antes da validação do corpo
    for (const method of ["POST", "PUT", "DELETE"]) {
      const complemento = method === "DELETE" ? "?id=1" : "";
      const respostaEscrita = await fetch(`${endereco}${api}${complemento}`, {
        method,
        ...(method === "DELETE"
          ? {}
          : {
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ dados: {} }),
            }),
      });
      assert.equal(respostaEscrita.status, 401, `${method} ${api} deve exigir uma sessão.`);
    }
  }

  // a central tem um contrato público fechado e também não expõe campos privados
  const respostaCentral = await fetch(`${endereco}/api/eventos?central=1`);
  assert.equal(respostaCentral.status, 200);
  const central = await respostaCentral.json();
  assert.deepEqual(Object.keys(central).sort(), [
    "acontecendoAgora",
    "interclassesEmAndamento",
    "proximosEventos",
    "proximosJogos",
    "reunioesRecentes",
  ]);
  assert.ok(Object.values(central).every(Array.isArray));
  afirmarSemCamposPrivados(central);
}

// testa o fluxo http integrado de eventos, interclasses, reuniões e representantes
async function testarSistemaEventos(cookie) {
  const sufixo = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1_000_000)}`;
  const criados = {
    representante: 0,
    evento: 0,
    campeonato: 0,
    reuniao: 0,
    reuniaoInterna: 0,
    fases: [],
    participantes: [],
    itensReuniao: [],
    votacoes: [],
    presencas: [],
  };

  try {
    // cadastra uma turma do ano vigente para o vínculo valer em qualquer data
    await requisicaoMapa(
      cookie,
      "POST",
      {
        entidade: "turmas",
        dados: {
          nome: "3Z",
          ano: anoVigente(),
          nivelEnsino: "medio",
          serie: "3",
          turma: "Z",
          turno: "manha",
          tipo: "aula_regular",
          ativo: true,
          publicado: true,
        },
      },
      201,
    );

    // cadastra um representante que aparece no portal durante o mandato
    const nomeRepresentante = `Representante HTTP ${sufixo}`;
    const nomeExibicao = `Representante ${sufixo}`;
    const respostaRepresentante = await requisicaoDominio(
      cookie,
      "/api/representantes",
      "POST",
      {
        dados: {
          nome: nomeRepresentante,
          nomeExibicao,
          nivelEnsino: "Ensino Médio",
          serie: "3ª série",
          turma: "3º Z",
          turno: "manha",
          funcao: "titular",
          inicioMandato: "2000-01-01",
          fimMandato: "2199-12-31",
          observacaoPublica: "Representante criado pelo teste HTTP local.",
          observacaoInterna: `não publicar representante ${sufixo}`,
          ativo: true,
        },
      },
      201,
    );
    criados.representante = respostaRepresentante.item.id;

    // encontra a turma mesmo sem espaço e com o símbolo ordinal
    assert.equal(respostaRepresentante.item.publicado, true);
    const buscaTurma = await requisicaoPublica(
      `/api/representantes?busca=${encodeURIComponent("3ºZ")}&limite=100&teste=${sufixo}`,
    );
    const representantePublico = buscaTurma.itens.find((item) => item.id === criados.representante);
    assert.ok(representantePublico, "A busca normalizada por 3ºZ deve encontrar 3º Z.");
    assert.equal(representantePublico.turma, "3Z");
    afirmarSemCamposPrivados(representantePublico);

    // arquiva o representante e impede que ele continue visível ao público
    const arquivamentoRepresentante = await requisicaoDominio(
      cookie,
      `/api/representantes?id=${criados.representante}`,
      "DELETE",
    );
    assert.equal(arquivamentoRepresentante.arquivado, true);
    const representanteArquivado = (
      await requisicaoDominio(cookie, `/api/representantes/${criados.representante}?todos=1`)
    ).item;
    assert.equal(representanteArquivado.ativo, false);
    assert.equal(representanteArquivado.publicado, false);
    assert.ok(representanteArquivado.arquivadoEm);
    await requisicaoPublica(
      `/api/representantes/${criados.representante}?teste=arquivado-${sufixo}`,
      404,
    );

    // a reativação limpa o arquivamento e volta a mostrar o mandato vigente
    const representanteReativado = (
      await requisicaoDominio(cookie, "/api/representantes", "PUT", {
        id: criados.representante,
        dados: { ativo: true },
      })
    ).item;
    assert.equal(representanteReativado.ativo, true);
    assert.equal(representanteReativado.publicado, true);
    assert.equal(representanteReativado.arquivadoEm, null);
    const detalheRepresentanteReativado = await requisicaoPublica(
      `/api/representantes/${criados.representante}?teste=reativado-${sufixo}`,
    );
    assert.equal(detalheRepresentanteReativado.item.id, criados.representante);
    afirmarSemCamposPrivados(detalheRepresentanteReativado);

    // cria um evento interno com conteúdo público e uma observação estritamente privada
    const respostaEvento = await requisicaoDominio(
      cookie,
      "/api/eventos",
      "POST",
      {
        dados: {
          titulo: `Evento HTTP ${sufixo}`,
          subtitulo: "Integração local",
          descricaoCurta: "Evento temporário do teste local.",
          descricao: "Conteúdo público do evento temporário.",
          categoria: "Teste",
          dataInicial: "2099-10-20",
          dataFinal: "2099-10-20",
          horarioInicial: "09:00",
          horarioFinal: "10:30",
          local: "Auditório",
          turno: "manha",
          publicoDestinado: "Comunidade escolar",
          situacao: "proximo",
          observacoesPublicas: "Observação pública do teste.",
          observacoesInternas: `não publicar evento ${sufixo}`,
          publicado: false,
          ativo: true,
        },
      },
      201,
    );
    criados.evento = respostaEvento.item.id;
    const slugEvento = respostaEvento.item.slug;
    await requisicaoPublica(`/api/eventos/${slugEvento}`, 404);
    assert.equal((await fetch(`${endereco}/eventos/internos/${slugEvento}`)).status, 404);

    // publica o evento e confirma o dto e a página de detalhe públicos
    await requisicaoDominio(cookie, "/api/eventos", "PUT", {
      id: criados.evento,
      dados: { publicado: true },
    });
    const eventoPublico = (await requisicaoPublica(`/api/eventos/${slugEvento}?teste=${sufixo}`))
      .item;
    assert.equal(eventoPublico.id, criados.evento);
    assert.equal(eventoPublico.observacoesPublicas, "Observação pública do teste.");
    afirmarSemCamposPrivados(eventoPublico);
    assert.equal((await fetch(`${endereco}/eventos/internos/${slugEvento}`)).status, 200);

    // cria quatro equipes junto do campeonato e mantém a chave como rascunho
    const equipes = ["A", "B", "C", "D"].map((letra, indice) => ({
      nome: `1${letra}`,
      nomeExibicao: `Equipe ${letra}`,
      posicaoInicial: indice + 1,
      ativo: true,
    }));
    const respostaCampeonato = await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "POST",
      {
        dados: {
          nome: `Interclasse HTTP ${sufixo}`,
          edicao: "Teste local",
          ano: 2099,
          modalidade: "Futsal",
          categoria: "Misto",
          turno: "tarde",
          descricao: "Campeonato temporário do teste HTTP.",
          premiacao: "1º lugar: troféu e medalhas\n2º lugar: medalhas",
          regulamento: "Mata-mata com quatro equipes.",
          formato: "mata_mata",
          situacao: "em_andamento",
          dataInicial: "2099-09-01",
          dataFinal: "2099-09-30",
          observacoesInternas: `não publicar campeonato ${sufixo}`,
          chavePublicada: false,
          publicado: false,
          ativo: true,
          participantes: equipes.slice(0, 2),
        },
      },
      201,
    );
    criados.campeonato = respostaCampeonato.item.id;
    const slugCampeonato = respostaCampeonato.item.slug;
    await requisicaoPublica(`/api/interclasses/${slugCampeonato}`, 404);
    assert.equal((await fetch(`${endereco}/eventos/interclasses/${slugCampeonato}`)).status, 404);

    // o cadastro em lote rejeita duplicatas sem adicionar parte do lote
    await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "POST",
      {
        acao: "adicionar_turmas",
        id: criados.campeonato,
        turmas: [equipes[2], equipes[2]],
      },
      400,
    );
    const lote = await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "POST",
      {
        acao: "adicionar_turmas",
        id: criados.campeonato,
        turmas: equipes.slice(2),
      },
      201,
    );
    assert.equal(lote.participantes.length, 4);
    assert.equal(lote.item.premiacao, "1º lugar: troféu e medalhas\n2º lugar: medalhas");

    // a geração automática deve produzir duas semifinais e uma final
    let chave = await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "gerar_chave",
      id: criados.campeonato,
    });
    assert.equal(chave.participantes.length, 4);
    assert.equal(chave.fases.length, 2);
    assert.equal(chave.partidas.length, 3);
    criados.fases = chave.fases.map((item) => item.id);
    criados.participantes = chave.participantes.map((item) => item.id);

    const iniciais = chave.partidas.filter((item) => item.faseId === chave.fases[0].id);
    const turmaOriginal = iniciais[0].participanteAId;
    const turmaDestino = iniciais[1].participanteBId;
    const troca = {
      acao: "trocar_turmas",
      id: criados.campeonato,
      origem: { partidaId: iniciais[0].id, posicao: "a" },
      destino: { partidaId: iniciais[1].id, posicao: "b" },
    };
    chave = await requisicaoDominio(cookie, "/api/interclasses", "PUT", troca);
    assert.equal(
      chave.partidas.find((item) => item.id === iniciais[0].id).participanteAId,
      turmaDestino,
    );
    assert.equal(
      chave.partidas.find((item) => item.id === iniciais[1].id).participanteBId,
      turmaOriginal,
    );
    await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "PUT",
      {
        ...troca,
        destino: { partidaId: chave.partidas.at(-1).id, posicao: "a" },
      },
      400,
    );

    const semifinal = chave.partidas.find(
      (item) => item.participanteAId && item.participanteBId && item.proximaPartidaId,
    );
    assert.ok(semifinal, "A chave de quatro equipes deve conter uma semifinal ligada à final.");
    const participanteInvalido = chave.participantes.find(
      (item) => item.id !== semifinal.participanteAId && item.id !== semifinal.participanteBId,
    );
    assert.ok(participanteInvalido);

    // rejeita um vencedor que não participou da partida
    const vencedorInvalido = await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "PUT",
      {
        acao: "registrar_resultado",
        partidaId: semifinal.id,
        dados: {
          vencedorId: participanteInvalido.id,
          situacao: "wo",
          formaVitoria: "wo",
          placarPublicado: true,
        },
      },
      400,
    );
    assert.match(vencedorInvalido.erro ?? "", /vencedor|partida|particip/i);

    // registra w.o. válido e confirma o avanço automático para a final
    const resultadoWo = await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "registrar_resultado",
      partidaId: semifinal.id,
      dados: {
        vencedorId: semifinal.participanteAId,
        situacao: "wo",
        formaVitoria: "wo",
        placarA: null,
        placarB: null,
        placarPublicado: true,
      },
    });
    assert.equal(resultadoWo.item.situacao, "wo");
    assert.equal(resultadoWo.item.vencedorId, semifinal.participanteAId);
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", troca, 409);
    const chaveComAvanco = await requisicaoDominio(
      cookie,
      `/api/interclasses/${criados.campeonato}?todos=1`,
    );
    const partidaSeguinte = chaveComAvanco.partidas.find(
      (item) => item.id === semifinal.proximaPartidaId,
    );
    assert.ok(partidaSeguinte);
    const campoAvanco = semifinal.proximaPosicao === "a" ? "participanteAId" : "participanteBId";
    assert.equal(partidaSeguinte[campoAvanco], semifinal.participanteAId);
    // enquanto outra semifinal está pendente, a fase atual continua coerentemente nela
    assert.equal(chaveComAvanco.item.faseAtual, semifinal.faseNome);

    // conclui a outra semifinal e confirma a transição da fase atual para a final
    const outraSemifinal = chaveComAvanco.partidas.find(
      (item) =>
        item.id !== semifinal.id &&
        item.faseId === semifinal.faseId &&
        item.participanteAId &&
        item.participanteBId &&
        item.proximaPartidaId === semifinal.proximaPartidaId,
    );
    assert.ok(outraSemifinal, "A chave deve conter uma segunda semifinal ligada à mesma final.");
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "registrar_resultado",
      partidaId: outraSemifinal.id,
      dados: {
        vencedorId: outraSemifinal.participanteAId,
        situacao: "encerrada",
        formaVitoria: "placar",
        placarA: 2,
        placarB: 1,
        placarPublicado: true,
      },
    });
    const chaveNaFinal = await requisicaoDominio(
      cookie,
      `/api/interclasses/${criados.campeonato}?todos=1`,
    );
    const final = chaveNaFinal.partidas.find((item) => item.id === semifinal.proximaPartidaId);
    assert.ok(final);
    assert.notEqual(final.faseNome, semifinal.faseNome);
    assert.equal(chaveNaFinal.item.faseAtual, final.faseNome);
    assert.equal(chaveNaFinal.item.proximaPartida?.id, final.id);
    assert.ok(chaveNaFinal.item.ultimoResultado);

    // publica apenas o campeonato; a chave e seus resumos ainda devem permanecer ocultos
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      id: criados.campeonato,
      dados: { publicado: true, chavePublicada: false },
    });
    const campeonatoSemChave = await requisicaoPublica(
      `/api/interclasses/${slugCampeonato}?teste=sem-chave-${sufixo}`,
    );
    assert.equal(campeonatoSemChave.item.id, criados.campeonato);
    assert.equal(campeonatoSemChave.item.chavePublicada, false);
    assert.equal(campeonatoSemChave.item.proximaPartida, null);
    assert.equal(campeonatoSemChave.item.ultimoResultado, null);
    assert.deepEqual(campeonatoSemChave.participantes, []);
    assert.deepEqual(campeonatoSemChave.fases, []);
    assert.deepEqual(campeonatoSemChave.partidas, []);
    afirmarSemCamposPrivados(campeonatoSemChave);
    await requisicaoPublica(
      `/api/interclasses/${slugCampeonato}/jogos/${semifinal.id}?teste=sem-chave-${sufixo}`,
      404,
    );

    // publica a chave como uma unidade e verifica jogos e resumos públicos
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      id: criados.campeonato,
      dados: { chavePublicada: true },
    });
    const campeonatoPublico = await requisicaoPublica(
      `/api/interclasses/${slugCampeonato}?teste=com-chave-${sufixo}`,
    );
    assert.equal(campeonatoPublico.item.id, criados.campeonato);
    assert.equal(campeonatoPublico.item.chavePublicada, true);
    assert.equal(campeonatoPublico.participantes.length, 4);
    assert.equal(campeonatoPublico.partidas.length, 3);
    assert.equal(campeonatoPublico.item.proximaPartida?.id, final.id);
    assert.ok(campeonatoPublico.item.ultimoResultado);
    assert.ok(
      campeonatoPublico.partidas.some((item) => item.id === semifinal.id && item.situacao === "wo"),
    );
    afirmarSemCamposPrivados(campeonatoPublico);
    const jogoPublico = await requisicaoPublica(
      `/api/interclasses/${slugCampeonato}/jogos/${semifinal.id}`,
    );
    assert.equal(jogoPublico.item.vencedorId, semifinal.participanteAId);
    afirmarSemCamposPrivados(jogoPublico);
    assert.equal((await fetch(`${endereco}/eventos/interclasses/${slugCampeonato}`)).status, 200);
    assert.equal(
      (await fetch(`${endereco}/eventos/interclasses/${slugCampeonato}/jogos/${semifinal.id}`))
        .status,
      200,
    );

    // cria uma reunião e mantém a pauta interna fora da resposta pública
    const respostaReuniao = await requisicaoDominio(
      cookie,
      "/api/reunioes",
      "POST",
      {
        dados: {
          titulo: `Reunião HTTP ${sufixo}`,
          tipo: "representantes",
          data: "2099-08-20",
          horarioInicial: "13:30",
          horarioFinal: "15:00",
          local: "Sala do GECEP",
          turno: "tarde",
          niveisEnsino: ["medio"],
          descricaoCurta: "Reunião temporária do teste HTTP.",
          responsaveis: "GECEP",
          pauta: "Pauta pública do teste.",
          pautaInterna: `não publicar pauta ${sufixo}`,
          observacoesInternas: `não publicar reunião ${sufixo}`,
          situacao: "agendada",
          quantidadeParticipantesPublicada: false,
          publicado: false,
          ativo: true,
        },
      },
      201,
    );
    criados.reuniao = respostaReuniao.item.id;
    const slugReuniao = respostaReuniao.item.slug;
    await requisicaoPublica(`/api/reunioes/${slugReuniao}`, 404);
    assert.equal((await fetch(`${endereco}/eventos/reunioes/${slugReuniao}`)).status, 404);

    // gera a lista a partir do cadastro e guarda os dados como snapshot
    const geracaoPresencas = await requisicaoDominio(cookie, "/api/reunioes", "PUT", {
      acao: "gerar_presencas",
      id: criados.reuniao,
      filtros: { turma: "3ºZ" },
    });
    const presenca = geracaoPresencas.presencas.find(
      (item) => item.representanteId === criados.representante,
    );
    assert.ok(presenca, "A geração deve incluir o representante temporário.");
    criados.presencas.push(...geracaoPresencas.presencas.map((item) => item.id));
    assert.equal(presenca.nome, nomeExibicao);
    assert.equal(presenca.turma, "3Z");

    // alterar o cadastro atual não pode reescrever a presença histórica
    await requisicaoDominio(cookie, "/api/representantes", "PUT", {
      id: criados.representante,
      dados: { nomeExibicao: `${nomeExibicao} atualizado` },
    });
    const reuniaoComSnapshot = await requisicaoDominio(
      cookie,
      `/api/reunioes/${criados.reuniao}?todos=1`,
    );
    assert.equal(
      reuniaoComSnapshot.presencas.find((item) => item.id === presenca.id)?.nome,
      nomeExibicao,
    );

    // publica a presença, registra um encaminhamento e uma votação pública
    await requisicaoDominio(cookie, "/api/reunioes", "PUT", {
      entidade: "presencas",
      id: presenca.id,
      dados: {
        situacao: "presente",
        publicado: true,
        observacaoPublica: "Presença confirmada no teste local.",
      },
    });
    const itemReuniao = await requisicaoDominio(
      cookie,
      "/api/reunioes",
      "POST",
      {
        entidade: "itens",
        reuniaoId: criados.reuniao,
        dados: {
          tipo: "encaminhamento",
          titulo: `Encaminhamento ${sufixo}`,
          conteudo: "Executar a ação definida durante a reunião de teste.",
          responsaveis: "GECEP",
          prazo: "2099-08-30",
          ordem: 1,
          publicado: true,
          ativo: true,
        },
      },
      201,
    );
    criados.itensReuniao.push(itemReuniao.item.id);
    assert.equal(itemReuniao.item.publicado, true);
    assert.equal(itemReuniao.item.ativo, true);

    // o detalhe administrativo preserva estado e uma edição parcial não despublica o item
    let detalheReuniaoAdministrativo = await requisicaoDominio(
      cookie,
      `/api/reunioes/${criados.reuniao}?todos=1`,
    );
    let itemAdministrativo = detalheReuniaoAdministrativo.itens.find(
      (item) => item.id === itemReuniao.item.id,
    );
    assert.equal(itemAdministrativo?.publicado, true);
    assert.equal(itemAdministrativo?.ativo, true);
    const conteudoItemAtualizado =
      "Executar e documentar a ação definida durante a reunião de teste.";
    const itemEditado = await requisicaoDominio(cookie, "/api/reunioes", "PUT", {
      entidade: "itens",
      id: itemReuniao.item.id,
      dados: { conteudo: conteudoItemAtualizado },
    });
    assert.equal(itemEditado.item.conteudo, conteudoItemAtualizado);
    assert.equal(itemEditado.item.publicado, true);
    assert.equal(itemEditado.item.ativo, true);
    detalheReuniaoAdministrativo = await requisicaoDominio(
      cookie,
      `/api/reunioes/${criados.reuniao}?todos=1&teste=item-editado-${sufixo}`,
    );
    itemAdministrativo = detalheReuniaoAdministrativo.itens.find(
      (item) => item.id === itemReuniao.item.id,
    );
    assert.equal(itemAdministrativo?.conteudo, conteudoItemAtualizado);
    assert.equal(itemAdministrativo?.publicado, true);
    assert.equal(itemAdministrativo?.ativo, true);

    const votacao = await requisicaoDominio(
      cookie,
      "/api/reunioes",
      "POST",
      {
        entidade: "votacoes",
        reuniaoId: criados.reuniao,
        dados: {
          titulo: `Votação ${sufixo}`,
          pergunta: "A proposta de teste foi aprovada?",
          resultado: "Aprovada",
          decisaoFinal: "Executar a proposta.",
          abstencoes: 0,
          ordem: 1,
          publicado: true,
          interno: false,
          ativo: true,
          opcoes: [
            { texto: "Sim", quantidadeVotos: 3, ordem: 1, ativo: true },
            { texto: "Não", quantidadeVotos: 1, ordem: 2, ativo: true },
          ],
        },
      },
      201,
    );
    criados.votacoes.push(votacao.item.id);

    // publica a reunião e confere itens, votação e presença sem campos internos
    await requisicaoDominio(cookie, "/api/reunioes", "PUT", {
      id: criados.reuniao,
      dados: {
        publicado: true,
        situacao: "encerrada",
        quantidadeParticipantesPublicada: true,
      },
    });
    const reuniaoPublica = await requisicaoPublica(`/api/reunioes/${slugReuniao}?teste=${sufixo}`);
    assert.equal(reuniaoPublica.item.id, criados.reuniao);
    assert.equal(reuniaoPublica.item.quantidadeParticipantes, 1);
    assert.equal(
      reuniaoPublica.itens.find((item) => item.id === itemReuniao.item.id)?.conteudo,
      conteudoItemAtualizado,
    );
    assert.ok(
      reuniaoPublica.votacoes.some(
        (item) => item.id === votacao.item.id && item.opcoes.length === 2,
      ),
    );
    assert.ok(
      reuniaoPublica.presencas.some(
        (item) =>
          item.id === presenca.id && item.nome === nomeExibicao && item.situacao === "presente",
      ),
    );
    afirmarSemCamposPrivados(reuniaoPublica);
    assert.equal((await fetch(`${endereco}/eventos/reunioes/${slugReuniao}`)).status, 200);

    // uma reunião interna aceita membros manuais sem vínculo com representantes
    const reuniaoInterna = await requisicaoDominio(
      cookie,
      "/api/reunioes",
      "POST",
      {
        dados: {
          titulo: `Reunião interna HTTP ${sufixo}`,
          tipo: "interna_gecep",
          data: "2099-08-21",
          horarioInicial: "16:00",
          local: "Sala do GECEP",
          pautaInterna: `pauta estritamente interna ${sufixo}`,
          situacao: "encerrada",
          quantidadeParticipantesPublicada: true,
          publicado: false,
          ativo: true,
        },
      },
      201,
    );
    criados.reuniaoInterna = reuniaoInterna.item.id;
    const presencaManual = await requisicaoDominio(
      cookie,
      "/api/reunioes",
      "POST",
      {
        entidade: "presencas",
        reuniaoId: criados.reuniaoInterna,
        dados: {
          nome: `Membro GECEP ${sufixo}`,
          funcao: "membro",
          situacao: "presente",
          observacaoInterna: `não publicar presença interna ${sufixo}`,
          publicado: true,
          ativo: true,
        },
      },
      201,
    );
    criados.presencas.push(presencaManual.item.id);
    await requisicaoDominio(cookie, "/api/reunioes", "PUT", {
      id: criados.reuniaoInterna,
      dados: { publicado: true },
    });
    const internaPublica = await requisicaoPublica(`/api/reunioes/${reuniaoInterna.item.slug}`);
    assert.ok(internaPublica.presencas.some((item) => item.id === presencaManual.item.id));
    afirmarSemCamposPrivados(internaPublica);
  } finally {
    // todo registro temporário é despublicado e arquivado, inclusive filhos acessíveis pela api
    await arquivarSistemaEventosSemFalhar(cookie, criados);
  }
}

// como na tela, a edição leva a versão atual do registro
async function comVersaoAtual(cookie, caminho, body) {
  const recurso = caminho.match(/^\/api\/(eventos|reunioes|interclasses)$/)?.[1];
  if (!recurso || !body || Object.hasOwn(body, "versao")) return body;
  const interclasse = recurso === "interclasses";
  const jogo =
    ["registrar_resultado", "atualizar_jogo"].includes(body.acao) || body.entidade === "partidas";
  if (interclasse ? !jogo : body.acao || body.entidade) return body;
  const ler = async (final) =>
    (await fetch(`${endereco}${caminho}${final}todos=1`, { headers: { cookie } })).json();
  let registro;
  if (interclasse) {
    // o pedido traz o número do jogo e nem sempre o do campeonato
    const { itens } = await ler("?limite=100&");
    for (const { id } of itens)
      registro ??= (await ler(`/${id}?`)).partidas.find(
        (item) => item.id === Number(body.partidaId ?? body.id),
      );
  } else {
    const { item } = await ler(`/${body.id}?`);
    registro = item?.item ?? item;
  }
  return registro ? { ...body, versao: registro.versao } : body;
}

// envia uma requisição autenticada e inclui o erro da api na falha do teste
async function requisicaoDominio(cookie, caminho, method = "GET", body, statusEsperado = 200) {
  if (
    method === "DELETE" &&
    caminho.startsWith("/api/conteudo?") &&
    body === undefined &&
    statusEsperado === 200
  )
    body = { senha: senhaTeste };
  if (method === "PUT") body = await comVersaoAtual(cookie, caminho, body);
  const resposta = await fetch(`${endereco}${caminho}`, {
    method,
    headers: {
      cookie,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const resultado = await resposta.json();
  assert.equal(
    resposta.status,
    statusEsperado,
    resultado.erro || `Falha em ${method} ${caminho}: HTTP ${resposta.status}`,
  );
  return resultado;
}

async function testarTrocasComFolgas(cookie) {
  let id = 0;
  try {
    const criado = await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "POST",
      {
        dados: {
          nome: `Teste de folgas ${Date.now()}`,
          modalidade: "Vôlei",
          formato: "mata_mata",
          participantes: Array.from({ length: 2 }, (_, indice) => ({
            nome: `${indice + 1}DS`,
            posicaoInicial: indice + 1,
          })),
        },
      },
      201,
    );
    id = criado.item.id;
    const participantesEmLote = await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "POST",
      {
        acao: "adicionar_turmas",
        id,
        turmas: ["3DS", "6DS", "7DS"].map((nome) => ({ nome })),
      },
      201,
    );
    assert.deepEqual(
      participantesEmLote.participantes.map((turma) => turma.nome),
      ["1DS", "2DS", "3DS", "6DS", "7DS"],
    );
    assert.ok(
      participantesEmLote.participantes.every(
        (turma) => turma.nomeExibicao === "" && turma.apelido === "",
      ),
    );
    let detalhe = await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "gerar_chave",
      id,
    });
    assert.deepEqual(
      new Set(
        detalhe.partidas
          .filter((jogo) => jogo.faseId === detalhe.fases[0].id)
          .flatMap((jogo) => [jogo.participanteANome, jogo.participanteBNome])
          .filter(Boolean),
      ),
      new Set(["1DS", "2DS", "3DS", "6DS", "7DS"]),
    );
    const iniciais = detalhe.partidas.filter((jogo) => jogo.faseId === detalhe.fases[0].id);
    const folgas = iniciais.filter((jogo) => jogo.formaVitoria === "bye");
    const confronto = iniciais.find((jogo) => jogo.participanteAId && jogo.participanteBId);
    assert.equal(iniciais.length, 4);
    assert.equal(folgas.length, 3);
    const novaTurma = confronto.participanteBId;
    detalhe = await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "trocar_turmas",
      id,
      origem: { partidaId: folgas[0].id, posicao: "a" },
      destino: { partidaId: confronto.id, posicao: "b" },
    });
    const folgaAtual = detalhe.partidas.find((jogo) => jogo.id === folgas[0].id);
    const seguinte = detalhe.partidas.find((jogo) => jogo.id === folgaAtual.proximaPartidaId);
    assert.equal(folgaAtual.vencedorId, novaTurma);
    assert.equal(
      seguinte[folgaAtual.proximaPosicao === "a" ? "participanteAId" : "participanteBId"],
      novaTurma,
    );
    // a posição vazia também pode mudar de lado dentro do mesmo confronto
    detalhe = await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "trocar_turmas",
      id,
      origem: { partidaId: folgaAtual.id, posicao: "a" },
      destino: { partidaId: folgaAtual.id, posicao: "b" },
    });
    assert.equal(
      detalhe.partidas.find((jogo) => jogo.id === folgaAtual.id).participanteBId,
      novaTurma,
    );
    // mantém as folgas automáticas depois das trocas
    const depois = await requisicaoDominio(cookie, `/api/interclasses/${id}?todos=1`);
    assert.ok(
      depois.partidas
        .filter((jogo) => jogo.faseId === depois.fases[0].id)
        .every((jogo) => jogo.participanteAId || jogo.participanteBId),
    );
    assert.equal(depois.partidas.filter((jogo) => jogo.formaVitoria === "bye").length, 3);
  } finally {
    if (id)
      await despublicarEArquivarSemFalhar(cookie, "/api/interclasses", id, {
        chavePublicada: false,
      });
  }
}

// confere se as chaves antigas ainda permitem registrar um avanço direto
async function testarAvancoComRodadaImpar(cookie) {
  let id = 0;
  try {
    const criado = await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "POST",
      {
        dados: {
          nome: `Teste de chave antiga ${Date.now()}`,
          modalidade: "Futsal",
          participantes: ["6A", "6B", "6C", "6D", "6E", "6F"].map((nome) => ({ nome })),
        },
      },
      201,
    );
    id = criado.item.id;
    const { participantes } = await requisicaoDominio(cookie, `/api/interclasses/${id}?todos=1`);
    const cadastrar = async (entidade, dados) =>
      (
        await requisicaoDominio(
          cookie,
          "/api/interclasses",
          "POST",
          { entidade, campeonatoId: id, dados },
          201,
        )
      ).item;
    const quartas = await cadastrar("fases", { nome: "Quartas de final", ordem: 1 });
    const semis = await cadastrar("fases", { nome: "Semifinais", ordem: 2 });
    const faseFinal = await cadastrar("fases", { nome: "Final", ordem: 3 });
    const chegada = await cadastrar("partidas", { faseId: faseFinal.id, ordem: 1 });
    const viaSemifinal = await cadastrar("partidas", {
      faseId: semis.id,
      ordem: 1,
      proximaPartidaId: chegada.id,
      proximaPosicao: "b",
    });
    const iniciais = [];
    for (const [indice, destino, lado] of [
      [0, chegada, "a"],
      [1, viaSemifinal, "a"],
      [2, viaSemifinal, "b"],
    ]) {
      iniciais.push(
        await cadastrar("partidas", {
          faseId: quartas.id,
          ordem: indice + 1,
          participanteAId: participantes[indice * 2].id,
          participanteBId: participantes[indice * 2 + 1].id,
          proximaPartidaId: destino.id,
          proximaPosicao: lado,
        }),
      );
    }
    const avancoDireto = iniciais[0];

    // registra os três jogos e verifica quem chegou direto à final
    for (const jogo of iniciais)
      await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
        acao: "registrar_resultado",
        partidaId: jogo.id,
        dados: { situacao: "wo", formaVitoria: "wo", vencedorId: jogo.participanteAId },
      });
    let chave = await requisicaoDominio(cookie, `/api/interclasses/${id}?todos=1`);
    const semifinal = chave.partidas.find((jogo) => jogo.id === viaSemifinal.id);
    const final = chave.partidas.find((jogo) => jogo.id === chegada.id);
    const campoDireto = avancoDireto.proximaPosicao === "a" ? "participanteAId" : "participanteBId";
    assert.equal(final[campoDireto], avancoDireto.participanteAId);
    assert.ok(semifinal.participanteAId && semifinal.participanteBId);
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "registrar_resultado",
      partidaId: semifinal.id,
      dados: { situacao: "wo", formaVitoria: "wo", vencedorId: semifinal.participanteAId },
    });
    chave = await requisicaoDominio(cookie, `/api/interclasses/${id}?todos=1`);
    const finalCompleta = chave.partidas.find((jogo) => jogo.id === final.id);
    assert.ok(finalCompleta.participanteAId && finalCompleta.participanteBId);
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "registrar_resultado",
      partidaId: final.id,
      dados: { situacao: "wo", formaVitoria: "wo", vencedorId: finalCompleta.participanteAId },
    });

    // a correção também passa pelo caminho direto e limpa o resultado da final
    const correcao = {
      acao: "registrar_resultado",
      partidaId: avancoDireto.id,
      dados: { situacao: "wo", formaVitoria: "wo", vencedorId: avancoDireto.participanteBId },
      motivo: "Correção no teste da folga",
    };
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", correcao, 409);
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      ...correcao,
      confirmarImpacto: true,
    });
    chave = await requisicaoDominio(cookie, `/api/interclasses/${id}?todos=1`);
    const finalCorrigida = chave.partidas.find((jogo) => jogo.id === final.id);
    assert.equal(finalCorrigida[campoDireto], avancoDireto.participanteBId);
    assert.equal(finalCorrigida.vencedorId, null);
    assert.equal(chave.partidas.filter((jogo) => jogo.formaVitoria === "bye").length, 0);
  } finally {
    if (id)
      await despublicarEArquivarSemFalhar(cookie, "/api/interclasses", id, {
        chavePublicada: false,
      });
  }
}

// verifica o envio público de jogos sem alterar a chave
async function testarAtualizacaoPublicada(cookie) {
  let id = 0;
  try {
    // começa com uma edição em rascunho e uma folga automática
    const criado = await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "POST",
      {
        dados: {
          nome: `Teste de atualização publicada ${Date.now()}`,
          modalidade: "Futsal",
          participantes: ["1A", "1B", "1C", "1D", "1E"].map((nome) => ({ nome })),
        },
      },
      201,
    );
    id = criado.item.id;
    assert.equal(criado.item.publicado, false);
    let chave = await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "gerar_chave",
      id,
    });
    const jogo = chave.partidas.find((item) => item.participanteAId && item.participanteBId);
    const folga = chave.partidas.find((item) => item.formaVitoria === "bye");
    const enviar = (partida, dados, extras = {}, status = 200) =>
      requisicaoDominio(
        cookie,
        "/api/interclasses",
        "PUT",
        {
          acao: "atualizar_jogo",
          id,
          partidaId: partida.id,
          dados,
          ...extras,
        },
        status,
      );
    await enviar(jogo, { local: "Não salvar no rascunho" }, {}, 404);
    await requisicaoDominio(cookie, `/api/interclasses/${id}`, "GET", undefined, 404);

    // publica e mantém a edição publicada durante as atualizações
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      id,
      dados: { publicado: true, chavePublicada: true },
    });
    const agendado = await enviar(jogo, {
      data: "2099-10-10",
      horario: "14:00",
      local: "Quadra de teste",
      situacao: "agendada",
      publicado: false,
      placarPublicado: false,
      faseId: 999999,
      participanteAId: 999999,
      proximaPartidaId: null,
      proximaPosicao: "",
      resumo: "Informações atualizadas",
      observacoesInternas: "Restrito ao painel",
    });
    assert.equal(agendado.item.publicado, true);
    assert.equal(agendado.item.placarPublicado, true);
    for (const campo of [
      "faseId",
      "participanteAId",
      "participanteBId",
      "proximaPartidaId",
      "proximaPosicao",
    ]) {
      assert.equal(agendado.item[campo], jogo[campo], `O envio simples não pode alterar ${campo}.`);
    }
    await enviar(jogo, { local: "Outro campeonato" }, { id: id + 999999 }, 404);

    // a folga permite detalhes sem perder o avanço automático
    const folgaSalva = await enviar(folga, {
      resumo: "Avanço automático",
      situacao: "agendada",
      vencedorId: null,
    });
    assert.equal(folgaSalva.item.formaVitoria, "bye");
    assert.equal(folgaSalva.item.vencedorId, folga.vencedorId);
    assert.equal(folgaSalva.item.situacao, "encerrada");

    // publica o placar ao vivo e depois encerra todos os jogos reais
    await enviar(jogo, { situacao: "em_andamento", placarA: 1, placarB: 0 });
    await enviar(
      jogo,
      { situacao: "encerrada", vencedorId: jogo.participanteAId, placarA: null, placarB: null },
      { motivo: "Placar ausente" },
      400,
    );
    let rodadas = 0;
    while (rodadas < 5) {
      chave = await requisicaoDominio(cookie, `/api/interclasses/${id}?todos=1`);
      const prontos = chave.partidas.filter(
        (item) =>
          item.participanteAId &&
          item.participanteBId &&
          !["encerrada", "wo"].includes(item.situacao),
      );
      if (!prontos.length) break;
      for (const partida of prontos)
        await enviar(
          partida,
          {
            situacao: "encerrada",
            placarA: 2,
            placarB: 1,
            vencedorId: partida.participanteAId,
            formaVitoria: "Placar",
          },
          { motivo: "Conclusão do jogo de teste" },
        );
      rodadas += 1;
    }
    chave = await requisicaoDominio(cookie, `/api/interclasses/${id}?todos=1`);
    assert.ok(chave.partidas.every((partida) => partida.vencedorId));
    const publico = await requisicaoDominio(cookie, `/api/interclasses/${id}`);
    const jogoPublico = publico.partidas.find((partida) => partida.id === jogo.id);
    assert.equal(jogoPublico.placarA, 2);
    assert.equal(jogoPublico.local, "Quadra de teste");
    afirmarSemCamposPrivados(publico);

    // a atualização simples exige confirmar o impacto da correção
    const correcao = {
      situacao: "wo",
      placarA: null,
      placarB: null,
      vencedorId: jogo.participanteBId,
      formaVitoria: "W.O.",
    };
    await enviar(jogo, correcao, {}, 400);
    const aviso = await enviar(jogo, correcao, { motivo: "Vencedor corrigido" }, 409);
    assert.equal(aviso.exigeConfirmacao, true);
    await enviar(jogo, correcao, { motivo: "Vencedor corrigido", confirmarImpacto: true });
    chave = await requisicaoDominio(cookie, `/api/interclasses/${id}?todos=1`);
    const destino = chave.partidas.find((partida) => partida.id === jogo.proximaPartidaId);
    assert.equal(
      destino[jogo.proximaPosicao === "a" ? "participanteAId" : "participanteBId"],
      jogo.participanteBId,
    );
    assert.equal(destino.vencedorId, null);
    assert.equal(chave.item.publicado, true);
  } finally {
    if (id)
      await despublicarEArquivarSemFalhar(cookie, "/api/interclasses", id, {
        chavePublicada: false,
      });
  }
}

// evita encontros distantes quando há opção e aceita os que forem necessários
async function testarLimiteSeries(cookie) {
  const ids = [];
  try {
    const criado = await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "POST",
      {
        dados: {
          nome: `Teste de séries ${Date.now()}`,
          modalidade: "Futsal",
          diferencaMaximaAnos: 1,
          participantes: ["6A", "6B", "3A", "3B"].map((nome, i) => ({
            nome,
            nomeExibicao: `Equipe ${i + 1}`,
          })),
        },
      },
      201,
    );
    ids.push(criado.item.id);
    assert.equal(criado.item.diferencaMaximaAnos, 1);
    const chave = await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "gerar_chave",
      id: criado.item.id,
    });
    const jogos = chave.partidas.filter((jogo) => jogo.faseId === chave.fases[0].id);
    const ano = (id) => chave.participantes.find((p) => p.id === id).nome[0];
    assert.ok(jogos.every((jogo) => ano(jogo.participanteAId) === ano(jogo.participanteBId)));
    await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "PUT",
      {
        acao: "trocar_turmas",
        id: criado.item.id,
        origem: { partidaId: jogos[0].id, posicao: "a" },
        destino: { partidaId: jogos[1].id, posicao: "a" },
      },
      400,
    );
    // o editor não pode antecipar um confronto que ainda pode ser evitado
    await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "PUT",
      {
        acao: "registrar_resultado",
        partidaId: jogos[0].id,
        dados: { participanteBId: jogos[1].participanteAId },
      },
      400,
    );
    const depois = await requisicaoDominio(cookie, `/api/interclasses/${criado.item.id}?todos=1`);
    assert.deepEqual(depois.partidas, chave.partidas);
    await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "POST",
      { acao: "adicionar_turmas", id: criado.item.id, turmas: [{ nome: "1C" }, { nome: "4X" }] },
      400,
    );
    assert.equal(
      (await requisicaoDominio(cookie, `/api/interclasses/${criado.item.id}?todos=1`)).participantes
        .length,
      4,
    );
    const misto = await requisicaoDominio(
      cookie,
      "/api/interclasses",
      "POST",
      {
        dados: {
          nome: `Teste de diferença ${Date.now()}`,
          modalidade: "Vôlei",
          diferencaMaximaAnos: 2,
          participantes: [{ nome: "1J" }, { nome: "3C" }],
        },
      },
      201,
    );
    ids.push(misto.item.id);
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "gerar_chave",
      id: misto.item.id,
    });
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      id: misto.item.id,
      dados: { diferencaMaximaAnos: 1 },
    });
    // o campeonato continua mesmo quando só restam séries distantes
    const inevitavel = await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "gerar_chave",
      id: misto.item.id,
      confirmar: true,
    });
    assert.equal(inevitavel.partidas.length, 1);
    assert.ok(inevitavel.partidas[0].participanteAId && inevitavel.partidas[0].participanteBId);
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      acao: "registrar_resultado",
      partidaId: inevitavel.partidas[0].id,
      dados: {
        situacao: "wo",
        formaVitoria: "wo",
        vencedorId: inevitavel.partidas[0].participanteAId,
      },
    });
    await requisicaoDominio(cookie, "/api/interclasses", "PUT", {
      id: misto.item.id,
      dados: { diferencaMaximaAnos: null },
    });
    assert.equal(
      (await requisicaoDominio(cookie, `/api/interclasses/${misto.item.id}?todos=1`)).item
        .diferencaMaximaAnos,
      null,
    );
  } finally {
    for (const id of ids)
      await despublicarEArquivarSemFalhar(cookie, "/api/interclasses", id, {
        chavePublicada: false,
      });
  }
}

// lê uma resposta json pública e aceita um status específico para cenários negativos
async function requisicaoPublica(caminho, statusEsperado = 200) {
  const resposta = await fetch(`${endereco}${caminho}`, { cache: "no-store" });
  const resultado = await resposta.json();
  assert.equal(
    resposta.status,
    statusEsperado,
    resultado.erro || `Falha em GET público ${caminho}: HTTP ${resposta.status}`,
  );
  return resultado;
}

// percorre o dto público para impedir regressões de privacidade em objetos aninhados
function afirmarSemCamposPrivados(valor, caminho = "resposta") {
  const camposPrivados = new Set([
    "ativo",
    "arquivadoEm",
    "arquivoChave",
    "criadoEm",
    "interno",
    "observacaoInterna",
    "observacoesInternas",
    "pautaInterna",
    "publicado",
    "quantidadeParticipantesPublicada",
    "representanteId",
    "reuniaoId",
    "turmaAtividadeId",
  ]);
  if (Array.isArray(valor)) {
    valor.forEach((item, indice) => afirmarSemCamposPrivados(item, `${caminho}[${indice}]`));
    return;
  }
  if (!valor || typeof valor !== "object") return;
  for (const [chave, item] of Object.entries(valor)) {
    assert.ok(
      !camposPrivados.has(chave),
      `O campo privado ${caminho}.${chave} vazou no DTO público.`,
    );
    afirmarSemCamposPrivados(item, `${caminho}.${chave}`);
  }
}

// despublica e arquiva os dados temporários sem esconder a falha original do teste
async function arquivarSistemaEventosSemFalhar(cookie, criados) {
  const reunioesCriadas = [criados.reuniao, criados.reuniaoInterna].filter(Boolean);
  if (reunioesCriadas.length) {
    // recupera também os filhos criados imediatamente antes de uma eventual falha
    for (const reuniaoId of reunioesCriadas) {
      try {
        const detalhe = await requisicaoDominio(cookie, `/api/reunioes/${reuniaoId}?todos=1`);
        criados.presencas.push(...detalhe.presencas.map((item) => item.id));
        criados.votacoes.push(...detalhe.votacoes.map((item) => item.id));
        criados.itensReuniao.push(...detalhe.itens.map((item) => item.id));
      } catch {
        // a limpeza segue com os identificadores já conhecidos
      }
    }
    for (const [entidade, ids] of [
      ["presencas", criados.presencas],
      ["votacoes", criados.votacoes],
      ["itens", criados.itensReuniao],
    ]) {
      for (const id of new Set(ids))
        await arquivarFilhoSemFalhar(cookie, "/api/reunioes", entidade, id);
    }
    for (const reuniaoId of reunioesCriadas) {
      await despublicarEArquivarSemFalhar(cookie, "/api/reunioes", reuniaoId);
    }
  }

  if (criados.campeonato) {
    // consulta novamente para também limpar filhos criados antes de uma eventual falha
    try {
      const detalhe = await requisicaoDominio(
        cookie,
        `/api/interclasses/${criados.campeonato}?todos=1`,
      );
      criados.fases.push(...detalhe.fases.map((item) => item.id));
      criados.participantes.push(...detalhe.participantes.map((item) => item.id));
    } catch {
      // a limpeza segue com os identificadores já conhecidos
    }
    for (const id of new Set(criados.fases))
      await arquivarFilhoSemFalhar(cookie, "/api/interclasses", "fases", id);
    for (const id of new Set(criados.participantes))
      await arquivarFilhoSemFalhar(cookie, "/api/interclasses", "participantes", id);
    await despublicarEArquivarSemFalhar(cookie, "/api/interclasses", criados.campeonato, {
      chavePublicada: false,
    });
  }

  if (criados.evento) await despublicarEArquivarSemFalhar(cookie, "/api/eventos", criados.evento);
  if (criados.representante)
    await despublicarEArquivarSemFalhar(cookie, "/api/representantes", criados.representante);
}

// arquiva uma subentidade sem lançar erros durante o bloco finally
async function arquivarFilhoSemFalhar(cookie, api, entidade, id) {
  try {
    await fetch(`${endereco}${api}?entidade=${entidade}&id=${id}`, {
      method: "DELETE",
      headers: { cookie },
    });
  } catch {
    // a falha original continuará sendo apresentada pelo teste
  }
}

// remove uma entidade da área pública antes de guardar seu histórico como arquivado
async function despublicarEArquivarSemFalhar(cookie, api, id, extras = {}) {
  try {
    await fetch(`${endereco}${api}`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ id, dados: { publicado: false, ...extras } }),
    });
    await fetch(`${endereco}${api}?id=${id}`, { method: "DELETE", headers: { cookie } });
  } catch {
    // a falha original continuará sendo apresentada pelo teste
  }
}

// testa a administração completa do mapa
async function testarMapa(cookie) {
  // cria nomes únicos para os dados temporários
  const sufixo = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  // guarda os códigos para a limpeza final
  let idLocal = 0;
  let idTurma = 0;
  let idEnsalamento = 0;
  let idOcupante = 0;

  try {
    // rejeita uma ala que não existe
    const alaInvalida = await fetch(`${endereco}/api/mapa`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        entidade: "locais",
        dados: {
          nome: `Local com ala inválida ${sufixo}`,
          tipo: "outro",
          ala: "Ala de teste",
          ativo: true,
          publicado: true,
        },
      }),
    });
    assert.equal(alaInvalida.status, 400);
    assert.match((await alaInvalida.json()).erro ?? "", /ala/i);

    // exporta todos os dados do mapa
    const respostaExportacao = await fetch(`${endereco}/api/mapa?todos=1&exportar=1`, {
      headers: { cookie },
    });
    assert.equal(respostaExportacao.status, 200);
    const exportacao = await respostaExportacao.json();
    assert.equal(exportacao.versao, 1);
    assert.ok(Array.isArray(exportacao.locais));

    // exige confirmação antes da importação
    const importacaoSemConfirmar = await fetch(`${endereco}/api/mapa`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ acao: "importar", dados: exportacao }),
    });
    assert.equal(importacaoSemConfirmar.status, 400);

    // cria um local temporário
    const local = await requisicaoMapa(
      cookie,
      "POST",
      {
        entidade: "locais",
        dados: {
          nome: `Local temporário ${sufixo}`,
          numero: `T${String(Date.now()).slice(-8)}`,
          nomeAlternativo: `Apelido local ${sufixo}`,
          tipo: "sala_aula",
          ala: "Fora do prédio",
          andar: "Andar de teste",
          observacoes: "Observação exclusiva do local.",
          ativo: true,
          publicado: false,
        },
      },
      201,
    );
    idLocal = local.item.id;

    // cria uma atividade temporária
    const turma = await requisicaoMapa(
      cookie,
      "POST",
      {
        entidade: "turmas",
        dados: {
          nome: `Atividade temporária ${sufixo}`,
          aliases: `apelido ${sufixo}`,
          turno: "tarde",
          tipo: "outro",
          observacoes: "Observação exclusiva da atividade.",
          ativo: true,
          publicado: false,
        },
      },
      201,
    );
    idTurma = turma.item.id;

    // liga a atividade ao local
    const ensalamento = await requisicaoMapa(
      cookie,
      "POST",
      {
        entidade: "ensalamentos",
        dados: {
          turmaAtividadeId: idTurma,
          localId: idLocal,
          turno: "tarde",
          tipo: "outro",
          observacoes: "Observação exclusiva do ensalamento.",
          ativo: true,
          publicado: false,
        },
      },
      201,
    );
    idEnsalamento = ensalamento.item.id;

    // confirma que rascunhos não aparecem no mapa público
    let publico = await obterMapaPublico(sufixo);
    assert.ok(!publico.locais.some((item) => item.id === idLocal));
    assert.ok(!publico.turmas.some((item) => item.id === idTurma));
    assert.ok(!publico.ensalamentos.some((item) => item.id === idEnsalamento));

    // publica o local temporário
    await requisicaoMapa(cookie, "PUT", {
      entidade: "locais",
      id: idLocal,
      dados: {
        nome: `Local temporário ${sufixo}`,
        numero: `T${String(Date.now()).slice(-8)}`,
        nomeAlternativo: `Apelido local ${sufixo}`,
        tipo: "sala_aula",
        ala: "Fora do prédio",
        andar: "Andar de teste",
        observacoes: "Observação exclusiva do local.",
        ativo: true,
        publicado: true,
      },
    });
    // publica a atividade temporária
    await requisicaoMapa(cookie, "PUT", {
      entidade: "turmas",
      id: idTurma,
      dados: {
        nome: `Atividade temporária ${sufixo}`,
        aliases: `apelido ${sufixo}`,
        turno: "tarde",
        tipo: "outro",
        observacoes: "Observação exclusiva da atividade.",
        ativo: true,
        publicado: true,
      },
    });
    // publica a ligação temporária
    await requisicaoMapa(cookie, "PUT", {
      entidade: "ensalamentos",
      id: idEnsalamento,
      dados: {
        turmaAtividadeId: idTurma,
        localId: idLocal,
        turno: "tarde",
        tipo: "outro",
        observacoes: "Observação exclusiva do ensalamento.",
        ativo: true,
        publicado: true,
      },
    });

    // confirma os dados publicados
    publico = await obterMapaPublico(sufixo);
    assert.equal(
      publico.locais.find((item) => item.id === idLocal)?.observacoes,
      "Observação exclusiva do local.",
    );
    assert.equal(
      publico.turmas.find((item) => item.id === idTurma)?.observacoes,
      "Observação exclusiva da atividade.",
    );
    // encontra a ligação publicada
    const vinculo = publico.ensalamentos.find((item) => item.id === idEnsalamento);
    assert.equal(vinculo?.localId, idLocal);
    assert.equal(vinculo?.observacoes, "Observação exclusiva do ensalamento.");

    // encontra a atividade publicada
    const turmaPublicada = publico.turmas.find((item) => item.id === idTurma);
    assert.ok(turmaPublicada);
    assert.ok(vinculo);

    // esconde uma ligação com validade futura
    await requisicaoMapa(cookie, "PUT", {
      entidade: "ensalamentos",
      id: idEnsalamento,
      dados: { ...vinculo, inicioValidade: "2999-01-01", ativo: true, publicado: true },
    });
    publico = await obterMapaPublico(`${sufixo}-validade-futura`);
    assert.ok(!publico.ensalamentos.some((item) => item.id === idEnsalamento));
    // restaura a ligação sem data inicial
    await requisicaoMapa(cookie, "PUT", {
      entidade: "ensalamentos",
      id: idEnsalamento,
      dados: { ...vinculo, inicioValidade: "", ativo: true, publicado: true },
    });

    // esconde uma atividade com validade vencida
    await requisicaoMapa(cookie, "PUT", {
      entidade: "turmas",
      id: idTurma,
      dados: {
        ...turmaPublicada,
        ano: undefined,
        inicioValidade: "",
        fimValidade: "2000-01-01",
        ativo: true,
        publicado: true,
      },
    });
    publico = await obterMapaPublico(`${sufixo}-validade-expirada`);
    assert.ok(!publico.turmas.some((item) => item.id === idTurma));
    assert.ok(!publico.ensalamentos.some((item) => item.id === idEnsalamento));
    // restaura a atividade sem data final
    await requisicaoMapa(cookie, "PUT", {
      entidade: "turmas",
      id: idTurma,
      dados: {
        ...turmaPublicada,
        ano: undefined,
        inicioValidade: "",
        fimValidade: "",
        ativo: true,
        publicado: true,
      },
    });

    const importacaoParcial = await requisicaoMapa(cookie, "POST", {
      acao: "importar",
      confirmar: true,
      dados: {
        versao: 1,
        turmas: [{ ...turmaPublicada, turno: "noite", ativo: true, publicado: true }],
      },
    });
    assert.equal(importacaoParcial.importados.turmas, 1);
    publico = await obterMapaPublico(`${sufixo}-importacao`);
    assert.equal(publico.turmas.find((item) => item.id === idTurma)?.turno, "noite");
    assert.equal(publico.ensalamentos.find((item) => item.id === idEnsalamento)?.turno, "noite");
    // repete a importação para conferir a estabilidade
    await requisicaoMapa(cookie, "POST", {
      acao: "importar",
      confirmar: true,
      dados: {
        versao: 1,
        turmas: [{ ...turmaPublicada, turno: "noite", ativo: true, publicado: true }],
      },
    });

    // devolve o turno original da atividade
    await requisicaoMapa(cookie, "PUT", {
      entidade: "turmas",
      id: idTurma,
      dados: { ...turmaPublicada, turno: "tarde", ativo: true, publicado: true },
    });

    // verifica a lista usada pelo painel
    const dadosAdministrativos = await fetch(`${endereco}/api/mapa?todos=1`, {
      headers: { cookie },
    });
    assert.equal(dadosAdministrativos.status, 200);
    const mapaAdministrativo = await dadosAdministrativos.json();
    assert.equal(mapaAdministrativo.turmas.filter((item) => item.id === idTurma).length, 1);
    assert.ok(mapaAdministrativo.locais.some((item) => item.numero === "214"));

    // ocupa outra sala no ano vigente para conferir o conflito em qualquer data
    const salaOcupada = (
      await requisicaoMapa(
        cookie,
        "POST",
        {
          entidade: "locais",
          dados: {
            nome: `Sala ocupada ${sufixo}`,
            tipo: "sala_aula",
            ala: "Par",
            ativo: true,
            publicado: true,
          },
        },
        201,
      )
    ).item;
    idOcupante = (
      await requisicaoMapa(
        cookie,
        "POST",
        {
          entidade: "turmas",
          dados: {
            nome: `Turma ocupante ${sufixo}`,
            ano: anoVigente(),
            turno: "tarde",
            tipo: "aula_regular",
            ativo: true,
            publicado: true,
            salaId: salaOcupada.id,
          },
        },
        201,
      )
    ).item.id;

    // rejeita a troca para uma sala que já está ocupada
    await requisicaoMapa(
      cookie,
      "PUT",
      {
        entidade: "ensalamentos",
        id: idEnsalamento,
        dados: {
          turmaAtividadeId: idTurma,
          localId: salaOcupada.id,
          turno: "tarde",
          tipo: "outro",
          observacoes: "Sala alterada pelo teste local.",
          ativo: true,
          publicado: true,
        },
      },
      409,
    );
    publico = await obterMapaPublico(`${sufixo}-troca`);
    assert.equal(publico.ensalamentos.find((item) => item.id === idEnsalamento)?.localId, idLocal);

    // volta a ligação para rascunho
    await requisicaoMapa(cookie, "PUT", {
      entidade: "ensalamentos",
      id: idEnsalamento,
      dados: {
        turmaAtividadeId: idTurma,
        localId: salaOcupada.id,
        turno: "tarde",
        tipo: "outro",
        ativo: true,
        publicado: false,
      },
    });
    publico = await obterMapaPublico(`${sufixo}-rascunho`);
    assert.ok(!publico.ensalamentos.some((item) => item.id === idEnsalamento));

    // exclui os dados temporários
    await excluirMapa(cookie, "ensalamentos", idEnsalamento);
    idEnsalamento = 0;
    // arquiva a turma publicada e confere que o histórico continua protegido
    await requisicaoMapa(cookie, "PUT", {
      entidade: "turmas",
      id: idTurma,
      dados: { ativo: false, publicado: false },
    });
    const exclusaoTurma = await fetch(`${endereco}/api/mapa?entidade=turmas&id=${idTurma}`, {
      method: "DELETE",
      headers: { cookie },
    });
    assert.equal(exclusaoTurma.status, 409);
    const turmaArquivada = await requisicaoDominio(cookie, "/api/mapa?todos=1");
    assert.equal(turmaArquivada.turmas.find((turma) => turma.id === idTurma)?.ativo, false);
    idTurma = 0;
    await excluirMapa(cookie, "locais", idLocal);
    idLocal = 0;
  } finally {
    // remove os dados que sobraram após uma falha
    if (idEnsalamento) await excluirMapaSemFalhar(cookie, "ensalamentos", idEnsalamento);
    if (idTurma) await excluirMapaSemFalhar(cookie, "turmas", idTurma);
    if (idOcupante) await excluirMapaSemFalhar(cookie, "turmas", idOcupante);
    if (idLocal) await excluirMapaSemFalhar(cookie, "locais", idLocal);
  }
}

// envia um pedido ao mapa e confere a resposta
async function requisicaoMapa(cookie, method, body, statusEsperado = 200) {
  const resposta = await fetch(`${endereco}/api/mapa`, {
    method,
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const resultado = await resposta.json();
  assert.equal(resposta.status, statusEsperado, resultado.erro || `Falha em ${method} /api/mapa`);
  return resultado;
}

// lê o mapa público sem usar o cache
async function obterMapaPublico(chave) {
  const resposta = await fetch(`${endereco}/api/mapa?teste=${encodeURIComponent(chave)}`, {
    cache: "no-store",
  });
  assert.equal(resposta.status, 200);
  return resposta.json();
}

// tenta excluir um item durante a limpeza
async function excluirMapaSemFalhar(cookie, entidade, id) {
  if (entidade === "turmas")
    await fetch(`${endereco}/api/mapa`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ entidade, id, dados: { ativo: false, publicado: false } }),
    });
  await fetch(`${endereco}/api/mapa?entidade=${entidade}&id=${id}`, {
    method: "DELETE",
    headers: { cookie },
  });
}

// exclui um item e confere o resultado
async function excluirMapa(cookie, entidade, id) {
  const resposta = await fetch(`${endereco}/api/mapa?entidade=${entidade}&id=${id}`, {
    method: "DELETE",
    headers: { cookie },
  });
  const resultado = await resposta.json();
  assert.equal(resposta.status, 200, resultado.erro || `Falha ao excluir ${entidade}`);
  assert.equal(resultado.removido, true);
}

// testa a criação, edição e exclusão de conteúdo
async function testarConteudo(cookie) {
  // cria um projeto temporário
  const titulo = `Projeto de teste ${Date.now()}`;
  const respostaCriacao = await fetch(`${endereco}/api/conteudo`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({
      tipo: "projetos",
      publicado: false,
      dados: {
        titulo,
        categoria: "Teste",
        estado: "Rascunho",
        texto: "Registro temporário do teste local.",
        link: "",
      },
    }),
  });
  assert.equal(respostaCriacao.status, 201);
  const criado = (await respostaCriacao.json()).item;
  assert.ok(criado?.id);

  // edita o projeto temporário
  const respostaEdicao = await fetch(`${endereco}/api/conteudo`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({
      id: criado.id,
      tipo: "projetos",
      publicado: false,
      dados: {
        titulo: `${titulo} editado`,
        categoria: "Teste",
        estado: "Rascunho",
        texto: "Registro temporário atualizado.",
        link: "",
      },
    }),
  });
  assert.equal(respostaEdicao.status, 200);

  // exclui o projeto temporário
  const respostaExclusao = await fetch(`${endereco}/api/conteudo?id=${criado.id}`, {
    method: "DELETE",
    headers: { cookie },
  });
  assert.equal(respostaExclusao.status, 200);
}

// confere os novos campos e a separação entre os anos sem deixar dados de teste
async function testarPublicacoes2027(cookie) {
  const criados = [];
  try {
    const dados = {
      titulo: `Notícia temporária 2027 ${Date.now()}`,
      data: "2027-02-01",
      categoria: "Teste",
      resumo: "Resumo temporário",
      conteudo: "Conteúdo temporário completo",
      imagemUrl: "/noticias/patricia-ressurreicao.jpg",
      imagemAlt: "Descrição temporária",
      creditoImagem: "Crédito temporário",
      link: "https://www.cep.pr.gov.br/",
      cor: "azul",
      destaque: false,
    };
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "POST",
      { tipo: "noticias", dados: { ...dados, imagemAlt: "" } },
      400,
    );
    const noticia = (
      await requisicaoDominio(cookie, "/api/conteudo", "POST", { tipo: "noticias", dados }, 201)
    ).item;
    criados.push(noticia.id);
    assert.ok(
      (await requisicaoPublica("/api/conteudo?tipo=noticias&ano=2027")).itens.some(
        (item) => item.id === noticia.id,
      ),
    );
    assert.ok(
      !(await requisicaoPublica("/api/conteudo?tipo=noticias&ano=2026")).itens.some(
        (item) => item.id === noticia.id,
      ),
    );
    const pagina = await fetch(`${endereco}/noticias/${noticia.id}`);
    assert.equal(pagina.status, 200);
    const html = await pagina.text();
    assert.match(html, /Descrição temporária/);
    assert.match(html, /Crédito temporário/);
    assert.match(html, /Conteúdo temporário completo/);

    // aceita lançamentos somente no exercício em andamento
    const anoAtual = anoVigente();
    const financeiro = {
      descricao: `Movimento temporário ${Date.now()}`,
      data: `${anoAtual}-03-02`,
      tipo: "entrada",
      categoria: "Teste",
      valor: 12.5,
      comprovanteUrl: "",
    };
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "POST",
      { tipo: "movimentos", dados: { ...financeiro, exemplo: true } },
      400,
    );
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "POST",
      { tipo: "movimentos", dados: { ...financeiro, data: `${anoAtual}-02-30` } },
      400,
    );
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "POST",
      { tipo: "movimentos", dados: { ...financeiro, data: `${anoAtual + 1}-03-02` } },
      400,
    );
    const movimento = (
      await requisicaoDominio(
        cookie,
        "/api/conteudo",
        "POST",
        { tipo: "movimentos", dados: financeiro },
        201,
      )
    ).item;
    criados.push(movimento.id);
    assert.ok(
      (await requisicaoPublica(`/api/conteudo?tipo=movimentos&ano=${anoAtual}`)).itens.some(
        (item) => item.id === movimento.id,
      ),
    );
    // a carga de exemplo e os testes nunca usam 1999
    assert.deepEqual(
      (await requisicaoPublica("/api/conteudo?tipo=movimentos&ano=1999")).itens,
      [],
    );
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "PUT",
      { id: movimento.id, tipo: "movimentos", dados: { ...financeiro, exemplo: true } },
      400,
    );
    await requisicaoPublica("/api/conteudo?tipo=noticias&ano=errado", 400);

    // os canais podem ser publicados e editados pelo mesmo painel
    const canal = (
      await requisicaoDominio(
        cookie,
        "/api/conteudo",
        "POST",
        {
          tipo: "canais",
          dados: {
            titulo: `Canal temporário ${Date.now()}`,
            descricao: "Descrição do canal temporário",
            link: "https://example.com/canal",
            icone: "◉",
          },
        },
        201,
      )
    ).item;
    criados.push(canal.id);
    await requisicaoDominio(cookie, "/api/conteudo", "PUT", {
      id: canal.id,
      tipo: "canais",
      dados: { ...canal.dados, link: "https://example.com/novo" },
    });
    assert.equal(
      (await requisicaoPublica("/api/conteudo?tipo=canais")).itens.find(
        (item) => item.id === canal.id,
      ).dados.link,
      "https://example.com/novo",
    );
    for (const rota of ["/contato", "/noticias?ano=2027", "/transparencia?ano=2027"]) {
      const resposta = await fetch(`${endereco}${rota}`);
      assert.equal(resposta.status, 200);
      const texto = await resposta.text();
      if (rota === "/contato") {
        assert.doesNotMatch(texto, /name="mensagem"/);
        assert.match(texto, /href="\/sugestoes"/);
      }
      if (rota.startsWith("/transparencia"))
        assert.doesNotMatch(texto, /Valores demonstrativos|primeira versão são fictícios/);
    }
    console.log("Notícias com foto, canais editáveis e publicações de 2027: OK");
  } finally {
    for (const id of criados)
      await requisicaoDominio(cookie, "/api/conteudo", "PUT", { id, acao: "arquivar" });
  }
}

async function testarDatasEPeriodos(cookie) {
  const dados = {
    titulo: `Notícia de datas ${Date.now()}`,
    data: "2024-02-29",
    categoria: "Teste",
    resumo: "Notícia temporária.",
  };
  const invalidas = [
    "2026-99-99",
    "2026-02-29",
    "2026-04-31",
    "1900-02-29",
    "2026-00-10",
    "2026-11-00",
    "10/11/2026",
    "2026-11-10T00:00:00Z",
  ];
  const antes = await requisicaoDominio(cookie, "/api/conteudo?tipo=noticias&todos=1");
  for (const data of invalidas) {
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "POST",
      { tipo: "noticias", publicado: false, dados: { ...dados, data } },
      400,
    );
  }
  assert.deepEqual(await requisicaoDominio(cookie, "/api/conteudo?tipo=noticias&todos=1"), antes);
  const noticia = (
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "POST",
      { tipo: "noticias", publicado: false, dados },
      201,
    )
  ).item;
  try {
    for (const data of invalidas) {
      await requisicaoDominio(
        cookie,
        "/api/conteudo",
        "PUT",
        { id: noticia.id, tipo: "noticias", publicado: false, dados: { ...dados, data } },
        400,
      );
    }
    const depois = await requisicaoDominio(cookie, "/api/conteudo?tipo=noticias&todos=1");
    assert.deepEqual(
      depois.itens.find((item) => item.id === noticia.id),
      noticia,
    );
    const editada = await requisicaoDominio(cookie, "/api/conteudo", "PUT", {
      id: noticia.id,
      tipo: "noticias",
      publicado: false,
      dados: { ...dados, data: "2000-02-29" },
    });
    assert.equal(editada.item.dados.data, "2000-02-29");
  } finally {
    await requisicaoDominio(cookie, `/api/conteudo?id=${noticia.id}`, "DELETE");
  }

  const evento = {
    titulo: `Evento de horários ${Date.now()}`,
    dataInicial: "2026-11-10",
    horarioInicial: "16:00",
    horarioFinal: "08:00",
    publicado: false,
  };
  for (const dataFinal of ["2026-11-10", "2026-11-09", ""]) {
    await requisicaoDominio(
      cookie,
      "/api/eventos",
      "POST",
      { dados: { ...evento, dataFinal } },
      400,
    );
  }
  const criado = (
    await requisicaoDominio(
      cookie,
      "/api/eventos",
      "POST",
      { dados: { ...evento, dataFinal: "2026-11-11" } },
      201,
    )
  ).item;
  try {
    for (const dataFinal of ["2026-11-10", "2026-11-09", ""]) {
      await requisicaoDominio(
        cookie,
        "/api/eventos",
        "PUT",
        { id: criado.id, dados: { dataFinal } },
        400,
      );
    }
    assert.deepEqual(
      (await requisicaoDominio(cookie, `/api/eventos/${criado.id}?todos=1`)).item,
      criado,
    );
    const editado = await requisicaoDominio(cookie, "/api/eventos", "PUT", {
      id: criado.id,
      dados: { dataFinal: "2026-11-10", horarioFinal: "18:00" },
    });
    assert.equal(editado.item.horarioFinal, "18:00");
  } finally {
    await requisicaoDominio(cookie, `/api/eventos?id=${criado.id}`, "DELETE");
  }
}

async function testarJsonInvalido(cookie) {
  for (const rota of ["/api/conteudo", "/api/mensagens"]) {
    for (const method of ["POST", "PUT"]) {
      for (const body of ['{"titulo":', "", "null", "[]"]) {
        const resposta = await fetch(`${endereco}${rota}`, {
          method,
          headers: {
            ...(rota === "/api/mensagens" && method === "POST" ? {} : { cookie }),
            "content-type": "application/json",
          },
          body,
        });
        assert.equal(resposta.status, 400, `${method} ${rota} deve rejeitar JSON inválido`);
        assert.match((await resposta.json()).erro, /JSON válido/);
      }
    }
  }
}

// testa o recebimento e a administração de mensagens
async function testarMensagens(cookie) {
  const inexistente = await requisicaoDominio(
    cookie,
    "/api/mensagens",
    "PUT",
    { id: 999999999, status: "respondida" },
    404,
  );
  assert.equal(inexistente.atualizado, undefined);
  // cria títulos únicos para as mensagens
  const titulo = `Mensagem de teste ${Date.now()}`;
  const tituloSemContato = `Mensagem sem contato ${Date.now()}`;
  // rejeita um contato que não é válido
  const respostaContatoInvalido = await fetch(`${endereco}/api/mensagens`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      nome: "Teste local",
      turma: "Teste",
      assunto: "Teste",
      titulo,
      mensagem: "Esta mensagem confirma a validação do contato opcional.",
      tipoContato: "email",
      contato: "email-invalido",
      anonimo: false,
      site: "",
    }),
  });
  assert.equal(respostaContatoInvalido.status, 400);

  // envia uma mensagem anônima e confirma que dados pessoais são descartados
  const respostaEnvio = await fetch(`${endereco}/api/mensagens`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      nome: "Teste local",
      turma: "Teste",
      assunto: "Teste",
      titulo,
      mensagem: "Esta mensagem temporária confirma o funcionamento do formulário.",
      tipoContato: "whatsapp",
      contato: "(41) 99999-9999",
      anonimo: true,
      site: "",
    }),
  });
  assert.equal(respostaEnvio.status, 201);

  // envia uma mensagem sem contato
  const respostaSemContato = await fetch(`${endereco}/api/mensagens`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      nome: "Teste local",
      turma: "Teste",
      assunto: "Teste",
      titulo: tituloSemContato,
      mensagem: "Esta mensagem temporária confirma que o contato é opcional.",
      tipoContato: "",
      contato: "",
      anonimo: false,
      site: "",
    }),
  });
  assert.equal(respostaSemContato.status, 201);

  // encontra as mensagens no painel
  const respostaLista = await fetch(`${endereco}/api/mensagens`, { headers: { cookie } });
  assert.equal(respostaLista.status, 200);
  const lista = (await respostaLista.json()).mensagens;
  const mensagem = lista.find((item) => item.titulo === titulo);
  assert.ok(mensagem?.id);
  assert.match(mensagem.protocolo, /^GECEP-\d{4}-\d{5,}$/);
  assert.equal(mensagem.nome, "");
  assert.equal(mensagem.turma, "");
  assert.equal(mensagem.tipoContato, "");
  assert.equal(mensagem.contato, "");
  const mensagemSemContato = lista.find((item) => item.titulo === tituloSemContato);
  assert.ok(mensagemSemContato?.id);
  assert.equal(mensagemSemContato.tipoContato, "");
  assert.equal(mensagemSemContato.contato, "");

  // busca uma mensagem pelo protocolo
  const respostaBusca = await fetch(
    `${endereco}/api/mensagens?busca=${encodeURIComponent(mensagem.protocolo)}`,
    { headers: { cookie } },
  );
  assert.equal(respostaBusca.status, 200);
  const resultadoBusca = await respostaBusca.json();
  assert.equal(resultadoBusca.total, 1);
  assert.equal(resultadoBusca.mensagens[0]?.id, mensagem.id);

  // cria mensagens extras para testar as páginas
  const idsMensagensExtras = [];
  for (let indice = 0; indice < 5; indice += 1) {
    const respostaExtra = await fetch(`${endereco}/api/mensagens`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        nome: "Teste local",
        turma: "Teste",
        assunto: "Teste",
        titulo: `Mensagem extra ${indice} ${Date.now()}`,
        mensagem: "Esta mensagem temporária confirma a paginação do painel.",
        tipoContato: "",
        contato: "",
        anonimo: false,
        site: "",
      }),
    });
    assert.equal(respostaExtra.status, 201);
    const extra = await respostaExtra.json();
    // separa o número usado para arquivar a mensagem
    idsMensagensExtras.push(Number(extra.protocolo.split("-").at(-1)));
  }

  // verifica a primeira página de mensagens
  const respostaPrimeiraPagina = await fetch(`${endereco}/api/mensagens?pagina=1`, {
    headers: { cookie },
  });
  assert.equal(respostaPrimeiraPagina.status, 200);
  const primeiraPagina = await respostaPrimeiraPagina.json();
  assert.equal(primeiraPagina.mensagens.length, 6);
  assert.ok(primeiraPagina.totalPaginas >= 2);

  // verifica a segunda página de mensagens
  const respostaSegundaPagina = await fetch(`${endereco}/api/mensagens?pagina=2`, {
    headers: { cookie },
  });
  assert.equal(respostaSegundaPagina.status, 200);
  const segundaPagina = await respostaSegundaPagina.json();
  assert.equal(segundaPagina.pagina, 2);
  assert.ok(segundaPagina.mensagens.length >= 1);

  // muda a mensagem para análise
  const respostaEstado = await fetch(`${endereco}/api/mensagens`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ id: mensagem.id, status: "em_analise" }),
  });
  assert.equal(respostaEstado.status, 200);
  const repeticao = await requisicaoDominio(cookie, "/api/mensagens", "PUT", {
    id: mensagem.id,
    status: "em_analise",
  });
  assert.equal(repeticao.atualizado, true);

  // arquiva a mensagem
  const respostaArquivamento = await fetch(`${endereco}/api/mensagens`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ id: mensagem.id, status: "arquivada" }),
  });
  assert.equal(respostaArquivamento.status, 200);

  // esconde a mensagem arquivada da lista ativa
  const respostaBuscaAtivas = await fetch(
    `${endereco}/api/mensagens?busca=${encodeURIComponent(mensagem.protocolo)}`,
    { headers: { cookie } },
  );
  assert.equal((await respostaBuscaAtivas.json()).total, 0);

  // encontra a mensagem na lista arquivada
  const respostaBuscaArquivadas = await fetch(
    `${endereco}/api/mensagens?arquivadas=1&busca=${encodeURIComponent(mensagem.protocolo)}`,
    { headers: { cookie } },
  );
  assert.equal(respostaBuscaArquivadas.status, 200);
  const resultadoArquivadas = await respostaBuscaArquivadas.json();
  assert.equal(resultadoArquivadas.total, 1);
  assert.equal(resultadoArquivadas.mensagens[0]?.status, "arquivada");

  // mesmo a administração não consegue apagar uma mensagem
  const respostaExclusao = await fetch(`${endereco}/api/mensagens?id=${mensagem.id}`, {
    method: "DELETE",
    headers: { cookie },
  });
  assert.equal(respostaExclusao.status, 405);
  const preservada = await requisicaoDominio(
    cookie,
    `/api/mensagens?status=todas&busca=${encodeURIComponent(mensagem.protocolo)}`,
  );
  assert.equal(preservada.mensagens[0]?.id, mensagem.id);

  // guarda os demais envios de teste no arquivo
  for (const id of [mensagemSemContato.id, ...idsMensagensExtras]) {
    await requisicaoDominio(cookie, "/api/mensagens", "PUT", { id, status: "arquivada" });
  }
}

// testa o envio, a leitura e a exclusão de arquivos
// testa o vínculo entre a biblioteca privada e as publicações
async function testarBiblioteca(cookie) {
  await requisicaoPublica("/api/arquivos", 401);
  await requisicaoPublica("/api/paginas", 401);
  const paginas = await requisicaoDominio(cookie, "/api/paginas");
  assert.ok(paginas.itens.some((item) => item.url === "/estatuto"));
  const upload = new FormData();
  upload.append(
    "arquivo",
    new File([await readFile("public/logo-gecep.png")], "biblioteca-http.png", {
      type: "image/png",
    }),
  );
  upload.append("visibilidade", "publica");
  const resposta = await fetch(`${endereco}/api/arquivos`, {
    method: "POST",
    headers: { cookie },
    body: upload,
  });
  assert.equal(resposta.status, 201);
  const arquivo = await resposta.json();
  assert.equal(arquivo.visibilidade, "privada");
  const criados = [];
  const dados = {
    titulo: `Notícia da biblioteca ${Date.now()}`,
    data: "2027-01-10",
    categoria: "Teste",
    resumo: "Resumo temporário",
    imagemUrl: arquivo.url,
    imagemAlt: "Logo usado no teste",
    creditoImagem: "GECEP",
    botaoInternoAtivo: true,
    botaoInternoUrl: "/estatuto",
    botaoInternoTexto: "Ver Estatuto",
    botaoExternoAtivo: true,
    botaoExternoUrl: "https://www.cep.pr.gov.br/",
    botaoExternoTexto: "Abrir site do CEP",
  };
  try {
    assert.equal((await fetch(`${endereco}${arquivo.url}`)).status, 401);
    await requisicaoDominio(cookie, arquivo.url, "PUT", { visibilidade: "publica" }, 400);
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "POST",
      { tipo: "noticias", dados: { ...dados, botaoInternoUrl: "//example.com" } },
      400,
    );
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "POST",
      { tipo: "noticias", dados: { ...dados, botaoExternoUrl: "javascript:alert(1)" } },
      400,
    );
    await requisicaoDominio(
      cookie,
      "/api/documentos-oficiais",
      "PUT",
      { chave: "estatuto", arquivoUrl: arquivo.url },
      400,
    );
    const primeiro = (
      await requisicaoDominio(
        cookie,
        "/api/conteudo",
        "POST",
        { tipo: "noticias", publicado: false, dados },
        201,
      )
    ).item;
    criados.push(primeiro.id);
    assert.equal((await fetch(`${endereco}${arquivo.url}`)).status, 401);
    await requisicaoDominio(cookie, "/api/conteudo", "PUT", {
      id: primeiro.id,
      tipo: "noticias",
      publicado: true,
      dados,
    });
    assert.equal((await fetch(`${endereco}${arquivo.url}`)).status, 200);
    await requisicaoDominio(cookie, arquivo.url, "DELETE", undefined, 409);
    const segundo = (
      await requisicaoDominio(
        cookie,
        "/api/conteudo",
        "POST",
        {
          tipo: "noticias",
          publicado: true,
          dados: { ...dados, titulo: `${dados.titulo} compartilhada` },
        },
        201,
      )
    ).item;
    criados.push(segundo.id);
    await requisicaoDominio(cookie, "/api/conteudo", "PUT", {
      id: primeiro.id,
      tipo: "noticias",
      publicado: false,
      dados,
    });
    assert.equal((await fetch(`${endereco}${arquivo.url}`)).status, 200);
    await requisicaoDominio(cookie, "/api/conteudo", "PUT", { id: segundo.id, acao: "arquivar" });
    assert.equal((await fetch(`${endereco}${arquivo.url}`)).status, 401);
    const biblioteca = await requisicaoDominio(cookie, "/api/arquivos");
    assert.ok(
      biblioteca.itens.some((item) => item.chave === arquivo.chave && item.publico === false),
    );
    const oficiais = await requisicaoPublica("/api/documentos-oficiais");
    assert.equal(oficiais.itens.length, 2);
    const catalogo = await requisicaoDominio(cookie, "/api/conteudo?tipo=documentos&todos=1");
    const estatuto = catalogo.itens.find((item) => item.dados.documentoOficial === "estatuto");
    assert.ok(estatuto);
    await requisicaoDominio(cookie, `/api/conteudo?id=${estatuto.id}`, "DELETE", undefined, 400);
    const leitor = await fetch(`${endereco}/estatuto`);
    assert.equal(leitor.status, 200);
    assert.match(await leitor.text(), /src="\/api\/documentos-oficiais\/estatuto"/);
    console.log(
      "Biblioteca privada, publicação compartilhada, PDFs protegidos e botões de notícias: OK",
    );
  } finally {
    for (const id of criados)
      await requisicaoDominio(cookie, "/api/conteudo", "PUT", { id, acao: "arquivar" });
    await requisicaoDominio(cookie, arquivo.url, "DELETE", undefined, 409);
  }
}

async function testarArquivos(cookie) {
  // rejeita um arquivo cujo tipo declarado não corresponde ao conteúdo
  const formularioFalso = new FormData();
  formularioFalso.append(
    "arquivo",
    new File(["não é uma imagem"], "falso.png", { type: "image/png" }),
  );
  const respostaFalsa = await fetch(`${endereco}/api/arquivos`, {
    method: "POST",
    headers: { cookie },
    body: formularioFalso,
  });
  assert.equal(respostaFalsa.status, 400);

  // prepara uma imagem para o envio
  const bytes = await readFile("public/logo-gecep.png");
  const formulario = new FormData();
  // adiciona a imagem ao formulário
  formulario.append("arquivo", new File([bytes], "logo-teste.png", { type: "image/png" }));

  // envia a imagem ao servidor
  const respostaEnvio = await fetch(`${endereco}/api/arquivos`, {
    method: "POST",
    headers: { cookie },
    body: formulario,
  });
  assert.equal(respostaEnvio.status, 201);
  const arquivo = await respostaEnvio.json();
  assert.ok(arquivo.url && arquivo.chave);

  // um upload solto continua privado mesmo que a pessoa conheça o endereço
  assert.equal((await fetch(`${endereco}${arquivo.url}`)).status, 401);
  const respostaLeitura = await fetch(`${endereco}${arquivo.url}`, { headers: { cookie } });
  assert.equal(respostaLeitura.status, 200);
  assert.match(respostaLeitura.headers.get("content-type") ?? "", /image\/png/);

  // exclui a imagem enviada
  const respostaExclusao = await fetch(
    `${endereco}/api/arquivos/${encodeURIComponent(arquivo.chave)}`,
    {
      method: "DELETE",
      headers: { cookie },
    },
  );
  assert.equal(respostaExclusao.status, 200);

  // um anexo privado continua protegido mesmo para quem conhece sua url
  const formularioPrivado = new FormData();
  formularioPrivado.append("arquivo", new File([bytes], "logo-privado.png", { type: "image/png" }));
  formularioPrivado.append("visibilidade", "privada");
  const respostaEnvioPrivado = await fetch(`${endereco}/api/arquivos`, {
    method: "POST",
    headers: { cookie },
    body: formularioPrivado,
  });
  assert.equal(respostaEnvioPrivado.status, 201);
  const privado = await respostaEnvioPrivado.json();
  assert.equal(privado.visibilidade, "privada");
  try {
    const leituraSemSessao = await fetch(`${endereco}${privado.url}`);
    assert.equal(leituraSemSessao.status, 401);
    const leituraComSessao = await fetch(`${endereco}${privado.url}`, { headers: { cookie } });
    assert.equal(leituraComSessao.status, 200);
    assert.equal(leituraComSessao.headers.get("cache-control"), "private, no-store");
  } finally {
    await fetch(`${endereco}/api/arquivos/${encodeURIComponent(privado.chave)}`, {
      method: "DELETE",
      headers: { cookie },
    });
  }

  // duas publicações podem usar o mesmo arquivo sem liberar um rascunho
  const formularioCompartilhado = new FormData();
  formularioCompartilhado.append(
    "arquivo",
    new File([bytes], "capa-compartilhada.png", { type: "image/png" }),
  );
  formularioCompartilhado.append("visibilidade", "privada");
  const envioCompartilhado = await fetch(`${endereco}/api/arquivos`, {
    method: "POST",
    headers: { cookie },
    body: formularioCompartilhado,
  });
  assert.equal(envioCompartilhado.status, 201);
  const compartilhado = await envioCompartilhado.json();
  let eventoOrigem = 0;
  let eventoCopia = 0;
  try {
    const sufixo = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1_000_000)}`;
    const origem = await requisicaoDominio(
      cookie,
      "/api/eventos",
      "POST",
      {
        dados: {
          titulo: `Evento com capa compartilhada ${sufixo}`,
          dataInicial: "2099-11-01",
          situacao: "proximo",
          imagemCapaUrl: compartilhado.url,
          publicado: true,
          ativo: true,
        },
      },
      201,
    );
    eventoOrigem = origem.item.id;
    assert.equal((await fetch(`${endereco}${compartilhado.url}`)).status, 200);

    await requisicaoDominio(
      cookie,
      "/api/eventos",
      "POST",
      { acao: "duplicar", id: eventoOrigem },
      400,
    );
    const copia = await requisicaoDominio(
      cookie,
      "/api/eventos",
      "POST",
      {
        dados: {
          titulo: `Rascunho com capa compartilhada ${sufixo}`,
          imagemCapaUrl: compartilhado.url,
          publicado: false,
        },
      },
      201,
    );
    eventoCopia = copia.item.id;
    assert.equal(copia.item.publicado, false);
    assert.equal(
      (await fetch(`${endereco}${compartilhado.url}`)).status,
      200,
      "Um rascunho não pode privatizar a capa de outro evento publicado.",
    );

    await requisicaoDominio(cookie, `/api/eventos?id=${eventoOrigem}`, "DELETE");
    assert.equal(
      (await fetch(`${endereco}${compartilhado.url}`)).status,
      401,
      "O arquivo de um evento arquivado deve sair do acesso público.",
    );

    await requisicaoDominio(cookie, "/api/eventos", "PUT", {
      id: eventoOrigem,
      dados: { publicado: false },
    });
    assert.equal(
      (await fetch(`${endereco}${compartilhado.url}`)).status,
      401,
      "Sem referências públicas restantes, a chave deve voltar a ser privada.",
    );
  } finally {
    if (eventoCopia) await despublicarEArquivarSemFalhar(cookie, "/api/eventos", eventoCopia);
    if (eventoOrigem) await despublicarEArquivarSemFalhar(cookie, "/api/eventos", eventoOrigem);
    await fetch(`${endereco}/api/arquivos/${encodeURIComponent(compartilhado.chave)}`, {
      method: "DELETE",
      headers: { cookie },
    });
  }
}

// verifica rascunho destaque arquivamento e senha na exclusão definitiva
async function testarGestaoNoticias(cookie) {
  const titulo = `Notícia temporária da gestão ${Date.now()}`;
  const rascunho = (
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "POST",
      { tipo: "noticias", publicado: false, dados: { titulo } },
      201,
    )
  ).item;
  const id = rascunho.id;
  try {
    assert.equal(rascunho.dados.jaPublicada, false);
    const ano = rascunho.dados.data.slice(0, 4);
    assert.ok(
      (
        await requisicaoDominio(
          cookie,
          `/api/conteudo?tipo=noticias&todos=1&visao=rascunhos&ano=${ano}`,
        )
      ).itens.some((item) => item.id === id),
    );
    const dados = {
      ...rascunho.dados,
      categoria: "Teste",
      resumo: "Registro temporário para conferir as proteções",
      destaque: true,
    };
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "PUT",
      { id, tipo: "noticias", publicado: true, dados },
      400,
    );
    const publicada = (
      await requisicaoDominio(cookie, "/api/conteudo", "PUT", {
        id,
        tipo: "noticias",
        publicado: true,
        dados: { ...dados, destaqueAte: "2199-12-31" },
      })
    ).item;
    assert.equal(publicada.dados.jaPublicada, true);
    assert.ok(
      (
        await requisicaoDominio(cookie, "/api/conteudo?tipo=noticias&todos=1&visao=destaques")
      ).itens.some((item) => item.id === id),
    );
    await requisicaoDominio(cookie, "/api/conteudo", "PUT", {
      id,
      tipo: "noticias",
      publicado: true,
      dados: { ...publicada.dados, destaque: false },
    });
    assert.ok(
      !(
        await requisicaoDominio(cookie, "/api/conteudo?tipo=noticias&todos=1&visao=destaques")
      ).itens.some((item) => item.id === id),
    );
    assert.ok(
      (await requisicaoPublica("/api/conteudo?tipo=noticias")).itens.some((item) => item.id === id),
    );
    await requisicaoDominio(
      cookie,
      `/api/conteudo?id=${id}`,
      "DELETE",
      { senha: "senha errada do teste" },
      409,
    );
    const arquivada = (
      await requisicaoDominio(cookie, "/api/conteudo", "PUT", {
        id,
        tipo: "noticias",
        publicado: false,
        dados: { ...publicada.dados, jaPublicada: false, destaque: false },
      })
    ).item;
    assert.equal(arquivada.dados.jaPublicada, true);
    assert.ok(
      (
        await requisicaoDominio(
          cookie,
          `/api/conteudo?tipo=noticias&todos=1&visao=arquivadas&ano=${ano}`,
        )
      ).itens.some((item) => item.id === id),
    );
    assert.ok(
      !(await requisicaoPublica("/api/conteudo?tipo=noticias")).itens.some(
        (item) => item.id === id,
      ),
    );
    await requisicaoDominio(cookie, `/api/conteudo?id=${id}`, "DELETE", {}, 409);
    await requisicaoDominio(
      cookie,
      "/api/conteudo",
      "PUT",
      {
        id,
        tipo: "projetos",
        dados: { titulo, categoria: "Teste", estado: "Planejado", texto: "Teste" },
      },
      400,
    );
    const outro = (
      await requisicaoDominio(
        cookie,
        "/api/conteudo",
        "POST",
        { tipo: "noticias", publicado: false, dados: { titulo: `${titulo} rascunho` } },
        201,
      )
    ).item;
    const exclusao = await fetch(`${endereco}/api/conteudo?id=${outro.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    assert.equal(exclusao.status, 200);
    console.log("Gestão de notícias: rascunhos, destaque, arquivo e proteção do histórico: OK");
  } finally {
    await requisicaoDominio(cookie, "/api/conteudo", "PUT", { id, acao: "arquivar" });
  }
}
