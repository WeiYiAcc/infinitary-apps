// electron.exe probe.cjs <opener bundle> <case> <out folder>: one launch path of that version's own opener, in Electron's main process.
const { app } = require("electron");
const cp = require("node:child_process"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const [bundle, name, out] = process.argv.slice(-3);
const began = Date.now(), spawned = [], real = cp.spawn;
cp.spawn = function (program, args, options) {
  const at = Date.now(), child = real.call(cp, program, args, options);
  const seen = { program, args: args.map((a) => a.replace(/infinitary-step-\w+/, "infinitary-step-X")), detached: options.detached, stdio: options.stdio, windowsHide: options.windowsHide, pid: child.pid };
  child.once("error", (e) => { seen.error = `${e.code}: ${e.message}`; });
  child.once("exit", (code, signal) => Object.assign(seen, { exit: code, signal, exitAfterMs: Date.now() - at }));
  spawned.push(seen);
  return child;
};
const opener = require(bundle);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== "PSMODULEPATH"));
const alias = path.join(process.env.LOCALAPPDATA, "Microsoft", "WindowsApps", "wt.exe");
const marker = path.join(os.tmpdir(), "lab-command-ran.txt");
const RUN = { runId: "lab", task: "lab", generation: 1, title: "Run the harmless lab command", command: `Write-Output 'harmless lab command'; Set-Content -LiteralPath "$env:TEMP\\lab-command-ran.txt" -Value ran` };
const attempt = (f) => { try { return f(); } catch (e) { return `throws ${e.code ?? e.name}`; } };
const stepDirs = () => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("infinitary-step-")).map((n) => path.join(os.tmpdir(), n));
const read = (dir, file) => attempt(() => fs.readFileSync(path.join(dir, file), "utf8").trim().slice(0, 200));
const look = (dir) => ({ files: attempt(() => fs.readdirSync(dir)), pid: read(dir, "pid"), status: read(dir, "status"), wrapperAlive: attempt(() => { process.kill(Number(read(dir, "pid")), 0); return true; }) });
const shot = (file) => { try { cp.execFileSync("powershell.exe", ["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save($env:SHOT)"], { env: { ...env, SHOT: file }, windowsHide: true, timeout: 20000 }); return "taken"; } catch (e) { return String(e.message).slice(0, 200); } };
const HOLD = Number(process.env.LAB_HOLD_MS ?? 9000);
/** Waits until the wrapper wrote its number, up to HOLD, then 2.5 s more for its window to draw. */
const settle = async (dirOf) => { const until = Date.now() + HOLD; let dir; while (Date.now() < until) { dir = dirOf(); if (dir && fs.existsSync(path.join(dir, "pid"))) break; await wait(100); } await wait(2500); return dir; };

async function facts() {
  const names = (p) => attempt(() => fs.readdirSync(p).length);
  return {
    versions: { electron: process.versions.electron, node: process.versions.node, uv: process.versions.uv }, os: os.release(),
    aliasOnPath: (process.env.PATH ?? "").toLowerCase().split(";").some((e) => e.replace(/\\+$/, "") === path.dirname(alias).toLowerCase()),
    alias: {
      listedInItsFolder: attempt(() => fs.readdirSync(path.dirname(alias)).includes("wt.exe")),
      existsSync: fs.existsSync(alias), accessSync: attempt(() => { fs.accessSync(alias); return "ok"; }),
      statSync: attempt(() => { fs.statSync(alias); return "ok"; }), lstatSync: attempt(() => { const s = fs.lstatSync(alias); return `ok, size ${s.size}, link ${s.isSymbolicLink()}`; }),
      readlinkSync: attempt(() => fs.readlinkSync(alias)),
    },
    windowsAppsEntries: names(path.dirname(alias)),
    foundByOpener: { "wt.exe": opener.onPath(env)("wt.exe") ?? null, "powershell.exe": opener.onPath(env)("powershell.exe") ?? null },
  };
}
async function shipped() {
  const stop = new AbortController(), before = stepDirs();
  const ended = opener.runInTerminal(RUN, { platform: "win32", signal: stop.signal }).then((r) => ({ result: r, afterMs: Date.now() - began }));
  const dir = await settle(() => stepDirs().find((d) => !before.includes(d)));
  const seen = look(dir), picture = shot(path.join(out, `${name}.png`));
  const already = await Promise.race([ended, wait(50).then(() => "still waiting for a result")]);
  stop.abort();
  return { whileOpen: seen, picture, answerAfterThisLong: already };
}
/** The shipped wrapper and launch, with one thing chosen: the program found, or how it is started. */
async function isolated(command, start) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "infinitary-step-")), file = path.join(dir, "step.ps1");
  fs.writeFileSync(file, opener.powershellWrapper({ dir, command: RUN.command, words: opener.wrapperWords(RUN) }));
  const open = command(file); if (!open) return { open: "none found" };
  const answer = start ? await start(open) : await opener.labStarted(open, env);
  await settle(() => dir);
  return { startedAnswer: answer, whileOpen: look(dir), picture: shot(path.join(out, `${name}.png`)) };
}
const ps = (file) => opener.openCommand(file, "win32", env, (n) => (n === "powershell.exe" ? opener.onPath(env)(n) : undefined));
const plain = (options) => (open) => new Promise((resolve) => { const c = cp.spawn(open.program, open.args, { env, windowsHide: false, ...options }); c.once("error", (e) => resolve(String(e.code))); c.once("spawn", () => { c.unref(); resolve("spawned"); }); });
const cases = {
  facts, shipped,
  "windows-terminal": () => isolated((file) => opener.openCommand(file, "win32", env, (n) => (n === "wt.exe" ? alias : undefined))),
  "console-fallback": () => isolated(ps),
  "fallback-not-detached": () => isolated(ps, plain({ detached: false, stdio: "ignore" })),
  "fallback-detached-inherit": () => isolated(ps, plain({ detached: true, stdio: "inherit" })),
  "fallback-not-detached-inherit": () => isolated(ps, plain({ detached: false, stdio: "inherit" })),
  "fallback-through-conhost": () => isolated((file) => { const open = ps(file); return { program: path.join(process.env.SystemRoot, "System32", "conhost.exe"), args: [open.program, ...open.args] }; }),
  "fallback-through-start": () => isolated((file) => { const open = ps(file); return { program: path.join(process.env.SystemRoot, "System32", "cmd.exe"), args: ["/d", "/c", "start", "", open.program, ...open.args] }; }, plain({ detached: false, stdio: "ignore", windowsHide: true })),
  "detached-exit-7": async () => { const child = cp.spawn(opener.onPath(env)("powershell.exe"), ["-NoProfile", "-Command", "exit 7"], { env, detached: true, stdio: "ignore", windowsHide: false }); await new Promise((r) => { child.once("exit", r); setTimeout(r, 8000); }); return {}; },
};
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  let value; try { fs.rmSync(marker, { force: true }); value = await cases[name](); } catch (e) { value = { threw: String(e.stack).slice(0, 600) }; }
  const dirs = stepDirs(); for (const d of dirs) { const p = Number(read(d, "pid")); if (p) try { cp.execFileSync("taskkill", ["/F", "/T", "/PID", String(p)], { windowsHide: true }); } catch {} }
  await wait(300); for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify({ case: name, tookMs: Date.now() - began, spawned, ...value, stagedCommandRan: fs.existsSync(marker) }, null, 1));
  app.exit(0);
});
