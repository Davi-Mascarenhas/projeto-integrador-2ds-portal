// verifica atas, integrantes e anexos em um banco isolado do site em desenvolvimento
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getPlatformProxy } from "wrangler";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { dataDoPortal } from "../app/conteudo/periodos.ts";

test("as atas preservam os membros da equipe e salvam seus anexos sem publicações incompletas", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    for (const arquivo of (await readdir("drizzle")).filter((nome) => nome.endsWith(".sql")).sort())
      sqlite.exec(await readFile(`drizzle/${arquivo}`, "utf8"));
    const preparar = (sql, valores = []) => ({
      bind: (...recebidos) => preparar(sql, recebidos),
      async first(coluna) {
        const linha = sqlite.prepare(sql).get(...valores) ?? null;
        return coluna ? linha?.[coluna] : linha;
      },
      async all() {
        return {
          results: sqlite.prepare(sql).all(...valores),
          success: true,
          meta: { changes: sqlite.prepare("SELECT changes() AS total").get().total },
        };
      },
      async run() {
        const resultado = sqlite.prepare(sql).run(...valores);
        return {
          success: true,
          meta: { changes: resultado.changes, last_row_id: Number(resultado.lastInsertRowid) },
        };
      },
    });
    const d1 = {
      prepare: preparar,
      async batch(comandos) {
        sqlite.exec("SAVEPOINT lote");
        try {
          const resultados = [];
          for (const comando of comandos) resultados.push(await comando.all());
          sqlite.exec("RELEASE lote");
          return resultados;
        } catch (erro) {
          sqlite.exec("ROLLBACK TO lote; RELEASE lote");
          throw erro;
        }
      },
    };
    const objetos = new Map();
    const bucket = {
      async put(chave, bytes, metadados) {
        objetos.set(chave, { bytes: new Uint8Array(bytes), ...metadados });
      },
      async head(chave) {
        return this.get(chave);
      },
      async get(chave) {
        const item = objetos.get(chave);
        return item
          ? {
              ...item,
              body: item.bytes,
              httpEtag: "teste",
              arrayBuffer: async () => item.bytes.buffer,
              writeHttpMetadata(headers) {
                headers.set("content-type", item.httpMetadata?.contentType || "text/plain");
              },
            }
          : null;
      },
      async list() {
        return {
          objects: [...objetos].map(([key, item]) => ({
            key,
            size: item.bytes.length,
            uploaded: new Date(),
            ...item,
          })),
          truncated: false,
        };
      },
      async delete(chave) {
        objetos.delete(chave);
      },
    };
    const { default: worker } = await import(
      `../dist/server/index.js?reunioes-equipe=${Date.now()}`
    );
    const senha = "senha.admin*2026.teste";
    const ambiente = {
      DB: d1,
      BUCKET: bucket,
      ADMIN_LOGIN: "admin",
      ADMIN_PASSWORD: senha,
      SESSION_SECRET: "segredo exclusivo das atas e presenças em teste",
      ASSETS: { fetch: async () => new Response("", { status: 404 }) },
    };
    const jar = new Map();
    async function chamar(
      caminho,
      {
        method = "GET",
        corpo,
        formulario,
        arquivo,
        esperado = 200,
        autenticado = true,
        cookies = jar,
      } = {},
    ) {
      const headers = {
        origin: "http://localhost",
        ...(autenticado
          ? { cookie: [...cookies].map(([nome, valor]) => `${nome}=${valor}`).join("; ") }
          : {}),
      };
      if (corpo) headers["content-type"] = "application/json";
      if (formulario) headers["content-type"] = "application/x-www-form-urlencoded";
      const resposta = await worker.fetch(
        new Request(`http://localhost${caminho}`, {
          method,
          headers,
          body:
            arquivo ||
            (formulario
              ? new URLSearchParams(formulario)
              : corpo
                ? JSON.stringify(corpo)
                : undefined),
        }),
        ambiente,
        { waitUntil() {}, passThroughOnException() {} },
      );
      assert.equal(
        resposta.status,
        esperado,
        `${method} ${caminho}: ${resposta.status === esperado ? "" : await resposta.clone().text()}`,
      );
      for (const cookie of resposta.headers.getSetCookie()) {
        const [nome, ...valor] = cookie.split(";")[0].split("=");
        cookies.set(nome, valor.join("="));
      }
      return resposta;
    }
    await chamar("/api/login", {
      method: "POST",
      formulario: { login: "admin", senha, geral: "1", returnTo: "/painel" },
      esperado: 303,
    });
    const total = (tabela) => sqlite.prepare(`SELECT COUNT(*) AS total FROM ${tabela}`).get().total;
    async function membro(nome, cargoChave, vaga, publicado = true) {
      return (
        await (
          await chamar("/api/conteudo", {
            method: "POST",
            esperado: 201,
            corpo: {
              tipo: "membros",
              publicado,
              dados: {
                nome,
                cargoChave,
                vaga,
                turno: "manha",
                diretoria: "Equipe fictícia",
                turma: "1A",
                biografia: "Integrante do teste isolado",
                fotoUrl: "",
                contato: "",
              },
            },
          })
        ).json()
      ).item;
    }
    const diretorUm = await membro("Nome original da diretoria 1", "esportes", "diretor-1");
    const diretorDois = await membro("Nome original da diretoria 2", "esportes", "diretor-2");
    const pessoaPrivada = await membro("Nome ainda privado", "presidente", "titular", false);
    const presenca = (item) => ({
      membroId: item.id,
      cargoChave: item.dados.cargoChave,
      vaga: item.dados.vaga,
    });
    const dados = {
      titulo: "Ata completa do teste isolado",
      slug: "ata-completa-teste-isolado",
      tipo: "interna_gecep",
      data: "2026-11-06",
      horarioInicial: "09:00",
      horarioFinal: "10:30",
      local: "Sala fictícia de reuniões",
      turno: "manha",
      niveisEnsino: ["fundamental", "medio"],
      descricaoCurta: "Descrição curta preservada",
      responsaveis: "Responsáveis preservados",
      pauta: "Pauta pública preservada",
      pautaInterna: "Pauta interna preservada",
      discussoes: "Assuntos discutidos preservados",
      resumo: "Resumo público preservado",
      decisoes: "Decisões preservadas",
      propostas: "Propostas preservadas",
      encaminhamentos: "Encaminhamentos preservados",
      ata: "Ata completa preservada",
      transcricao: "Transcrição preservada",
      observacoesPublicas: "Observações públicas preservadas",
      observacoesInternas: "Observações internas preservadas",
      situacao: "encerrada",
      publicado: true,
      quantidadeParticipantesPublicada: true,
    };

    // nenhuma ata é criada quando um integrante ainda não existe ou não está publicado
    const antes = total("reunioes");
    for (const membroInvalido of [
      { membroId: 999999, cargoChave: "esportes", vaga: "diretor-1" },
      presenca(pessoaPrivada),
    ]) {
      const resposta = await chamar("/api/reunioes", {
        method: "POST",
        esperado: 400,
        corpo: { dados: { ...dados, membrosGecepPresentes: [membroInvalido] } },
      });
      assert.match((await resposta.json()).erro, /Equipe/);
      assert.equal(total("reunioes"), antes);
    }

    // o servidor usa os dois nomes da equipe e ignora nomes enviados pelo navegador
    const criada = (
      await (
        await chamar("/api/reunioes", {
          method: "POST",
          esperado: 201,
          corpo: {
            dados: {
              ...dados,
              membrosGecepPresentes: [
                { ...presenca(diretorUm), nome: "Nome adulterado", cargo: "Cargo adulterado" },
                presenca(diretorDois),
              ],
            },
          },
        })
      ).json()
    ).item;
    assert.deepEqual(
      criada.membrosGecepPresentes.map((item) => item.nome),
      ["Nome original da diretoria 1", "Nome original da diretoria 2"],
    );
    assert.equal(criada.membrosGecepPresentes[0].cargo.includes("Esporte"), true);
    const completa = (await (await chamar(`/api/reunioes/${criada.id}?todos=1`)).json()).item;
    for (const [campo, valor] of Object.entries(dados))
      assert.deepEqual(completa[campo], valor, `o campo antigo ${campo} deve ser preservado`);
    const publica = await (
      await chamar(`/api/reunioes/${criada.slug}`, { autenticado: false })
    ).json();
    assert.deepEqual(
      publica.item.membrosGecepPresentes.map((item) => item.nome),
      criada.membrosGecepPresentes.map((item) => item.nome),
    );
    assert.equal("pautaInterna" in publica.item, false);
    assert.equal("observacoesInternas" in publica.item, false);

    // alterações e exclusões da equipe não reescrevem uma ata que já foi publicada
    await chamar("/api/conteudo", {
      method: "PUT",
      corpo: {
        id: diretorUm.id,
        tipo: "membros",
        publicado: true,
        dados: { ...diretorUm.dados, nome: "Nome da nova gestão" },
      },
    });
    await chamar(`/api/conteudo?id=${diretorDois.id}`, { method: "DELETE", esperado: 409 });
    await chamar("/api/conteudo", {
      method: "PUT",
      corpo: { id: diretorDois.id, acao: "arquivar" },
    });
    await chamar(`/api/conteudo?id=${diretorDois.id}`, { method: "DELETE", esperado: 409 });
    await chamar("/api/reunioes", {
      method: "PUT",
      corpo: {
        id: criada.id,
        versao: criada.versao,
        dados: { resumo: "Somente o resumo foi revisado" },
      },
    });
    const historica = (await (await chamar(`/api/reunioes/${criada.id}?todos=1`)).json()).item;
    assert.deepEqual(
      historica.membrosGecepPresentes.map((item) => item.nome),
      ["Nome original da diretoria 1", "Nome original da diretoria 2"],
    );
    assert.deepEqual(
      historica.membrosGecepPresentes.map((item) => item.vaga),
      ["diretor-1", "diretor-2"],
    );

    // um rascunho precisa rever o integrante retirado da equipe antes de publicar
    const apoio = await membro("Apoio antes da publicação", "apoio", "apoio");
    const rascunho = (
      await (
        await chamar("/api/reunioes", {
          method: "POST",
          esperado: 201,
          corpo: {
            dados: {
              ...dados,
              titulo: "Ata em preparo",
              slug: "ata-em-preparo",
              publicado: false,
              membrosGecepPresentes: [presenca(apoio)],
            },
          },
        })
      ).json()
    ).item;
    await chamar(`/api/conteudo?id=${apoio.id}`, { method: "DELETE", esperado: 409 });
    await chamar("/api/conteudo", { method: "PUT", corpo: { id: apoio.id, acao: "arquivar" } });
    await chamar(`/api/conteudo?id=${apoio.id}`, { method: "DELETE", esperado: 409 });
    await chamar("/api/reunioes", {
      method: "PUT",
      esperado: 400,
      corpo: { id: rascunho.id, versao: rascunho.versao, dados: { publicado: true } },
    });
    assert.equal(
      sqlite.prepare("SELECT publicado FROM reunioes WHERE id = ?").get(rascunho.id).publicado,
      0,
    );
    const antesDuplicar = total("reunioes");
    await chamar("/api/reunioes", {
      method: "POST",
      esperado: 400,
      corpo: { acao: "duplicar", id: criada.id },
    });
    assert.equal(total("reunioes"), antesDuplicar);

    // cada upload entra na biblioteca ainda privado antes de ser ligado à ata
    async function enviar(nome) {
      const formulario = new FormData();
      formulario.set(
        "arquivo",
        new File([`conteúdo fictício de ${nome}`], nome, { type: "text/plain" }),
      );
      const upload = await (
        await chamar("/api/arquivos", { method: "POST", arquivo: formulario, esperado: 201 })
      ).json();
      const biblioteca = await (await chamar("/api/arquivos")).json();
      assert.equal(
        biblioteca.itens.some((item) => item.chave === upload.chave && item.publico === false),
        true,
      );
      await chamar(upload.url, { autenticado: false, esperado: 401 });
      return upload;
    }
    const direto = await enviar("anexo-enviado-na-ata.txt");
    const biblioteca = await enviar("anexo-escolhido-na-biblioteca.txt");
    const documento = (arquivo, publicado = true) => ({
      titulo: arquivo.nome,
      tipo: "anexo",
      descricao: "Anexo fictício",
      arquivoUrl: arquivo.url,
      linkExterno: "",
      data: "2026-11-06",
      ordem: 1,
      publicado,
    });

    // uma falha em qualquer documento cancela o cadastro inteiro e a edição inteira
    const quantidades = { reunioes: total("reunioes"), documentos: total("documentos_reuniao") };
    await chamar("/api/reunioes", {
      method: "POST",
      esperado: 400,
      corpo: {
        dados: {
          ...dados,
          titulo: "Ata com anexo inválido",
          slug: "ata-anexo-invalido",
          documentosNovos: [documento(direto), { titulo: "Sem arquivo" }],
        },
      },
    });
    assert.equal(total("reunioes"), quantidades.reunioes);
    assert.equal(total("documentos_reuniao"), quantidades.documentos);
    await chamar("/api/reunioes", {
      method: "PUT",
      esperado: 400,
      corpo: {
        id: criada.id,
        dados: {
          resumo: "Não pode ser salvo",
          documentosNovos: [documento(direto), { titulo: "Sem arquivo" }],
        },
      },
    });
    assert.equal(
      sqlite.prepare("SELECT resumo FROM reunioes WHERE id = ?").get(criada.id).resumo,
      "Somente o resumo foi revisado",
    );
    assert.equal(total("documentos_reuniao"), quantidades.documentos);

    // um endereço sem objeto no armazenamento também impede qualquer gravação
    const inexistente = {
      ...documento(direto),
      titulo: "Arquivo que não existe",
      arquivoUrl: "/api/arquivos/inexistente.txt",
    };
    await chamar("/api/reunioes", {
      method: "POST",
      esperado: 400,
      corpo: {
        dados: {
          ...dados,
          titulo: "Ata com arquivo inexistente",
          slug: "ata-arquivo-inexistente",
          documentosNovos: [documento(direto), inexistente],
        },
      },
    });
    assert.equal(total("reunioes"), quantidades.reunioes);
    assert.equal(total("documentos_reuniao"), quantidades.documentos);
    await chamar("/api/reunioes", {
      method: "PUT",
      esperado: 400,
      corpo: {
        id: criada.id,
        dados: {
          resumo: "Não pode salvar arquivo inexistente",
          documentosNovos: [documento(direto), inexistente],
        },
      },
    });
    assert.equal(
      sqlite.prepare("SELECT resumo FROM reunioes WHERE id = ?").get(criada.id).resumo,
      "Somente o resumo foi revisado",
    );
    assert.equal(total("documentos_reuniao"), quantidades.documentos);

    // o formulário de anexos também precisa conferir o arquivo antes de gravar
    await chamar("/api/reunioes", {
      method: "POST",
      esperado: 400,
      corpo: { entidade: "documentos", reuniaoId: criada.id, dados: inexistente },
    });
    assert.equal(total("documentos_reuniao"), quantidades.documentos);
    const anexoIndividual = (
      await (
        await chamar("/api/reunioes", {
          method: "POST",
          esperado: 201,
          corpo: { entidade: "documentos", reuniaoId: criada.id, dados: documento(direto, false) },
        })
      ).json()
    ).item;
    await chamar("/api/reunioes", {
      method: "PUT",
      corpo: {
        entidade: "documentos",
        id: anexoIndividual.id,
        dados: { titulo: "Título revisado sem trocar o arquivo" },
      },
    });
    const anexoAntes = sqlite
      .prepare("SELECT * FROM documentos_reuniao WHERE id = ?")
      .get(anexoIndividual.id);
    assert.equal(anexoAntes.arquivo_url, direto.url);
    assert.equal(anexoAntes.titulo, "Título revisado sem trocar o arquivo");
    await chamar("/api/reunioes", {
      method: "PUT",
      esperado: 400,
      corpo: {
        entidade: "documentos",
        id: anexoIndividual.id,
        dados: { ...inexistente, titulo: "Não pode substituir o anexo anterior" },
      },
    });
    assert.deepEqual(
      sqlite.prepare("SELECT * FROM documentos_reuniao WHERE id = ?").get(anexoIndividual.id),
      anexoAntes,
    );

    // o nome alternativo da chave recebe as mesmas verificações antes de salvar
    const chaveInexistente = {
      ...documento(direto),
      arquivoUrl: "https://example.com/anexo",
      chave: "arquivo-inexistente-pelo-alias.txt",
    };
    const antesAlias = total("documentos_reuniao");
    await chamar("/api/reunioes", {
      method: "POST",
      esperado: 400,
      corpo: { entidade: "documentos", reuniaoId: criada.id, dados: chaveInexistente },
    });
    assert.equal(total("documentos_reuniao"), antesAlias);
    await chamar("/api/reunioes", {
      method: "POST",
      esperado: 400,
      corpo: {
        dados: {
          ...dados,
          titulo: "Ata com chave inválida",
          slug: "ata-chave-invalida",
          documentosNovos: [chaveInexistente],
        },
      },
    });
    assert.equal(total("reunioes"), quantidades.reunioes);
    assert.equal(total("documentos_reuniao"), antesAlias);

    // o mesmo vínculo permite usar um arquivo recém enviado ou escolhido da biblioteca
    const comAnexos = (
      await (
        await chamar("/api/reunioes", {
          method: "POST",
          esperado: 201,
          corpo: {
            dados: {
              ...dados,
              titulo: "Ata com anexos",
              slug: "ata-com-anexos",
              documentosNovos: [documento(direto), documento(biblioteca)],
            },
          },
        })
      ).json()
    ).item;
    const detalheAnexos = await (
      await chamar(`/api/reunioes/${comAnexos.slug}`, { autenticado: false })
    ).json();
    assert.deepEqual(
      detalheAnexos.documentos.map((item) => item.arquivoUrl),
      [direto.url, biblioteca.url],
    );
    await chamar(direto.url, { autenticado: false });
    await chamar(biblioteca.url, { autenticado: false });
    const listaPublicada = (await (await chamar("/api/arquivos")).json()).itens;
    for (const arquivo of [direto, biblioteca])
      assert.equal(listaPublicada.find((item) => item.chave === arquivo.chave).publico, true);

    // anexar ao rascunho não libera o arquivo para os visitantes
    const privado = await enviar("anexo-de-rascunho.txt");
    const ataPrivada = (
      await (
        await chamar("/api/reunioes", {
          method: "POST",
          esperado: 201,
          corpo: {
            dados: {
              ...dados,
              titulo: "Ata privada com anexo",
              slug: "ata-privada-anexo",
              publicado: false,
              documentosNovos: [documento(privado)],
            },
          },
        })
      ).json()
    ).item;
    await chamar(`/api/reunioes/${ataPrivada.slug}`, { autenticado: false, esperado: 404 });
    await chamar(privado.url, { autenticado: false, esperado: 401 });
    assert.equal(
      (await (await chamar("/api/arquivos")).json()).itens.find(
        (item) => item.chave === privado.chave,
      ).publico,
      false,
    );
    await chamar(`/api/reunioes?id=${comAnexos.id}`, { method: "DELETE" });
    for (const arquivo of [direto, biblioteca])
      await chamar(arquivo.url, { autenticado: false, esperado: 401 });

    // uma diretoria não pode usar o nome alternativo da chave para publicar arquivos de outra área
    const credencialEsportes = await (
      await chamar("/api/acessos", {
        method: "POST",
        esperado: 201,
        corpo: {
          cargo: "esportes",
          login: "esportesatas",
          nome: "Diretoria fictícia de esportes",
          senhaAtual: senha,
          confirmado: true,
        },
      })
    ).json();
    await chamar("/api/cargos", {
      method: "PUT",
      corpo: {
        cargo: "esportes",
        editar: ["reunioes", "arquivos"],
        consultar: [],
        senhaAtual: senha,
        confirmado: true,
      },
    });
    const cookiesEsportes = new Map();
    await chamar("/api/login", {
      method: "POST",
      esperado: 303,
      cookies: cookiesEsportes,
      formulario: {
        login: credencialEsportes.login,
        senha: credencialEsportes.senha,
        geral: "0",
        returnTo: "/painel",
      },
    });
    const ataEsportes = (
      await (
        await chamar("/api/reunioes", {
          method: "POST",
          esperado: 201,
          cookies: cookiesEsportes,
          corpo: {
            dados: { ...dados, titulo: "Ata própria de esportes", slug: "ata-propria-esportes" },
          },
        })
      ).json()
    ).item;
    assert.equal(ataEsportes.areaResponsavel, "esportes");
    const chaveSocial = "arquivo-privado-da-diretoria-social.txt";
    await bucket.put(chaveSocial, new TextEncoder().encode("arquivo privado de outra diretoria"), {
      httpMetadata: { contentType: "text/plain" },
      customMetadata: {
        areaResponsavel: "social",
        visibilidade: "privada",
        nome: "Arquivo social privado",
      },
    });
    const documentoOutraArea = {
      titulo: "Não pode publicar este arquivo",
      tipo: "anexo",
      arquivoUrl: "https://example.com/endereco-externo",
      chave: chaveSocial,
      publicado: true,
    };
    const antesArquivoOutraArea = {
      reunioes: total("reunioes"),
      documentos: total("documentos_reuniao"),
    };
    const negadoIndividual = await chamar("/api/reunioes", {
      method: "POST",
      esperado: 403,
      cookies: cookiesEsportes,
      corpo: { entidade: "documentos", reuniaoId: ataEsportes.id, dados: documentoOutraArea },
    });
    assert.match((await negadoIndividual.json()).erro, /privado de outra área/);
    const negadoPublicacao = await chamar("/api/reunioes", {
      method: "POST",
      esperado: 403,
      cookies: cookiesEsportes,
      corpo: {
        dados: {
          ...dados,
          titulo: "Ata que não pode usar arquivo social",
          slug: "ata-arquivo-social-negado",
          documentosNovos: [documentoOutraArea],
        },
      },
    });
    assert.match((await negadoPublicacao.json()).erro, /privado de outra área/);
    assert.deepEqual(
      { reunioes: total("reunioes"), documentos: total("documentos_reuniao") },
      antesArquivoOutraArea,
    );
    assert.equal(objetos.get(chaveSocial).customMetadata.visibilidade, "privada");
    assert.equal(sqlite.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  } finally {
    sqlite.close();
  }
});

