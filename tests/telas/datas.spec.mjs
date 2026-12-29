import {
  abrir,
  abrirSecao,
  ano,
  assentar,
  comoGeral,
  criarTurma,
  expect,
  test,
  unico,
} from "./apoio/portal.mjs";

const instanteVirada = "2027-01-01 01:15:00";

function calendarioDoAno(anoAlvo, modalidade, aulasDia, diaLetivo) {
  const dias = [];
  for (
    let ms = Date.parse(`${anoAlvo}-01-01T12:00:00Z`);
    ms <= Date.parse(`${anoAlvo}-12-31T12:00:00Z`);
    ms += 86400000
  ) {
    const data = new Date(ms).toISOString().slice(0, 10);
    const letivo = data === diaLetivo;
    dias.push({
      data,
      tipo: letivo ? "letivo" : "sem_aula",
      letivo,
      descricao: "",
    });
  }
  return {
    ano: anoAlvo,
    modalidade,
    titulo: `Calendário ${anoAlvo}`,
    publicado: true,
    aulasDia,
    frequenciaMinima: 75,
    inicioSegundoSemestre: `${anoAlvo}-07-01`,
    inicioSegundoTrimestre: `${anoAlvo}-05-01`,
    inicioTerceiroTrimestre: `${anoAlvo}-09-01`,
    dias,
  };
}

test("mapa público e painel mostram o mesmo dia do Paraná em dois fusos e preservam data civil", async ({
  api,
  outroContexto,
}) => {
  const nomeLocal = unico("Sala Fuso");
  const numeroLocal = String(700 + (Date.now() % 200));
  const { item: local } = await api("POST", "/api/mapa", {
    entidade: "locais",
    dados: {
      nome: nomeLocal,
      numero: numeroLocal,
      tipo: "sala_aula",
      ala: "Par",
      andar: "1º andar",
      ativo: true,
      publicado: true,
    },
  });
  const turma = await criarTurma(api, {
    nome: unico("Turma Fuso"),
    inicioValidade: `${ano}-01-01`,
    fimValidade: `${ano}-12-31`,
  });
  const { item: ensalamento } = await api("POST", "/api/mapa", {
    entidade: "ensalamentos",
    dados: {
      turmaAtividadeId: turma.id,
      localId: local.id,
      turno: "manha",
      tipo: "aula_regular",
      inicioValidade: `${ano}-01-01`,
      fimValidade: `${ano}-12-31`,
      ativo: true,
      publicado: true,
    },
  });

  const timestamps = [local.atualizadoEm, turma.atualizadoEm, ensalamento.atualizadoEm].filter(
    Boolean,
  );
  const trocarInstantes = (texto) =>
    timestamps.reduce((atual, valor) => atual.replaceAll(valor, instanteVirada), texto);

  for (const timezoneId of ["Asia/Tokyo", "America/Los_Angeles"]) {
    const contexto = await outroContexto({
      ...comoGeral,
      timezoneId,
    });
    const page = await contexto.newPage();
    await page.route(
      (url) => url.pathname === "/mapa-do-colegio" || url.pathname === "/api/mapa",
      async (route) => {
        const resposta = await route.fetch();
        const corpo = trocarInstantes(await resposta.text());
        await route.fulfill({ response: resposta, body: corpo });
      },
    );

    // mapa público: instante utc mostra só o dia 31/12/2026 (sem hora) e data civil não desloca em nenhum fuso
    await abrir(page, "/mapa-do-colegio");
    await page.getByLabel(/^1\. Turno/).selectOption("manha");
    await page.getByLabel(/^2\. Tipo de atividade/).selectOption("aula_regular");
    await page.getByLabel(/^3\. Turma ou atividade/).fill(turma.nome);
    await page.getByRole("button", { name: "Encontrar turma ou atividade" }).click();
    const resultadoTurma = page.locator("#resultados-busca-turma");
    await expect(resultadoTurma.getByText(`01/01/${ano}`, { exact: true })).toBeVisible();
    await expect(resultadoTurma.getByText(`31/12/${ano}`, { exact: true })).toBeVisible();
    await expect(
      resultadoTurma.getByText("Última atualização: 31/12/2026", { exact: true }),
    ).toBeVisible();

    await page.getByLabel(/^Número, sala ou local/).fill(nomeLocal);
    await page.getByRole("button", { name: "Procurar sala ou local" }).click();
    const resultadoLocal = page.locator("#resultados-busca-local");
    await expect(
      resultadoLocal.getByText("Última atualização: 31/12/2026", { exact: true }),
    ).toBeVisible();

    // painel do mapa: mostra exatamente o mesmo dia e hora do paraná
    await abrir(page, "/painel");
    await abrirSecao(page, "Mapa e ensalamento");
    await page.getByRole("searchbox").first().fill(nomeLocal);
    const cartao = page.locator("article").filter({ hasText: nomeLocal }).first();
    await expect(cartao.getByText(/Atualizado em 31\/12\/2026, 22:15/)).toBeVisible();
    await page.close();
  }
});

test("calculadora começa com aulas por dia do calendário, acompanha trocas e respeita ajuste manual", async ({
  page,
  api,
}) => {
  const anoTeste = ano + 1;
  const diaLetivo = `${anoTeste}-03-10`;
  await api("PUT", "/api/calendario", {
    calendario: calendarioDoAno(anoTeste, "anual", 5, diaLetivo),
  });
  await api("PUT", "/api/calendario", {
    calendario: calendarioDoAno(anoTeste, "semestral", 4, diaLetivo),
  });

  await abrir(page, "/calendario");
  await assentar(page);

  await page.locator("summary").filter({ hasText: /^Ano:/ }).click();
  await page.getByLabel("Ano do calendário").selectOption(String(anoTeste));

  const calculadora = page.locator("#calculadora");
  await expect(calculadora.getByText("5 aulas por dia")).toBeVisible();
  await calculadora.getByLabel("De", { exact: true }).fill(diaLetivo);
  await calculadora.getByLabel("Até", { exact: true }).fill(diaLetivo);
  await calculadora.getByRole("button", { name: "Calcular faltas" }).click();
  await expect(calculadora.getByRole("status")).toContainText("5 faltas em aulas");

  // ajuste manual do estudante é respeitado no cálculo
  await calculadora.getByRole("button", { name: "Alterar" }).click();
  await calculadora.getByLabel("Aulas por dia").fill("7");
  await calculadora.getByRole("button", { name: "Calcular faltas" }).click();
  await expect(calculadora.getByRole("status")).toContainText("7 faltas em aulas");

  // trocar para semestral acompanha as aulas por dia do novo calendário
  await page.getByRole("button", { name: /^Semestral/ }).click();
  await expect(calculadora.getByText("4 aulas por dia")).toBeVisible();
  await calculadora.getByLabel("De", { exact: true }).fill(diaLetivo);
  await calculadora.getByLabel("Até", { exact: true }).fill(diaLetivo);
  await calculadora.getByRole("button", { name: "Calcular faltas" }).click();
  await expect(calculadora.getByRole("status")).toContainText("4 faltas em aulas");
});
