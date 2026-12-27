import { expect, type Page, test } from "@playwright/test";

const CARDS = [
  { name: "Sudoku", line: "Fill every row, column and box", href: "/sudoku" },
  { name: "Wordle", line: "Guess the hidden word", href: "/wordle" },
  { name: "Minesweeper", line: "Clear the board, dodge the mines", href: "/minesweeper" },
  { name: "Calcudoku", line: "Fill the grid so every cage adds up", href: "/calcudoku" },
];

const card = (page: Page, name: string) =>
  page.getByRole("main").getByRole("link", { name: new RegExp(`^${name}\\b`) });
const board = (page: Page, name: string) => card(page, name).locator("[aria-hidden='true']");

test("each card names its game, says one line about it and links to it", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("main").getByRole("link")).toHaveCount(4);
  for (const { name, line, href } of CARDS) {
    await expect(card(page, name)).toHaveAccessibleName(`${name} ${line}`);
    await expect(card(page, name)).toHaveAttribute("href", href);
  }
  await expect(page.getByText(/Chess|Nonograms|2048/)).toHaveCount(0);
});

test("cards never show your own game", async ({ page }) => {
  await page.goto("/wordle");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("microbreak-wordle-session:v1")))
    .not.toBeNull();
  await page.keyboard.type("crane");
  await page.keyboard.press("Enter");

  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main).not.toContainText(/In progress|Resume|Solved|Best|New game|\d:\d\d/);
  await expect(card(page, "Wordle")).toHaveAccessibleName("Wordle Guess the hidden word");
});

test("hovering a card plays its board and leaving puts it back", async ({ page }) => {
  await page.goto("/");
  const resting = await board(page, "Sudoku").textContent();

  await card(page, "Sudoku").hover();
  await expect(card(page, "Sudoku")).toHaveAttribute("data-animating", "true");
  await expect.poll(() => board(page, "Sudoku").textContent()).not.toBe(resting);

  // Only the hovered card plays.
  await card(page, "Wordle").hover();
  await expect(card(page, "Wordle")).toHaveAttribute("data-animating", "true");
  await expect(card(page, "Sudoku")).toHaveAttribute("data-animating", "false");
  await expect.poll(() => board(page, "Sudoku").textContent()).toBe(resting);

  await page.mouse.move(0, 0);
  await expect(card(page, "Wordle")).toHaveAttribute("data-animating", "false");
});

test("hovering the Calcudoku card fills its cages, then leaving puts it back", async ({ page }) => {
  await page.goto("/");
  const resting = await board(page, "Calcudoku").textContent();

  await card(page, "Calcudoku").hover();
  await expect(card(page, "Calcudoku")).toHaveAttribute("data-animating", "true");
  await expect.poll(() => board(page, "Calcudoku").textContent()).not.toBe(resting);

  await page.mouse.move(0, 0);
  await expect(card(page, "Calcudoku")).toHaveAttribute("data-animating", "false");
  await expect.poll(() => board(page, "Calcudoku").textContent()).toBe(resting);
});

test("keyboard focus plays a card's board too", async ({ page }) => {
  await page.goto("/");
  await card(page, "Minesweeper").focus();
  await expect(card(page, "Minesweeper")).toHaveAttribute("data-animating", "true");
  await card(page, "Minesweeper").blur();
  await expect(card(page, "Minesweeper")).toHaveAttribute("data-animating", "false");
});

test("with reduced motion the boards stay still", async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const resting = await board(page, "Sudoku").textContent();

  await card(page, "Sudoku").hover();
  await page.clock.runFor(800);
  await expect(card(page, "Sudoku")).toHaveAttribute("data-animating", "false");
  expect(await board(page, "Sudoku").textContent()).toBe(resting);
});