// a gestão aparece com os dois nomes e a ata guarda os nomes daquele dia
test("a gestão mostra o nome de exibição e o completo na página e na ata", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { chamar, sqlite } = portal;
    const publico = { jar: new Map() };
    const enviar = async (rota, method, corpo, esperado = 200) =>
      (await (await chamar(rota, { method, corpo, esperado })).json()).item;
    const membro = (nome, cargoChave, vaga, outros = {}) =>
      enviar(
        "/api/conteudo",
        "POST",
        {
          tipo: "membros",
          publicado: true,
          dados: { nome, cargoChave, vaga, turno: "manha", turma: "1A", biografia: "", ...outros },
        },
        201,
      );
    const cartao = (html, nome) => {
      const cartoes = html.match(/<article class="cartao-integrante">.*?<\/article>/gs) || [];
      const achados = cartoes.filter((item) => item.includes(nome));
      assert.equal(achados.length, 1, nome);
      return achados[0];
    };
    const vezes = (texto, trecho) => texto.split(trecho).length - 1;
    const ana = await membro("Ana Clara Souza", "presidente", "titular", {
      nomeExibicao: "  Ana ",
    });
    const antigo = await membro("Bruno Lima Prado", "vice-presidente", "titular");
    const igual = await membro("Caio Reis Nunes", "apoio", "apoio", {
      nomeExibicao: "Caio Reis Nunes",
    });
    assert.equal("nomeExibicao" in antigo.dados, false);

    const html = await (await chamar("/gestao", publico)).text();
    const daAna = cartao(html, "Ana Clara Souza");
    assert.match(daAna, /<h4><button[^>]*>Ana<\/button><\/h4>/);
    assert.ok(daAna.indexOf(">Ana<") < daAna.indexOf(">Ana Clara Souza<"));
    // quem tem um nome só continua com ele no título e sem repetição
    for (const nome of ["Bruno Lima Prado", "Caio Reis Nunes"]) {
      const unico = cartao(html, nome);
      assert.match(unico, new RegExp(`<h4><button[^>]*>${nome}</button></h4>`));
      assert.equal(vezes(unico, `>${nome}<`), 1);
    }

    await enviar(
      "/api/conteudo",
      "POST",
      {
        tipo: "membros",
        publicado: false,
        dados: { nome: "Nome", nomeExibicao: "a".repeat(181), cargoChave: "apoio", vaga: "apoio" },
      },
      400,
    );

    // a ata usa os nomes do cadastro e ignora os enviados pelo navegador
    const presente = (item) => ({
      membroId: item.id,
      cargoChave: item.dados.cargoChave,
      vaga: item.dados.vaga,
      nomeExibicao: "Nome adulterado",
    });
    const reuniao = await enviar(
      "/api/reunioes",
      "POST",
      {
        dados: {
          titulo: "Ata com dois nomes",
          tipo: "representantes",
          data: dataDoPortal(),
          publicado: true,
          membrosGecepPresentes: [ana, antigo, igual].map(presente),
        },
      },
      201,
    );
    const ata = async () =>
      (await (await chamar(`/api/reunioes/${reuniao.id}`, publico)).json()).item
        .membrosGecepPresentes;
    const retrato = await ata();
    assert.deepEqual(
      retrato.map((item) => [item.nome, item.nomeExibicao]),
      [
        ["Ana Clara Souza", "Ana"],
        ["Bruno Lima Prado", undefined],
        ["Caio Reis Nunes", "Caio Reis Nunes"],
      ],
    );
    await enviar("/api/conteudo", "PUT", {
      id: ana.id,
      tipo: "membros",
      publicado: true,
      dados: { ...ana.dados, nome: "Ana Souza Prado", nomeExibicao: "Aninha" },
    });
    await enviar("/api/reunioes", "PUT", { id: reuniao.id, dados: { resumo: "Resumo revisado" } });
    assert.deepEqual(await ata(), retrato);
    assert.match(await (await chamar("/gestao", publico)).text(), />Aninha</);

    // a ficha publicada só sai do ar e continua salva
    await chamar(`/api/conteudo?id=${ana.id}`, { method: "DELETE", esperado: 409 });
    await chamar("/api/conteudo", { method: "PUT", corpo: { id: ana.id, acao: "arquivar" } });
    const guardado = sqlite.prepare("SELECT * FROM conteudos WHERE id = ?").get(ana.id);
    assert.equal(guardado.publicado, 0);
    assert.equal(JSON.parse(guardado.dados_json).nome, "Ana Souza Prado");
    assert.equal(JSON.parse(guardado.dados_json).nomeExibicao, "Aninha");
  } finally {
    await portal.fechar();
  }
});

