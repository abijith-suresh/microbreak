// Temporary: shows which shell and tools the platform jobs get.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const run = (command) => execSync(command, { encoding: "utf8" }).trim();
const pins = Object.fromEntries(
  [...readFileSync("mise.toml", "utf8").matchAll(/^(\w+) = "(.+)"$/gm)].map((m) => [m[1], m[2]])
);
const found = { bun: run("bun --version"), node: run("node --version").slice(1) };
const where = process.platform === "win32" ? "where" : "which -a";
const report = {
  system: `${process.platform} ${process.arch}`,
  shell: process.env.SHELL,
  msystem: process.env.MSYSTEM,
  pins,
  found,
  bun: run(`${where} bun`),
  node: run(`${where} node`),
  git: run(`${where} git`),
};
process.stdout.write(`TRIAL ${JSON.stringify(report, null, 2)}\n`);
if (found.bun !== pins.bun || found.node !== pins.node) process.exit(1);
