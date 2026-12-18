import { expect, test } from "@playwright/test";

async function openCamille(page: import("@playwright/test").Page) {
  const email = `camille-${Date.now()}@example.com`;
  const password = "Senha12345";
  await page.goto("/register");
  await page.getByLabel("Nome").fill("Aluno Camille");
  await page.getByLabel("E-mail").fill(email);
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill(password);
  await page.getByLabel("Confirmar senha").fill(password);
  await page.getByRole("button", { name: "Criar minha conta" }).click();
  await page.waitForURL(/\/login/);
  await page.getByLabel("E-mail").fill(email);
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL(/\/(dashboard|onboarding)/);
  if (!page.url().includes("/onboarding")) await page.goto("/onboarding");
  const nativeHeading = page.getByRole("heading", { name: "Qual é sua língua nativa?" });
  if (await nativeHeading.waitFor({ state: "visible", timeout: 20_000 }).then(() => true).catch(() => false)) {
    await page.locator("#onboarding-native-language").selectOption("pt-BR");
    await page.getByRole("button", { name: "Continuar" }).click();
  }
  await page.getByRole("heading", { name: "Qual idioma você quer estudar?" }).waitFor();
  await page.getByText("Francês", { exact: true }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByText("Prefiro informar meu nível", { exact: true }).click();
  await page.locator("select").selectOption("A1");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByText("Viajar", { exact: true }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Criar meu plano" }).click();
  await page.waitForURL(/\/(dashboard|cronograma|learn)/, { timeout: 60_000 });
  await page.goto("/learn");
  await page.getByRole("link", { name: /Entrar no café/ }).click();
  await expect(page.getByRole("heading", { name: "Café des Arts" })).toBeVisible();
}

for (const width of [360, 1200]) {
  test("Camille A1 · prática escrita em " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => Object.defineProperty(navigator, "mediaDevices", { value: undefined }));
    await openCamille(page);
    await page.getByRole("button", { name: "Começar" }).click();
    await page.getByRole("button", { name: "Explorar as expressões" }).click();
    await page.getByRole("button", { name: "Praticar" }).click();
    await page.getByRole("button", { name: "Enchantée !", exact: true }).click();
    await expect(page.getByText("A expressão breve")).toBeVisible();
    await page.getByRole("button", { name: "Et vous ?", exact: true }).click();
    await page.getByRole("button", { name: "Et vous ?", exact: true }).click();
    await page.getByRole("button", { name: "Nice", exact: true }).click();
    await page.getByRole("button", { name: "Marseille", exact: true }).click();
    for (const word of ["Je", "m'appelle", "Nina"]) {
      await page.getByRole("button", { name: word, exact: true }).click();
    }
    await page.getByRole("button", { name: "Conferir" }).click();
    await page.getByRole("button", { name: "Gravar minha voz" }).click();
    await expect(page.getByText("Microfone indisponível")).toBeVisible();
    await page.getByLabel("Ou escreva sua apresentação").fill("Je m'appelle Nina");
    await page.getByRole("button", { name: "Responder" }).click();
    await page.getByLabel("Sua resposta em francês").fill("Je viens de Nice");
    await page.getByRole("button", { name: "Responder" }).click();
    await page.getByLabel("Sua resposta em francês").fill("Comment vous appelez-vous ?");
    await page.getByRole("button", { name: "Responder" }).click();
    await expect(page.getByText("Por escrito:")).toBeVisible();
    await expect(page.getByText("Concluir a aula não marca domínio")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Sua prática de hoje" })).toBeVisible();
  });
}