// a presença mantém tudo o que a gestão liberou e troca somente o nome completo
test("as presenças públicas não mostram o nome completo dos estudantes", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { chamar, sqlite } = portal;
    const publico = { jar: new Map() };
    const enviar = async (rota, method, corpo, esperado = 200) =>
      (await chamar(rota, { method, corpo, esperado })).json();
    const criar = async (rota, corpo) => (await enviar(rota, "POST", corpo, 201)).item;
    const mandatos = {};
    for (const [funcao, nome, nomeExibicao] of [
      ["titular", "Ana Clara Souza", "Ana Clara Souza"],
      ["vice", "Beatriz Alves Moura", "Bia Moura"],
      ["suplente", "Carlos Dias Ramos", ""],
    ]) {
      const turma = (mandatos.turma ??= await criar("/api/mapa", {
        entidade: "turmas",
        dados: {
          nome: "2DS",
          nivelEnsino: "medio",
          serie: "2",
          turno: "manha",
          tipo: "aula_regular",
          publicado: true,
          ativo: true,
        },
      }));
      mandatos[funcao] = await criar("/api/representantes", {
        dados: {
          turmaAtividadeId: turma.id,
          turma: "2DS",
          nivelEnsino: "medio",
          serie: "2",
          turno: "manha",
          nome,
          nomeExibicao,
          funcao,
          ativo: true,
        },
      });
    }
    const reuniao = await criar("/api/reunioes", {
      dados: {
        titulo: "Reunião das turmas",
        tipo: "representantes",
        data: dataDoPortal(),
        publicado: true,
      },
    });
    await enviar("/api/reunioes", "PUT", {
      acao: "gerar_presencas",
      id: reuniao.id,
      filtros: {},
    });
    await criar("/api/reunioes", {
      entidade: "presencas",
      reuniaoId: reuniao.id,
      dados: { nome: "Davi Nogueira Pires", turma: "3A", situacao: "ausente" },
    });
    const painel = async () =>
      (await (await chamar(`/api/reunioes/${reuniao.id}?todos=1`)).json()).presencas;
    for (const { id } of await painel())
      await enviar("/api/reunioes", "PUT", {
        entidade: "presencas",
        id,
        dados: { situacao: "justificada", observacaoPublica: "Avisou antes", publicado: true },
      });
    const internas = await painel();
    const salvas = sqlite.prepare("SELECT * FROM presencas_reuniao ORDER BY id").all();
    const consultar = async () =>
      (await (await chamar(`/api/reunioes/${reuniao.id}`, publico)).json()).presencas;
    const publicas = await consultar();
    const nomes = (lista) => Object.fromEntries(lista.map((item) => [item.id, item.nome]));
    const trocas = {
      "Ana Clara Souza": "Ana S.",
      "Bia Moura": "Bia Moura",
      "Carlos Dias Ramos": "Carlos R.",
      "Davi Nogueira Pires": "Davi P.",
    };
    assert.deepEqual(internas.map((item) => item.nome).sort(), Object.keys(trocas).sort());
    assert.deepEqual(
      nomes(publicas),
      Object.fromEntries(internas.map((item) => [item.id, trocas[item.nome]])),
    );
    for (const item of publicas) {
      assert.equal(item.situacao, "justificada");
      assert.equal(item.observacaoPublica, "Avisou antes");
      assert.equal("representanteId" in item, false);
    }

    // trocar o nome de exibição ou encerrar o mandato não muda a reunião passada
    await enviar("/api/representantes", "PUT", {
      id: mandatos.vice.id,
      dados: { nomeExibicao: "Beatriz" },
    });
    await enviar("/api/representantes", "PUT", {
      id: mandatos.titular.id,
      dados: { ativo: false },
    });
    assert.deepEqual(nomes(await consultar()), nomes(publicas));
    const html = await (
      await chamar(`/eventos/reunioes/${reuniao.slug}?guia=presencas`, publico)
    ).text();
    for (const nome of ["Souza", "Ramos", "Pires", "Nogueira"]) assert.ok(!html.includes(nome));
    assert.deepEqual(sqlite.prepare("SELECT * FROM presencas_reuniao ORDER BY id").all(), salvas);
  } finally {
    await portal.fechar();
  }
});

