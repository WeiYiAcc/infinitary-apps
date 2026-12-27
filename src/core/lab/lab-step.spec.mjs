// Laboratory only. The published app, installed as a person installs it: press Run in Terminal on a step's card, watch for a window, then try the ways around.
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";

const OUT = process.env.LAB_OUT, LAB = process.env.LAB_DIR, DATA = process.env.LAB_DATA, TITLE = "Run the harmless lab command";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const found = {};
const keep = (name, value) => { found[name] = value; writeFileSync(join(OUT, "app.json"), JSON.stringify(found, null, 1)); console.log(name, JSON.stringify(value)); };
const powershell = (command, env = {}) => execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { env: { ...process.env, ...env }, encoding: "utf8", windowsHide: true, timeout: 30_000 }).trim();
const shot = (name) => { try { powershell("Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save($env:SHOT)", { SHOT: join(OUT, `${name}.png`) }); } catch (error) { console.log(`no picture ${name}: ${String(error).slice(0, 200)}`); } };
function watch(name) {
  const out = join(OUT, `${name}.windows.json`);
  const child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(LAB, "watch.ps1"), "-Out", out, "-Seconds", "90"], { stdio: "ignore", windowsHide: true });
  const ended = new Promise((resolve) => child.once("exit", resolve));
  return { ready: async () => { for (let n = 0; n < 150 && !existsSync(`${out}.ready`); n++) await wait(100); }, stop: async () => { writeFileSync(`${out}.stop`, "1"); await ended; return JSON.parse(readFileSync(out, "utf8").replace(/^\uFEFF/, "")); } };
}
/** A model that answers one word to everything, so no turn needs a sign-in. */
async function provider() {
  const server = createServer((request, response) => { request.resume(); request.once("end", () => {
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const choice of [{ index: 0, delta: { role: "assistant", content: "Noted." }, finish_reason: null }, { index: 0, delta: {}, finish_reason: "stop" }]) response.write(`data: ${JSON.stringify({ id: "lab", object: "chat.completion.chunk", created: 1, model: "mock-1", choices: [choice] })}\n\n`);
    response.end("data: [DONE]\n\n"); }); });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}
