const LAB_LEG = process.env.LAB_LEG ?? "fresh";
const LAB_FIXED_SETUP = process.env.LAB_FIXED_SETUP ?? "";
const LAB_KEPT = [
  /^it installed for this person alone/,
  /^it opened after install the way/,
  /^with no Git on the PC/,
  /^lab: /,
];
const labStarted = Date.now();
const labMarks: string[] = [];
function labMark(text: string) {
  const line = `+${((Date.now() - labStarted) / 1000).toFixed(1)}s ${text}`;
  console.log(line);
  labMarks.push(line);
  keep("lab-marks.txt", `${labMarks.join("\n")}\n`);
}
const labWait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
function labEndApps(which: () => readonly { readonly pid: number }[]) {
  for (const { pid } of which()) {
    try {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } catch {}
  }
}
async function labStep(title: string, body: () => unknown) {
  if (!LAB_KEPT.some((kept) => kept.test(title))) return;
  labMark(`start: ${title.slice(0, 90)}`);
  try {
    await test.step(title, body as () => Promise<void>);
    labMark(`done: ${title.slice(0, 90)}`);
  } catch (error) {
    labMark(`failed: ${title.slice(0, 90)} ${String(error).slice(0, 600)}`);
    throw error;
  }
  if (!title.startsWith("with no Git on the PC")) return;
  // The first window opened with no Git found; the next launch opens it anew.
  labEndApps(topAppProcesses);
  await expect.poll(() => topAppProcesses().length, { timeout: 30_000 }).toBe(0);
}

type LabHome = Awaited<ReturnType<typeof standInHome>>;

/** Everything one reading can say, with no name, id or address in it. */
async function labLook(dataDir: string, home: LabHome | null, launched: InstalledApp | null) {
  const workDir = join(dataDir, "work");
  const listed = (dir: string) => {
    try {
      return readdirSync(dir).sort();
    } catch {
      return null;
    }
  };
  const windows = topAppProcesses().map(({ pid }) => pid);
  const works = workRunProcesses().map(({ pid }) => pid);
  const runs = runProcesses().map(({ pid }) => pid);
  const said = {
    workFolder: listed(workDir),
    workFolderHasGrant: new JoinedHome(workDir).read() !== null,
    windowFolder: listed(join(dataDir, "joined")),
    windowHasGrant: new JoinedHome(join(dataDir, "joined")).read() !== null,
    workTask: runTask(serviceLabel("release"))?.state ?? null,
    commandTask: runTask(runLabelOf("release"))?.state ?? null,
    workRuns: works.length,
    commandRuns: runs.length,
    windows: windows
      .filter((pid) => !works.includes(pid) && !runs.includes(pid))
      .map((pid) => ({ shown: showsWindow(pid) })),
    home: home
      ? {
          computers: home.pairing.list().map((device) => {
            const { kind, abilities } = device as unknown as { kind: string; abilities?: unknown };
            return { kind, abilities: abilities ?? null };
          }),
          timesReachedForWork: home.reached.length,
        }
      : "stopped",
    pages: launched ? await labPages(launched) : [],
  };
  return said;
}

async function labPages(launched: InstalledApp) {
  const browser = launched.page.context().browser();
  if (!browser?.isConnected()) return "the window's program has gone";
  const pages = browser.contexts().flatMap((context) => context.pages());
  return Promise.all(
    pages.map((page) =>
      diagnosticReading(
        page.evaluate(async () => {
          const soon = (asked: Promise<unknown> | undefined) =>
            Promise.race([
              Promise.resolve(asked).then(
                (value) => ({ answered: value ?? null }),
                (error) => ({ refused: String(error).slice(0, 160) }),
              ),
              new Promise((resolve) => setTimeout(() => resolve("no answer in 3 s"), 3_000)),
            ]) as Promise<{ answered?: Record<string, unknown> } | string>;
          const thisMac = await soon(window.infinitary?.devices?.thisMac?.());
          const look = await soon(window.infinitary?.settings?.getPreferences?.());
          const root = document.getElementById("root");
          return {
            drawnParts: root?.childElementCount ?? null,
            words: (document.body?.innerText ?? "").replace(/\s+/g, " ").slice(0, 400),
            thisMac:
              typeof thisMac === "object" && thisMac.answered
                ? {
                    role: thisMac.answered.role,
                    contact: thisMac.answered.contact,
                    controlOff: thisMac.answered.controlOff,
                    takesWork: thisMac.answered.takesWork,
                  }
                : thisMac,
            look: typeof look === "object" ? Object.keys(look) : look,
            workSetup: await soon(window.infinitary?.devices?.workSetup?.()),
          };
        }),
      ),
    ),
  );
}

async function labShot(name: string) {
  if (evidence) screenshot(join(evidence, `${name}.png`));
}

/** Reads the window twice a second until it has drawn something, or the time is up. */
async function labDrawn(launched: InstalledApp, limitMs: number): Promise<number | null> {
  const began = Date.now();
  while (Date.now() - began < limitMs) {
    const browser = launched.page.context().browser();
    const pages = browser?.isConnected() ? browser.contexts().flatMap((c) => c.pages()) : [];
    for (const page of pages) {
      const count = await diagnosticReading(
        page.evaluate(() => document.getElementById("root")?.childElementCount ?? 0),
      );
      if (typeof count === "number" && count > 0) return Date.now() - began;
    }
    await labWait(500);
  }
  return null;
}