test("a ordem das presenças públicas não revela o sobrenome", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { chamar } = portal;
    const criar = async (corpo) =>
      (await (await chamar("/api/reunioes", { method: "POST", corpo, esperado: 201 })).json()).item;
    const reuniao = await criar({
      dados: { titulo: "Reunião", tipo: "representantes", data: dataDoPortal(), publicado: true },
    });
    const ids = [];
    // o cadastro segue a ordem contrária à dos sobrenomes
    for (const nome of ["Ana Clara Sousa", "Ana Beatriz Silva", "Ana Alice Sá", "Alice Zanin"])
      ids.push(
        (
          await criar({
            entidade: "presencas",
            reuniaoId: reuniao.id,
            dados: { nome, turma: "2A", funcao: "titular", publicado: true },
          })
        ).id,
      );
    const ler = async (final, opcoes) =>
      (await (await chamar(`/api/reunioes/${reuniao.id}${final}`, opcoes)).json()).presencas;
    assert.deepEqual(
      (await ler("", { jar: new Map() })).map((item) => [item.id, item.nome]),
      [
        [ids[3], "Alice Z."],
        [ids[0], "Ana S."],
        [ids[1], "Ana S."],
        [ids[2], "Ana S."],
      ],
    );
    assert.deepEqual(
      (await ler("?todos=1")).map((item) => item.nome),
      ["Alice Zanin", "Ana Alice Sá", "Ana Beatriz Silva", "Ana Clara Sousa"],
    );
  } finally {
    await portal.fechar();
  }
});