test("on touch screens the boards stay still", async ({ browser, browserName }) => {
  test.skip(browserName === "firefox", "Firefox can't emulate a touch-only device");
  const context = await browser.newContext({ hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.clock.install();
  await page.goto("/");

  await card(page, "Wordle").focus();
  await page.clock.runFor(500);
  await expect(card(page, "Wordle")).toHaveAttribute("data-animating", "false");
  await context.close();
});

test.describe("moving between home and a game", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "Needs cross-document view transitions"
  );

  type RevealRecord = {
    hasTransition: boolean;
    ready: Promise<void>;
    animations: { pseudoElement: string; playState: AnimationPlayState }[];
  };

  const recordReveal = () =>
    window.addEventListener("pagereveal", (e) => {
      const vt = (e as unknown as { viewTransition: { ready: Promise<void> } | null })
        .viewTransition;
      const win = window as unknown as { revealed?: boolean; revealRecord?: RevealRecord };
      win.revealed = Boolean(vt);
      if (!vt) {
        win.revealRecord = { hasTransition: false, ready: Promise.resolve(), animations: [] };
        return;
      }
      const record: RevealRecord = {
        hasTransition: true,
        ready: vt.ready.then(
          () => {
            record.animations = document.getAnimations().flatMap((a) => {
              const pseudoElement = (a.effect as KeyframeEffect | null)?.pseudoElement;
              return pseudoElement ? [{ pseudoElement, playState: a.playState }] : [];
            });
          },
          () => {
            record.animations = [];
          }
        ),
        animations: [],
      };
      win.revealRecord = record;
    });
  const revealed = (page: Page) =>
    page.evaluate(() => (window as unknown as { revealed?: boolean }).revealed);
  const revealAnimations = (page: Page) =>
    page.evaluate(async () => {
      const record = (window as unknown as { revealRecord?: RevealRecord }).revealRecord;
      if (!record) return null;
      await record.ready;
      return record.animations;
    });
  const expectBoardMorph = async (page: Page, slug: string) => {
    const animations = await revealAnimations(page);
    expect(animations).not.toBeNull();
    if (!animations) return;
    const byPseudo = new Map(animations.map((a) => [a.pseudoElement, a.playState]));
    expect(byPseudo.get(`::view-transition-group(board-${slug})`)).toBe("running");
    expect(byPseudo.has(`::view-transition-old(board-${slug})`)).toBe(true);
    expect(byPseudo.has(`::view-transition-new(board-${slug})`)).toBe(true);
  };

  for (const name of ["Sudoku", "Calcudoku"]) {
    test(`morphs into ${name} and back`, async ({ page }) => {
      await page.addInitScript(recordReveal);
      await page.goto("/");
      await card(page, name).click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      expect(await revealed(page)).toBe(true);

      await page.getByRole("link", { name: "Back to games" }).click();
      await expect(card(page, name)).toBeVisible();
      expect(await revealed(page)).toBe(true);
    });
  }

  test("still morphs when stylesheets load late", async ({ page }) => {
    let delayedCss = 0;
    await page.route("**/*.css", async (route) => {
      const response = await route.fetch();
      delayedCss += 1;
      await new Promise((resolve) => setTimeout(resolve, 200));
      await route.fulfill({
        response,
        headers: { ...response.headers(), "cache-control": "no-store" },
      });
    });

    await page.addInitScript(recordReveal);
    await page.goto("/");

    const cssOnHome = delayedCss;
    expect(cssOnHome).toBeGreaterThan(0);
    await card(page, "Sudoku").click();
    await expect(page.getByRole("heading", { level: 1, name: "Sudoku" })).toBeVisible();
    expect(delayedCss).toBeGreaterThan(cssOnHome);
    expect(await revealed(page)).toBe(true);
    await expectBoardMorph(page, "sudoku");

    const cssOnGame = delayedCss;
    await page.getByRole("link", { name: "Back to games" }).click();
    await expect(card(page, "Sudoku")).toBeVisible();
    expect(delayedCss).toBeGreaterThan(cssOnGame);
    expect(await revealed(page)).toBe(true);
    await expectBoardMorph(page, "sudoku");
  });

  test("just navigates with reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(recordReveal);
    await page.goto("/");
    await card(page, "Wordle").click();
    await expect(page.getByRole("heading", { level: 1, name: "Wordle" })).toBeVisible();
    expect(await revealed(page)).toBe(false);
  });
});
