// Diagnostic only: starts and kills the installed app's background work run
// until one start stops part way, then keeps its threads and memory.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, appendFileSync, copyFileSync } from "node:fs";
import { join } from "node:path";

const mode = process.env.LOOP_MODE;
const burners = Number(process.env.LOOP_LOAD ?? 0);
const minutes = Number(process.env.LOOP_MINUTES ?? 20);
const evidence = process.env.LOOP_EVIDENCE;
mkdirSync(evidence, { recursive: true });
const programs = join(process.env.LOCALAPPDATA, "Programs");
const exe = readdirSync(programs)
  .map((name) => join(programs, name, "Infinitary.exe"))
  .find((path) => existsSync(path));
if (!exe) throw new Error(`no Infinitary.exe under ${programs}`);
const work = join(process.env.APPDATA, "infinitary", "work");
mkdirSync(work, { recursive: true });
const logFile = join(work, "work.log");
const say = (line) => {
  console.log(line);
  appendFileSync(join(evidence, "loop.log"), `${line}\n`);
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

execFileSync("openssl", ["req", "-x509", "-newkey", "ed25519", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "365", "-subj", "/CN=stand-in"], { stdio: "inherit" });
writeFileSync(
  join(work, "home.json"),
  JSON.stringify({
    version: 1,
    grant: {
      at: "127.0.0.1:47999",
      homeKey: createHash("sha256").update(randomBytes(32)).digest("base64url"),
      deviceId: "stand-in-device",
      kind: "work",
      key: readFileSync("key.pem", "utf8"),
      cert: readFileSync("cert.pem", "utf8"),
      onHomeMac: true,
    },
    name: "Stand-in home",
    joinedAt: Date.now(),
  }),
);

const TASK = "restart-loop";
if (mode === "task") {
  const xml = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Triggers /><Principals><Principal id="Author"><UserId>${process.env.USERDOMAIN}\\${process.env.USERNAME}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>Parallel</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><AllowHardTerminate>true</AllowHardTerminate><AllowStartOnDemand>true</AllowStartOnDemand><Enabled>true</Enabled><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><Priority>4</Priority></Settings>
<Actions Context="Author"><Exec><Command>${exe}</Command><Arguments>work run --background</Arguments></Exec></Actions></Task>`;
  writeFileSync("task.xml", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, "utf16le")]));
  execFileSync("schtasks", ["/create", "/tn", TASK, "/xml", "task.xml", "/f"], { stdio: "inherit" });
}
const env = { ...process.env };
for (const name of Object.keys(env)) if (/^(GITHUB|ACTIONS|RUNNER)_/i.test(name)) delete env[name];
const start = () => {
  if (mode === "task") {
    execFileSync("schtasks", ["/run", "/tn", TASK], { stdio: "ignore" });
    return null;
  }
  const child = spawn(exe, ["work", "run", "--background"], { stdio: "ignore", detached: true, env });
  child.ended = null;
  child.on("exit", (code) => (child.ended = code ?? -1));
  child.unref();
  return child;
};
const apps = () =>
  spawnSync("tasklist", ["/fi", "imagename eq Infinitary.exe", "/fo", "csv", "/nh"], { encoding: "utf8" }).stdout
    .split(/\r?\n/)
    .filter((line) => /^"Infinitary/i.test(line)).length;
const killAll = () => spawnSync("taskkill", ["/im", "Infinitary.exe", "/t", "/f"], { stdio: "ignore" });
const logSize = () => (existsSync(logFile) ? statSync(logFile).size : 0);
const newText = (from) => {
  if (!existsSync(logFile)) return "";
  const bytes = readFileSync(logFile);
  return bytes.subarray(bytes.length < from ? 0 : from).toString("utf8");
};

const cdb = process.env.CDB;
function keepStall(round, text) {
  const dir = join(evidence, `stall-${round}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "new-log.txt"), text);
  const list = spawnSync(
    "powershell",
    ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='Infinitary.exe'\" | Select ProcessId,ParentProcessId,CommandLine,CreationDate,KernelModeTime,UserModeTime,ThreadCount | ConvertTo-Json -Depth 3"],
    { encoding: "utf8" },
  ).stdout;
  writeFileSync(join(dir, "processes.json"), list);
  for (const name of readdirSync(work)) {
    try {
      if (statSync(join(work, name)).isFile() && statSync(join(work, name)).size < 2e6 && name !== "home.json") copyFileSync(join(work, name), join(dir, `work-${name}`));
    } catch {}
  }
  const rows = [JSON.parse(list || "[]")].flat();
  const main = rows.find((row) => /work"?\s+"?run/.test(row.CommandLine ?? "") && !/--type=/.test(row.CommandLine ?? ""));
  if (!main) return say("no main process at the stall");
  const pid = String(main.ProcessId);
  const threads = () =>
    spawnSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${pid}).Threads | Select Id,ThreadState,WaitReason,TotalProcessorTime | ConvertTo-Csv -NoTypeInformation`], { encoding: "utf8" }).stdout;
  writeFileSync(join(dir, "threads-1.csv"), threads());
  const dump = join(dir, "main.dmp");
  const live = spawnSync(cdb, ["-pv", "-p", pid, "-c", `.dump /ma ${dump}; !locks; ~*k 60; q`], { encoding: "utf8", timeout: 300_000, maxBuffer: 1e9 });
  writeFileSync(join(dir, "stacks-live.txt"), `${live.stdout}\n${live.stderr}`);
  writeFileSync(join(dir, "threads-2.csv"), threads());
  killAll();
  const sym = "srv*C:\\sym*https://msdl.microsoft.com/download/symbols;srv*C:\\sym*https://symbols.electronjs.org";
  const read = spawnSync(cdb, ["-z", dump, "-y", sym, "-c", ".reload; ~*kn 100; !locks; !peb; lm; q"], { encoding: "utf8", timeout: 900_000, maxBuffer: 1e9 });
  writeFileSync(join(dir, "stacks.txt"), `${read.stdout}\n${read.stderr}`);
  say(read.stdout.slice(0, 60_000));
}

for (let i = 0; i < burners; i += 1) spawn(process.execPath, ["-e", "for(;;);"], { stdio: "ignore" });
const until = Date.now() + minutes * 60_000;
const took = [];
let round = 0;
let stalls = 0;
killAll();
while (Date.now() < until && stalls < 2) {
  round += 1;
  const from = logSize();
  const began = Date.now();
  const child = start();
  let text = "";
  let reached = false;
  let ended = false;
  while (Date.now() - began < 40_000) {
    text = newText(from);
    if (text.includes("[crew-job]")) {
      reached = true;
      break;
    }
    if (child && child.ended !== null) {
      ended = true;
      break;
    }
    await sleep(15);
  }
  if (reached) {
    took.push(Date.now() - began);
    if (round <= 3) say(`round ${round} reached in ${Date.now() - began} ms:\n${text}`);
    await sleep(round % 10 === 0 ? 8_000 : Math.random() * 500);
    if (round === 1) {
      await sleep(5_000);
      say(`round 1 whole log:\n${newText(from)}`);
    }
  } else if (ended || apps() === 0) {
    say(`round ${round} ENDED before the crew job, code ${child?.ended}:\n${text}`);
    if (round <= 2) throw new Error("the first starts do not get there at all");
  } else {
    stalls += 1;
    say(`round ${round} STALLED after ${Date.now() - began} ms:\n${text}`);
    keepStall(round, text);
  }
  killAll();
  while (apps() > 0) await sleep(20);
  if (round % 50 === 0) say(`${round} rounds, ${stalls} stalls, slowest ${Math.max(...took)} ms, ${Math.round((until - Date.now()) / 1000)} s left`);
}
took.sort((a, b) => a - b);
say(`DONE ${mode} load ${burners}: ${round} rounds, ${stalls} stalls; median ${took[took.length >> 1]} ms, slowest ${took.at(-1)} ms`);
process.exit(0);