// a ata fica como no dia da reunião mesmo depois de editar e arquivar o mandato
test("a ata preserva o nome de exibição da época sem mostrar o nome completo", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { chamar, sqlite } = portal;
    const enviar = async (rota, method, corpo, esperado = 200) =>
      (await (await chamar(rota, { method, corpo, esperado })).json()).item;
    const turma = await enviar(
      "/api/mapa",
      "POST",
      {
        entidade: "turmas",
        dados: {
          nome: "2DS",
          nivelEnsino: "medio",
          serie: "2",
          turno: "manha",
          tipo: "aula_regular",
          publicado: true,
        },
      },
      201,
    );
    const criarMandato = (nome, nomeExibicao, funcao) =>
      enviar(
        "/api/representantes",
        "POST",
        {
          dados: { turmaAtividadeId: turma.id, ...turma, turma: "2DS", nome, nomeExibicao, funcao },
        },
        201,
      );
    const bia = await criarMandato("Beatriz Alves Moura", "Bia Moura", "titular");
    const ana = await criarMandato("Ana Clara Souza", "", "vice");
    const reuniao = await enviar(
      "/api/reunioes",
      "POST",
      {
        dados: { titulo: "Reunião", tipo: "representantes", data: dataDoPortal(), publicado: true },
      },
      201,
    );
    for (const { id, nome } of [bia, ana])
      await enviar(
        "/api/reunioes",
        "POST",
        {
          entidade: "presencas",
          reuniaoId: reuniao.id,
          dados: { nome, representanteId: id, situacao: "presente", publicado: true },
        },
        201,
      );
    const conferir = async () => {
      const texto = await (await chamar(`/api/reunioes/${reuniao.id}`, { jar: new Map() })).text();
      assert.deepEqual(
        JSON.parse(texto).presencas.map((item) => [item.nome, item.situacao]),
        [
          ["Bia Moura", "presente"],
          ["Ana S.", "presente"],
        ],
      );
      assert.ok(!texto.includes("Souza"));
      assert.ok(!texto.includes("Alves"));
    };
    await conferir();
    const editar = (id, dados, esperado) =>
      enviar("/api/representantes", "PUT", { id, dados }, esperado);
    for (const [mandato, nomeExibicao] of [
      [bia, "Beatriz"],
      [ana, "Aninha Souza"],
    ]) {
      await editar(mandato.id, { nomeExibicao });
      await conferir();
      // o nome completo do mandato não muda na edição nem ao arquivar e restaurar
      await editar(mandato.id, { nome: "Outro Nome Completo" }, 400);
      await editar(mandato.id, { ativo: false });
      await conferir();
      await editar(mandato.id, { ativo: true, nome: "Outro Nome Completo" }, 400);
      await editar(mandato.id, { ativo: true });
      await conferir();
      assert.equal(
        sqlite.prepare("SELECT nome FROM representantes WHERE id = ?").get(mandato.id).nome,
        mandato.nome,
      );
    }
  } finally {
    await portal.fechar();
  }
});