async function labWatch(
  title: string,
  forMs: number,
  everyMs: number,
  dataDir: string,
  home: LabHome | null,
  launched: InstalledApp | null,
  until?: (said: Awaited<ReturnType<typeof labLook>>) => boolean,
) {
  const began = Date.now();
  for (;;) {
    const said = await labLook(dataDir, home, launched);
    labMark(`${title}, after ${Math.round((Date.now() - began) / 1000)} s: ${JSON.stringify(said)}`);
    if (until?.(said)) return true;
    if (Date.now() - began >= forMs) return false;
    await labWait(everyMs);
  }
}

/** Passes a connection on to the home, each direction `oneWay()` ms late, as across a network. */
async function labRelay(to: number, oneWay: () => number) {
  const live = new Set<import("node:net").Socket>();
  const relay = createServer((near) => {
    const far = connect(to, "127.0.0.1");
    for (const [from, onward] of [
      [near, far],
      [far, near],
    ] as const) {
      live.add(from);
      const late = (act: () => void) =>
        setTimeout(() => {
          if (!onward.destroyed) act();
        }, oneWay());
      from.on("data", (data) => late(() => onward.write(data)));
      from.on("end", () => late(() => onward.end()));
      from.on("close", () => {
        live.delete(from);
        late(() => onward.destroy());
      });
      from.on("error", () => {});
    }
  });
  await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
  return {
    port: (relay.address() as import("node:net").AddressInfo).port,
    close: () => {
      relay.close();
      for (const socket of live) socket.destroy();
    },
  };
}

type LabSaid = Awaited<ReturnType<typeof labLook>>;

/** The work runs, the home heard it, and (where the version tells) the window says it takes work. */
const labWorks = (said: LabSaid) =>
  said.workTask === "Running" && said.home !== "stopped" && said.home.timesReachedForWork > 0;
const labSays = (said: LabSaid) =>
  labWorks(said) && Array.isArray(said.pages) && JSON.stringify(said.pages).includes('"takesWork":true');

/** Ends the window as a person quitting it does; the work's own run is left. */
async function labQuitWindow(launched: InstalledApp) {
  const works = new Set(workRunProcesses().map(({ pid }) => pid));
  labEndApps(() => topAppProcesses().filter(({ pid }) => !works.has(pid)));
  await launched.close().catch(() => undefined);
  labMark("the window's program was ended");
  await labWait(3_000);
}

async function labJoinAndWatch(dataDir: string, _executable: string, _localAppData: string) {
  const home = await standInHome({ anotherComputer: true });
  let oneWay = 0;
  const relay = await labRelay(home.port, () => oneWay);
  let launched: InstalledApp | null = await launchInstalled({ ownDataDir: dataDir });
  try {
    await joinReady(launched.page);
    labMark(`before the join: ${JSON.stringify(await labLook(dataDir, home, launched))}`);
    const { link } = home.pairing.invite({
      kind: "mac",
      at: `127.0.0.1:${relay.port}`,
      abilities: { control: false, work: true },
    });
    labMark(`leg ${LAB_LEG}: the link says it can ${/[?&]can=([a-z]+)/.exec(link)?.[1] ?? "do both"}`);
    await launched.page.evaluate((text) => {
      void window.infinitary.devices.join(text);
    }, link);
    labMark("the window was given the link");
    await expect.poll(() => home.pairing.list().length, { timeout: 120_000 }).toBe(1);
    labMark("the home lists the computer");
    if (LAB_LEG === "upgraded") {
      const old = await labWatch("after the join on the published version", 60_000, 15_000, dataDir, home, launched, labWorks);
      labMark(`the published version set the work up: ${old}`);
      await labShot("1-published-version-after-join");
      await labQuitWindow(launched);
      launched = null;
      expect(old).toBe(false);
      const [installer] = readdirSync(LAB_FIXED_SETUP).filter((name) => name.endsWith("-setup.exe"));
      execFileSync(join(LAB_FIXED_SETUP, installer), ["/S"], { stdio: "ignore", timeout: 300_000 });
      labMark("the fixed version was installed over it, and no link was given again");
      launched = await launchInstalled({ ownDataDir: dataDir });
      labMark("the fixed version's window was opened");
    }
    const working = await labWatch("on the fixed version", 3 * 60_000, 3_000, dataDir, home, launched, labSays);
    labMark(`the work was set up, and the window says it takes work: ${working}`);
    await labShot("2-fixed-version-working");
    expect(working).toBe(true);
    await labQuitWindow(launched);
    launched = null;
    oneWay = 150;
    labMark("the link is now 150 ms late each way");
    const opening = Date.now();
    launched = await launchInstalled({ ownDataDir: dataDir });
    labMark(`the window's page was up ${Date.now() - opening} ms after the start`);
    const first = await labDrawn(launched, 60_000);
    labMark(
      first === null
        ? "the restarted window drew nothing in 60 s"
        : `the restarted window drew ${Date.now() - opening} ms after the start`,
    );
    const again = await labWatch("after the restart", 60_000, 3_000, dataDir, home, launched, labSays);
    labMark(`after the restart the window says it takes work: ${again}`);
    await labShot("3-restarted-on-a-slow-link");
    expect(first).not.toBeNull();
    expect(again).toBe(true);
  } finally {
    labEndApps(topAppProcesses);
    await launched?.close().catch(() => undefined);
    relay.close();
    await home.close();
  }
}
