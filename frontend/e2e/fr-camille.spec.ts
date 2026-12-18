import { test, expect } from "@playwright/test";

for (const width of [360, 1200]) {
  test("Camille A1 · prática escrita em " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => Object.defineProperty(navigator, "mediaDevices", { value: undefined }));
    await page.goto("/fr-camille.html");
    const click = (label: string) => page.getByText(label, { exact: true }).click();
    for (const label of ["Começar", "Explorar as expressões", "Praticar", "Enchantée !",
      "Et vous ?", "Continuar", "Je", "m’appelle", "Nina", "Conferir", "Continuar",
      "Ler a transcrição", "Nice", "Continuar", "Gravar minha voz"]) {
      await click(label);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await expect(page.locator("#note")).toContainText("Microfone indisponível");
    for (const answer of ["Je m'appelle Nina", "Je viens de Nice", "Comment vous appelez-vous ?"]) {
      await page.getByRole("textbox").fill(answer);
      await click("Responder");
      await click(answer.startsWith("Comment") ? "Ver resumo" : "Continuar");
    }
    await expect(page.locator("#body")).toContainText("acerto após nova tentativa");
    await expect(page.locator("#body")).toContainText("acerto com apoio");
    await click("Praticar novamente");
    await expect(page.locator("#step")).toHaveText("ETAPA 1 DE 10");
  });
}