// abre uma reunião com presenças fictícias e devolve atalhos para os pedidos da tela
async function reuniaoDeTeste(portal, dados = {}) {
  const { chamar, sqlite } = portal;
  const pedir = async (method, corpo, esperado = 200) =>
    (await chamar("/api/reunioes", { method, corpo, esperado })).json();
  const criar = async (outros = {}) =>
    (
      await pedir(
        "POST",
        { dados: { titulo: "Lista", tipo: "representantes", data: dataDoPortal(), ...outros } },
        201,
      )
    ).item;
  const { id } = await criar(dados);
  const presenca = async (outros = {}, reuniaoId = id) =>
    (
      await pedir(
        "POST",
        { entidade: "presencas", reuniaoId, dados: { nome: "Pessoa Fictícia", ...outros } },
        201,
      )
    ).item;
  const marcar = (corpo, esperado) =>
    pedir("PUT", { acao: "status_presencas", id, situacao: "presente", ...corpo }, esperado);
  // a ação que falhou no meio fica no histórico só como pendente
  const fotografar = () =>
    JSON.stringify(
      [
        "presencas_reuniao",
        "votacoes_reuniao",
        "opcoes_votacao_reuniao",
        "reunioes",
        "acoes_painel WHERE situacao = 'concluida'",
      ].map((tabela) => sqlite.prepare(`SELECT * FROM ${tabela} ORDER BY id`).all()),
    );
  const recusar = async (method, corpo, esperado = 400) => {
    const antes = fotografar();
    const resposta = await pedir(method, corpo, esperado);
    assert.equal(fotografar(), antes, `o pedido recusado mudou o banco: ${JSON.stringify(corpo)}`);
    return resposta;
  };
  const ler = (presencaId) =>
    sqlite.prepare("SELECT * FROM presencas_reuniao WHERE id = ?").get(presencaId);
  return { id, pedir, criar, presenca, marcar, recusar, ler };
}

test("o banco da hospedagem aceita marcar até 500 presenças de uma vez", async () => {
  const pasta = await mkdtemp(path.join(tmpdir(), "gecep-presencas-"));
  const configPath = path.join(pasta, "wrangler.json");
  await writeFile(
    configPath,
    JSON.stringify({
      name: "teste",
      compatibility_date: "2026-05-20",
      d1_databases: [{ binding: "DB", database_name: "teste", database_id: "teste" }],
    }),
  );
  const { env, dispose } = await getPlatformProxy({
    configPath,
    persist: false,
    remoteBindings: false,
  });
  let portal;
  try {
    portal = await abrirPortalMemoria({ variaveis: { DB: env.DB } });
    const { id, pedir, marcar } = await reuniaoDeTeste(portal);
    await env.DB.prepare(
      `INSERT INTO presencas_reuniao (reuniao_id, nome_snapshot)
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 501)
      SELECT ?, 'Pessoa ' || i FROM n`,
    )
      .bind(id)
      .run();
    const ids = (
      await env.DB.prepare("SELECT id FROM presencas_reuniao ORDER BY id").all()
    ).results.map((item) => item.id);
    const contar = (situacao) =>
      env.DB.prepare("SELECT COUNT(*) AS total FROM presencas_reuniao WHERE situacao = ?")
        .bind(situacao)
        .first("total");
    for (const total of [98, 99, 100, 500]) {
      await marcar({ todas: true, situacao: "nao_informada" });
      const { atualizadas } = await marcar({ ids: ids.slice(0, total) });
      assert.equal(atualizadas, total);
      assert.equal(await contar("presente"), total);
    }
    await marcar({ ids, situacao: "ausente" }, 400);
    assert.equal(await contar("ausente"), 0);
    // a quantidade conta só quem mudou de situação
    assert.equal((await marcar({ todas: true })).atualizadas, 1);
    assert.equal((await marcar({ ids: ids.slice(0, 3) })).atualizadas, 0);

    // retirar uma entre muitas opções também passa do limite antigo
    const opcoes = Array.from({ length: 120 }, (_, i) => ({ texto: `Opção ${i + 1}` }));
    const { item } = await pedir(
      "POST",
      { entidade: "votacoes", reuniaoId: id, dados: { titulo: "Muitas opções", opcoes } },
      201,
    );
    assert.equal(item.opcoes.length, 120);
    await pedir("PUT", {
      entidade: "votacoes",
      id: item.id,
      dados: { opcoes: item.opcoes.slice(1) },
    });
    assert.equal(
      await env.DB.prepare(
        "SELECT COUNT(*) AS total FROM opcoes_votacao_reuniao WHERE ativo = 1",
      ).first("total"),
      119,
    );
  } finally {
    await portal?.fechar();
    await dispose();
    await rm(pasta, { recursive: true, force: true });
  }
});

test("uma seleção de presenças inválida não muda nenhuma linha", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { id, pedir, criar, presenca, marcar, recusar, ler } = await reuniaoDeTeste(portal);
    const [a, b, retirada] = [await presenca(), await presenca(), await presenca()];
    const alheia = await presenca({}, (await criar({ titulo: "Outra" })).id);
    await portal.chamar(`/api/reunioes?entidade=presencas&id=${retirada.id}&acao=arquivar`, {
      method: "DELETE",
    });
    const status = { acao: "status_presencas", id, situacao: "presente" };
    for (const ids of [
      [a.id, a.id],
      [a.id, String(a.id)],
      [a.id, alheia.id],
      [a.id, retirada.id],
      [a.id, 999999],
      [a.id, 0],
      [a.id, true],
      [[a.id]],
      [null],
      [],
      "1",
      1,
      true,
      null,
      { 0: a.id },
    ])
      await recusar("PUT", { ...status, ids });
    for (const ids of ["1", [], [a.id, a.id], [true], [[a.id]]])
      await recusar("PUT", { acao: "publicacao_presencas", id, ids, publicado: true });
    // sem a lista e sem o pedido para todas, uma página antiga recebe a orientação
    for (const corpo of [{}, { todas: false }, { todas: "true" }, { todas: 1 }, { filtros: {} }])
      assert.match((await recusar("PUT", { ...status, ...corpo })).erro, /atualize a página/i);
    await recusar("PUT", { ...status, todas: true, ids: [a.id] });
    for (const filtros of ["manha", ["manha"], 1, { turno: {} }, { situacao: "ausente" }])
      await recusar("PUT", { ...status, todas: true, filtros });

    assert.equal((await marcar({ ids: [a.id] })).atualizadas, 1);
    assert.equal(ler(b.id).situacao, "nao_informada");
    assert.equal((await marcar({ todas: true, situacao: "ausente" })).atualizadas, 2);
    assert.equal(ler(retirada.id).situacao, "nao_informada");
    assert.equal(ler(alheia.id).situacao, "nao_informada");
    await pedir("PUT", { acao: "publicacao_presencas", id, ids: [a.id, b.id], publicado: true });
  } finally {
    await portal.fechar();
  }
});