async function launch(own, log) {
  rmSync(join(own, "DevToolsActivePort"), { force: true });
  const app = spawn(process.env.INFINITARY_INSTALLED_APP, ["--remote-debugging-port=0"], { env: { ...process.env, PI_OFFLINE: "1" }, stdio: ["ignore", "pipe", "pipe"] });
  const lines = []; for (const stream of [app.stdout, app.stderr]) stream.on("data", (chunk) => { lines.push(String(chunk)); log.push(String(chunk)); });
  let port; for (let n = 0; n < 900 && !port; n++) { port = /DevTools listening on ws:\/\/[^:/\s]+:(\d+)\//.exec(lines.join(""))?.[1]; await wait(100); }
  if (!port) throw new Error(`no window door: ${lines.join("").slice(-1500)}`);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  let page; for (const until = Date.now() + 150_000; Date.now() < until && !page;) { for (const one of browser.contexts().flatMap((c) => c.pages())) if (await one.evaluate(() => typeof window.infinitary?.app?.healthcheck === "function").catch(() => false)) page = one; await wait(100); }
  if (!page) {
    shot("no-window"); const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((answer) => answer.json()).catch(String);
    const words = []; for (const one of browser.contexts().flatMap((c) => c.pages())) words.push([one.url(), await one.locator("body").innerText({ timeout: 3000 }).catch(String)]);
    const logs = existsSync(join(own, "logs")) ? readdirSync(join(own, "logs")) : [];
    for (const name of logs) try { cpSync(join(own, "logs", name), join(OUT, "logs", name), { recursive: true }); } catch {}
    keep("noWindow", { exit: app.exitCode, targets, words, folder: readdirSync(own), logs, output: lines.join("").slice(-6000) });
    await browser.close().catch(() => undefined); try { execFileSync("taskkill", ["/F", "/T", "/PID", String(app.pid)], { stdio: "ignore" }); } catch {}
    throw new Error("no window"); }
  return { page, close: async () => { await browser.close().catch(() => undefined); try { execFileSync("taskkill", ["/F", "/T", "/PID", String(app.pid)], { stdio: "ignore" }); } catch {} await wait(1500); } };
}

test("the step's card", async () => {
  test.setTimeout(8 * 60_000);
  mkdirSync(OUT, { recursive: true });
  const own = join(process.env.APPDATA, "infinitary"), log = [];
  expect(existsSync(join(own, "firstmate.db")), "the machine has no record of its own").toBe(false);
  cpSync(DATA, own, { recursive: true });
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
  writeFileSync(join(own, "active-mark.json"), JSON.stringify({ schemaVersion: 1, day, month: day.slice(0, 7) }));
  const model = await provider();
  mkdirSync(join(own, "auth"), { recursive: true });
  writeFileSync(join(own, "auth", "models.json"), JSON.stringify({ providers: { "fm-mock": { name: "Mock provider", baseUrl: `http://127.0.0.1:${model.address().port}/v1`, api: "openai-completions", apiKey: "mock-key", models: [{ id: "mock-1", name: "Mock model", input: ["text", "image"] }] } } }));
  const row = JSON.parse(readFileSync(join(DATA, "lab-row.json"), "utf8")), stepCard = `card-fm-required-action-${row.id}`;
  let app = await launch(own, log), page = app.page; page.setDefaultTimeout(20_000);
  const thread = () => page.evaluate(async (id) => (await window.infinitary.cards.thread(id)).messages.map((line) => line.text), stepCard);
  const offered = () => page.evaluate(async (id) => (await window.infinitary.cards.list()).find((card) => card.id === id)?.actions.map((a) => a.label) ?? "no card up", stepCard);
  const status = () => page.evaluate(async (key) => (await window.infinitary.tasks.board()).tasks.find((task) => task.key === key)?.status ?? "not on the board", row.key);
  const card = () => page.getByRole("region", { name: TITLE, exact: true });
  const button = (name) => card().getByRole("button", { name });
  // A press as the person's; where Playwright cannot place it, why, and then the button's own click.
  const press = async (what, target) => target.click({ timeout: 10_000 }).catch(async (error) => { keep(`${what}Unplaced`, String(error).slice(0, 1800)); shot(`${what}-unplaced`); await target.evaluate((element) => element.click(), undefined, { timeout: 10_000 }); });
  const show = async () => {
    const tab = page.locator("[data-rail-tab]"); if ((await tab.count()) > 0) { await tab.first().click(); await wait(800); }
    const panel = page.locator('[data-side-panel="now"]'); await panel.waitFor({ state: "attached", timeout: 30_000 });
    if ((await panel.getAttribute("data-side-panel-collapsed")) !== null) await panel.getByRole("button", { name: "Expand Tasks" }).click();
    const tasks = page.frameLocator('[data-side-panel="now"] iframe[data-frame-drawn], [data-rails-folded] [data-side-panel="now"] iframe'), header = tasks.locator('[data-now-group-header="waiting"]'); await header.waitFor({ state: "attached", timeout: 30_000 });
    if ((await header.getAttribute("aria-expanded")) === "false") await header.evaluate((element) => element.click());
    const line = tasks.locator(`[data-now-row][data-now-key="${row.key}"]`); await line.waitFor({ state: "attached", timeout: 30_000 });
    await panel.locator("iframe").first().focus(); await line.evaluate((element) => element.click());
    await expect(card()).toBeVisible({ timeout: 20_000 });
  };
  const wrappers = () => powershell("@(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*infinitary-step-*' -and $_.ProcessId -ne $PID } | ForEach-Object { $_.Name }) -join ', '");
  const steps = () => readdirSync(tmpdir()).filter((name) => name.startsWith("infinitary-step-")).map((name) => readdirSync(join(tmpdir(), name)));
  try {
    await wait(3_000); shot("0-opened");
    await show(); await wait(1_000); keep("cardOffers", await offered()); shot("1-card");
    const watching = watch("press"); await watching.ready();
    await press("firstPress", button(/^Run in Terminal/));
    await wait(12_000); shot("2-after-press");
    keep("afterPress", { thread: await thread(), offered: await offered(), status: await status(), wrapperProcesses: wrappers(), stepFolders: steps(), windows: await watching.stop(), commandRan: existsSync(join(tmpdir(), "lab-command-ran.txt")) });
    // Way around 1: bring the card back from its task, and press again.
    await show(); await wait(800); shot("3-shown-again"); keep("shownAgain", { offered: await offered() });
    await press("secondPress", button(/^Run in Terminal/)); await wait(3_000); shot("4-second-press");
    keep("afterSecondPress", { offered: await offered(), thread: await thread(), wrapperProcesses: wrappers(), words: (await page.locator("body").innerText()).split("\n").filter((line) => /terminal/i.test(line)).slice(0, 8) });
    // Way around 2: the card's own Copy.
    powershell("Set-Clipboard 'before'");
    if (!(await card().isVisible())) await show().catch((error) => keep("showForCopy", String(error).slice(0, 600)));
    await page.frameLocator(`iframe[title="${TITLE} body"]`).getByRole("button", { name: "Copy" }).click({ timeout: 10_000 }).catch((error) => keep("copyPress", String(error).slice(0, 1500)));
    await wait(800); keep("copied", powershell("[string](Get-Clipboard -Raw)"));
    // Way around 3: I ran it myself, where this version has it.
    const has = (await button(/^I ran it myself/).count()) > 0; keep("hasIRanItMyself", has);
    if (has) { await press("ranIt", button(/^I ran it myself/)); await wait(2_500); keep("afterIRanItMyself", { status: await status(), offered: await offered(), thread: await thread() }); shot("5-ran-it-myself"); }
    else { // Way around 4: quit and open again.
      await app.close(); app = await launch(own, log); page = app.page; await wait(4_000);
      keep("afterRestart", { status: await status(), offered: await offered(), thread: await thread() }); shot("5-after-restart"); }
  } catch (error) { keep("stopped", String(error.stack ?? error).slice(0, 1500)); shot("stopped"); keep("screenWords", await page.locator("body").innerText({ timeout: 5000 }).catch(() => "")); writeFileSync(join(OUT, "stopped.html"), await page.content().catch(() => "")); throw error; }
  finally { writeFileSync(join(OUT, "app-output.txt"), log.join("")); await app.close(); model.closeAllConnections(); model.close(); }
});
