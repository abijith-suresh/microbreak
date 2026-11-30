import { expect, type Page, test } from "@playwright/test";

const topBar = (page: Page) => page.locator("header");
const newGameButton = (page: Page) => page.getByRole("button", { name: /^New/ });
const menu = (page: Page) => page.getByRole("dialog", { name: "New game" });

async function startFromMenu(page: Page, choices: string[]) {
  await newGameButton(page).click();
  for (const choice of choices) {
    await menu(page).getByRole("button", { name: choice, exact: true }).click();
  }
  await menu(page).getByRole("button", { name: "Start new game" }).click();
  await expect(menu(page)).toBeHidden();
}

test.describe("every game opens straight onto a board", () => {
  for (const [path, title, cell] of [
    ["/sudoku", "Sudoku", ".sudoku-cell"],
    ["/minesweeper", "Minesweeper", ".minesweeper-cell"],
    ["/calcudoku", "Calcudoku", ".calcudoku-cell"],
    ["/nonograms", "Nonograms", "[data-cell]"],
  ] as const) {
    test(title, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
      await expect(page.locator(cell).first()).toBeVisible();
      await expect(page.getByRole("button", { name: /^Start$/ })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Back to games" })).toHaveAttribute("href", "/");
    });
  }

  test("Wordle", async ({ page }) => {
    await page.goto("/wordle");
    await expect(page.getByRole("heading", { level: 1, name: "Wordle" })).toBeVisible();
    await expect(topBar(page)).toContainText("5 letters");
    await expect(page.getByRole("button", { name: /^Start$/ })).toHaveCount(0);
  });
});

test("the new-game menu starts a board at the chosen settings and remembers them", async ({
  page,
}) => {
  await page.goto("/sudoku");
  await expect(topBar(page)).toContainText("9×9 · Medium");

  await startFromMenu(page, ["4×4", "Easy"]);
  await expect(topBar(page)).toContainText("4×4 · Easy");
  await expect(page.locator(".sudoku-cell")).toHaveCount(16);

  // With no game to resume, the next visit starts at the last settings used.
  await page.evaluate(() => localStorage.removeItem("microbreak-sudoku-session:v1"));
  await page.reload();
  await expect(topBar(page)).toContainText("4×4 · Easy");
  await expect(page.locator(".sudoku-cell")).toHaveCount(16);
});

test("closing the menu changes nothing", async ({ page }) => {
  await page.goto("/minesweeper");
  await expect(topBar(page)).toContainText("Easy");

  await newGameButton(page).click();
  await menu(page).getByRole("button", { name: "Hard", exact: true }).click();
  await page.keyboard.press("Escape");

  await expect(menu(page)).toBeHidden();
  await expect(newGameButton(page)).toBeFocused();
  await expect(topBar(page)).toContainText("Easy");
});

test("a game in progress resumes after a reload", async ({ page }) => {
  await page.goto("/wordle");
  await expect(topBar(page)).toContainText("5 letters");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("microbreak-wordle-session:v1")))
    .not.toBeNull();

  await page.keyboard.type("crane");
  await page.keyboard.press("Enter");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("microbreak-wordle-session:v1") ?? "{}").guesses?.length
      )
    )
    .toBe(1);

  await page.reload();
  await expect(topBar(page)).toContainText("5 letters");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("microbreak-wordle-session:v1") ?? "{}").guesses?.[0]
            ?.word
      )
    )
    .toBe("crane");
});

test("keys typed in the open menu don't reach the board", async ({ page }) => {
  await page.goto("/wordle");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("microbreak-wordle-session:v1")))
    .not.toBeNull();

  await newGameButton(page).click();
  await page.keyboard.type("abc");
  await page.keyboard.press("Escape");

  const input = await page.evaluate(
    () => JSON.parse(localStorage.getItem("microbreak-wordle-session:v1") ?? "{}").currentInput
  );
  expect(input).toBe("");
});

test("Calcudoku remembers its size and resumes values, notes and notes mode", async ({ page }) => {
  const SAVE = "microbreak-calcudoku-session:v1";
  const saved = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), SAVE);

  await page.goto("/calcudoku");
  await expect(topBar(page)).toContainText("5×5 · Medium");
  await startFromMenu(page, ["4×4"]);
  await expect(topBar(page)).toContainText("4×4 · Easy");
  await expect(page.locator(".calcudoku-cell")).toHaveCount(16);

  // Pick an open cell, write a digit in one and notes in another.
  await expect.poll(async () => (await saved())?.puzzle?.size).toBe(4);
  const { values } = await saved();
  const open = values.flatMap((row: (number | null)[], r: number) =>
    row.flatMap((v, c) => (v === null ? [[r + 1, c + 1]] : []))
  );
  const cell = (n: number) =>
    page.getByRole("gridcell", { name: new RegExp(`^Row ${open[n][0]}, column ${open[n][1]},`) });

  await cell(0).click();
  await page.getByRole("button", { name: "3", exact: true }).click();
  await cell(1).click();
  await page.getByRole("button", { name: "Notes" }).click();
  await page.getByRole("button", { name: "Note 1" }).click();
  await page.getByRole("button", { name: "Note 4" }).click();
  await expect(cell(1)).toHaveAccessibleName(/, notes 1 and 4$/);

  await page.reload();
  await expect(topBar(page)).toContainText("4×4 · Easy");
  await expect(cell(0)).toHaveAccessibleName(/, 3(,|$)/);
  await expect(cell(1)).toHaveAccessibleName(/, notes 1 and 4$/);
  await expect(page.getByRole("button", { name: "Notes" })).toHaveAttribute("aria-pressed", "true");

  // With no game to resume, the next visit starts at the last size used.
  await page.evaluate((key) => localStorage.removeItem(key), SAVE);
  await page.reload();
  await expect(topBar(page)).toContainText("4×4 · Easy");
});

test("a Nonograms game resumes after a reload with its marks, mode and clock", async ({ page }) => {
  const SAVE = "microbreak-nonogram-session:v1";
  const saved = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), SAVE);

  await page.goto("/nonograms");
  await expect(topBar(page)).toContainText("10×10 · Medium");
  await startFromMenu(page, ["5×5"]);
  await expect(topBar(page)).toContainText("5×5 · Easy");
  await expect(page.locator("[data-cell]")).toHaveCount(25);

  // Drag along the first row, then cross a cell below it.
  const first = await page.locator('[data-cell="0-0"]').boundingBox();
  const last = await page.locator('[data-cell="0-4"]').boundingBox();
  if (!first || !last) throw new Error("board not laid out");
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Cross", exact: true }).click();
  await page.locator('[data-cell="1-0"]').click();

  await expect.poll(async () => (await saved())?.marks?.[0]).toEqual(Array(5).fill("filled"));
  await expect.poll(async () => (await saved())?.marks?.[1]?.[0]).toBe("crossed");
  const before = await saved();

  await page.reload();
  await expect(topBar(page)).toContainText("5×5 · Easy");
  await expect(page.getByRole("button", { name: "Row 1, column 5, filled" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Row 2, column 1, crossed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cross", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  const after = await saved();
  expect(after.solution).toEqual(before.solution);
  expect(after.timerSeconds).toBeGreaterThanOrEqual(before.timerSeconds);
});