test("marcar todas as presenças respeita os filtros da tela", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { presenca, marcar, ler } = await reuniaoDeTeste(portal);
    const manha = await presenca({ turno: "manha", nivelEnsino: "medio", serie: "1", turma: "1A" });
    const noite = await presenca({ turno: "noite", nivelEnsino: "medio", serie: "2", turma: "2B" });
    for (const filtros of [
      { turno: "manha", nivelEnsino: "", serie: "", turma: "" },
      { turno: "manha", nivelEnsino: "medio" },
      { serie: "1" },
      { turma: "1ºA" },
    ]) {
      await marcar({ todas: true, situacao: "ausente" });
      assert.equal((await marcar({ todas: true, filtros })).atualizadas, 1);
      assert.equal(ler(manha.id).situacao, "presente");
      assert.equal(ler(noite.id).situacao, "ausente");
    }
    assert.equal((await marcar({ todas: true, filtros: { turno: "tarde" } })).atualizadas, 0);
  } finally {
    await portal.fechar();
  }
});

test("a votação e as opções são salvas juntas ou nada muda", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { sqlite, chamar } = portal;
    const { id, pedir, recusar } = await reuniaoDeTeste(portal, { publicado: true });
    const versao = () => sqlite.prepare("SELECT versao FROM reunioes WHERE id = ?").get(id).versao;
    const dados = {
      titulo: "Votação",
      publicado: true,
      interno: false,
      opcoes: [{ texto: "Sim" }, { texto: "Não" }],
    };
    const criacao = { entidade: "votacoes", reuniaoId: id, dados };
    sqlite.exec(`CREATE TRIGGER falha_na_opcao BEFORE INSERT ON opcoes_votacao_reuniao
      WHEN NEW.texto = 'Não' BEGIN SELECT RAISE(ABORT, 'falha simulada'); END`);
    await recusar("POST", criacao, 500);
    sqlite.exec("DROP TRIGGER falha_na_opcao");
    const inicial = versao();
    const { item } = await pedir("POST", criacao, 201);
    assert.deepEqual(
      item.opcoes.map((opcao) => opcao.texto),
      ["Sim", "Não"],
    );
    assert.equal(versao(), inicial + 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM votacoes_reuniao").get().total, 1);

    const editar = (novos) => ({ entidade: "votacoes", id: item.id, dados: novos });
    const [sim, nao] = item.opcoes;
    sqlite.exec(`CREATE TRIGGER falha_na_opcao BEFORE UPDATE ON opcoes_votacao_reuniao
      WHEN NEW.texto = 'Falha' BEGIN SELECT RAISE(ABORT, 'falha simulada'); END`);
    await recusar(
      "PUT",
      editar({ titulo: "Outro", opcoes: [sim, { ...nao, texto: "Falha" }, { texto: "Nova" }] }),
      500,
    );
    sqlite.exec("DROP TRIGGER falha_na_opcao");

    const outra = (await pedir("POST", criacao, 201)).item;
    for (const opcoes of [
      {},
      "Sim",
      null,
      1,
      true,
      [],
      ["Sim"],
      [{ texto: {} }, nao],
      [sim, sim],
      [sim, outra.opcoes[0]],
      [sim, { id: 999999, texto: "Sumiu" }],
    ])
      await recusar("PUT", editar({ opcoes }));
    for (const opcoes of [{}, "Sim", null, []])
      await recusar("POST", { ...criacao, dados: { ...dados, opcoes } });
    for (const invalido of ["texto", ["Sim"], null]) await recusar("PUT", editar(invalido));

    const antes = versao();
    await pedir("PUT", editar({ opcoes: [{ ...sim, quantidadeVotos: 7 }, { texto: "Branco" }] }));
    assert.equal(versao(), antes + 1);
    const abertas = async () =>
      (await (await chamar(`/api/reunioes/${id}`, { jar: new Map() })).json()).votacoes
        .find((votacao) => votacao.id === item.id)
        .opcoes.map((opcao) => [opcao.texto, opcao.quantidadeVotos]);
    const esperadas = [
      ["Sim", 7],
      ["Branco", 0],
    ];
    assert.deepEqual(await abertas(), esperadas);
    // sem a lista, a edição não devolve a opção que já tinha saído
    await pedir("PUT", editar({ resultado: "Aprovada" }));
    assert.deepEqual(await abertas(), esperadas);
  } finally {
    await portal.fechar();
  }
});

test("salvar uma votação não atrapalha quem está com a reunião aberta", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { id, pedir } = await reuniaoDeTeste(portal);
    const { item } = await (await portal.chamar(`/api/reunioes/${id}?todos=1`)).json();
    const dados = { titulo: "Votação", opcoes: [{ texto: "Sim" }, { texto: "Não" }] };
    await pedir("POST", { entidade: "votacoes", reuniaoId: id, dados }, 201);
    const salva = await pedir("PUT", {
      id,
      versao: item.versao,
      original: { local: item.local },
      dados: { local: "Auditório" },
    });
    assert.equal(salva.item.local, "Auditório");
  } finally {
    await portal.fechar();
  }
});

test("a presença ligada a um mandato conserva a pessoa e o nome guardado", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { sqlite, chamar } = portal;
    const { id, pedir, presenca, recusar, ler } = await reuniaoDeTeste(portal, { publicado: true });
    const inserir = (nome, exibicao) =>
      Number(
        sqlite
          .prepare(
            `INSERT INTO representantes (nome, nome_exibicao, nome_normalizado, nivel_ensino, serie,
            turma, turma_normalizada, turno, funcao, ano)
            VALUES (?, ?, ?, 'medio', '1', '1A', '1a', 'manha', 'titular', ?)`,
          )
          .run(nome, exibicao, nome.toLowerCase(), Number(dataDoPortal().slice(0, 4)))
          .lastInsertRowid,
      );
    const ana = inserir("Ana Fictícia Souza", "Ana");
    const bia = inserir("Bia Fictícia Moura", "Bia");
    const ligada = await presenca({ representanteId: ana, publicado: true });
    const digitada = await presenca({ nome: "Convidado Fictício" });
    const editar = (alvo, dados) => ({ entidade: "presencas", id: alvo.id, dados });
    for (const dados of [
      { nome: "Ana Fictícia Souza" },
      { nomeSnapshot: "Ana Fictícia Souza" },
      { representanteId: bia },
      { representanteId: null },
      { representanteId: "" },
      { situacao: "presente", representanteId: null, nome: "Ana Fictícia Souza" },
    ])
      await recusar("PUT", editar(ligada, dados));
    await recusar("PUT", editar(digitada, { representanteId: bia }));
    await recusar("PUT", editar(digitada, "texto"));

    // reenviar o registro como veio continua aceito
    await pedir(
      "PUT",
      editar(ligada, { ...ligada, situacao: "justificada", observacaoPublica: "Avisou" }),
    );
    assert.equal(ler(ligada.id).situacao, "justificada");
    assert.equal(ler(ligada.id).nome_snapshot, "Ana");
    await pedir("PUT", editar(digitada, { nome: "Convidada Fictícia", turma: "3A" }));
    assert.equal(ler(digitada.id).nome_snapshot, "Convidada Fictícia");
    assert.equal(ler(digitada.id).turma_normalizada_snapshot, "3a");
    const publica = await (await chamar(`/api/reunioes/${id}`, { jar: new Map() })).text();
    assert.ok(publica.includes('"Ana"') && !publica.includes("Souza"));
  } finally {
    await portal.fechar();
  }
});

test("duas pessoas só entram em conflito quando mudam o mesmo dado da presença", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { sqlite, d1 } = portal;
    const { id, pedir, criar, presenca, marcar, recusar, ler } = await reuniaoDeTeste(portal);
    const { id: alvo } = await presenca();
    const original = { situacao: "nao_informada", observacaoInterna: "", publicado: false };
    const pedido = (dados, outro = original) => ({
      entidade: "presencas",
      id: alvo,
      dados,
      original: outro,
    });
    await pedir("PUT", pedido({ situacao: "presente" }));
    const { erro, detalhes } = await recusar("PUT", pedido({ situacao: "ausente" }), 409);
    assert.match(erro, /outra pessoa/);
    assert.equal(detalhes.conflito, true);
    // o mesmo valor, outro campo e um campo que a pessoa não tocou continuam aceitos
    await pedir("PUT", pedido({ situacao: "presente" }));
    await pedir("PUT", pedido({ observacaoInterna: "Chegou depois" }));
    await pedir("PUT", pedido({ situacao: "nao_informada", publicado: true }));
    const { situacao, observacao_interna, publicado } = ler(alvo);
    assert.deepEqual([situacao, observacao_interna, publicado], ["presente", "Chegou depois", 1]);
    await pedir("PUT", pedido({ situacao: "ausente" }, { situacao: "presente" }));
    for (const outro of ["presente", [], null, { situacao: "inexistente" }])
      await recusar("PUT", pedido({ situacao: "presente" }, outro));

    // a marcação de uma pessoa na lista leva a situação que a tela mostrava
    const daTela = (nova, antiga, esperado) =>
      marcar({ ids: [alvo], situacao: nova, original: { situacao: antiga } }, esperado);
    assert.equal((await daTela("justificada", "presente", 409)).detalhes.conflito, true);
    assert.equal(ler(alvo).situacao, "ausente");
    assert.equal((await daTela("ausente", "presente")).atualizadas, 0);
    assert.equal((await daTela("justificada", "ausente")).atualizadas, 1);
    const status = { acao: "status_presencas", id, situacao: "presente", original };
    const segunda = await presenca();
    const alheia = await presenca({}, (await criar({ titulo: "Outra" })).id);
    await recusar("PUT", { ...status, ids: [alvo, segunda.id] });
    await recusar("PUT", { ...status, todas: true });
    await recusar("PUT", { ...status, ids: [alheia.id] });

    // a outra pessoa grava depois da leitura e antes do comando deste pedido
    const preparar = d1.prepare;
    const atrasar = async (coluna, valor, corpo, esperado) => {
      let interferiu = false;
      d1.prepare = (sql) => {
        if (!interferiu && /^UPDATE presencas_reuniao/.test(sql)) {
          interferiu = true;
          sqlite.prepare(`UPDATE presencas_reuniao SET ${coluna} = ? WHERE id = ?`).run(valor, alvo);
        }
        return preparar(sql);
      };
      try {
        await pedir("PUT", corpo, esperado);
      } finally {
        d1.prepare = preparar;
      }
      assert.ok(interferiu);
    };
    const tela = { situacao: "justificada", observacaoPublica: "" };
    await atrasar("situacao", "ausente", pedido({ situacao: "presente" }, tela), 409);
    assert.equal(ler(alvo).situacao, "ausente");
    await atrasar("situacao", "presente", pedido({ observacaoPublica: "Oi" }, tela));
    assert.deepEqual([ler(alvo).situacao, ler(alvo).observacao_publica], ["presente", "Oi"]);
    await atrasar("ativo", 0, pedido({ situacao: "ausente" }, { situacao: "presente" }), 400);
    assert.equal(ler(alvo).situacao, "presente");
    await recusar("PUT", pedido({ situacao: "ausente" }, { situacao: "presente" }));
  } finally {
    await portal.fechar();
  }
});

test("marcar de novo a situação da tela avisa quando outra pessoa já mudou a presença", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { sqlite, d1 } = portal;
    const { id, pedir, presenca, marcar, recusar, ler } = await reuniaoDeTeste(portal);
    const { id: alvo } = await presenca({ situacao: "ausente" });
    const pedido = (situacao, antiga) => ({
      acao: "status_presencas",
      id,
      ids: [alvo],
      situacao,
      original: { situacao: antiga },
    });
    const { erro, detalhes } = await recusar("PUT", pedido("presente", "presente"), 409);
    assert.match(erro, /alterada por outra pessoa/);
    assert.equal(detalhes.conflito, true);
    assert.equal((await marcar(pedido("ausente", "presente"))).atualizadas, 0);
    assert.equal((await marcar(pedido("ausente", "ausente"))).atualizadas, 0);
    // no formulário, o mesmo valor é só um campo que a pessoa não tocou
    await pedir("PUT", {
      entidade: "presencas",
      id: alvo,
      dados: { situacao: "presente", observacaoInterna: "Nota" },
      original: { situacao: "presente", observacaoInterna: "" },
    });
    assert.deepEqual([ler(alvo).situacao, ler(alvo).observacao_interna], ["ausente", "Nota"]);

    // a outra pessoa grava depois que o pedido chegou, antes da leitura ou da gravação
    const preparar = d1.prepare;
    for (const [comando, antes, outra, pedida, esperado] of [
      ["SELECT *", "presente", "ausente", "presente", 409],
      ["UPDATE", "presente", "justificada", "ausente", 409],
      ["UPDATE", "presente", "ausente", "ausente", 200],
    ]) {
      const definir = (valor) =>
        sqlite.prepare("UPDATE presencas_reuniao SET situacao = ? WHERE id = ?").run(valor, alvo);
      definir(antes);
      let interferiu = false;
      d1.prepare = (sql) => {
        if (!interferiu && sql.startsWith(comando) && sql.includes("presencas_reuniao")) {
          interferiu = true;
          definir(outra);
        }
        return preparar(sql);
      };
      try {
        const resposta = await pedir("PUT", pedido(pedida, antes), esperado);
        assert.equal(resposta.atualizadas, esperado === 200 ? 0 : undefined);
      } finally {
        d1.prepare = preparar;
      }
      assert.ok(interferiu);
      assert.equal(ler(alvo).situacao, outra);
    }
  } finally {
    await portal.fechar();
  }
});
