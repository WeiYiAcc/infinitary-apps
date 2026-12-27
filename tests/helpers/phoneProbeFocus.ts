import type { Core } from "@core/index";
import { seedTask } from "@core/tasks/seedTask";
import { clearPhoneCards } from "./phoneCrewCards";

/** Diagnostic only (a tmp/ branch): a row of decisions, and one update that changes several of them at once. */
type Berth = { taskId: string; title: string; cardId: string; version: number; story: string; lines: number };
let berths: Berth[] = [];

function put(core: Core, berth: Berth) {
  const cards = core.services.supervisor.cards;
  const lines = Array.from(
    { length: berth.lines },
    (_, line) => `<p>Berth note ${line + 1}, version ${berth.version}: the northern entrance was sounded at low water and the chart shows each depth beside its buoy.</p>`,
  ).join("\n");
  const id = cards.emitCrewmateCard(
    berth.taskId,
    {
      id: berth.story,
      title: berth.title,
      body: `${lines}<fieldset><legend>Which berth?</legend><label><input type="radio" name="berth" value="a"> North</label><label><input type="radio" name="berth" value="b"> South</label></fieldset>`,
      actions: [
        { id: "later", label: "Not now" },
        { id: "start", label: "Start", default: true },
      ],
    },
    berth.title,
    "Opus 5.5",
    "on Mac mini",
  );
  cards.closeOut({ kind: "crewmate", taskId: berth.taskId }, "idle");
  return id;
}

export async function raiseProbeCards(core: Core, said: string) {
  const { round, count, lines } = JSON.parse(said) as { round: string; count: number; lines: number };
  await clearPhoneCards(core);
  berths = [];
  for (let n = 0; n < count; n++) {
    const task = seedTask(core.services.tasks, {
      id: `probe-${round}-${n}`,
      title: `Berth ${round} ${n}`,
      status: "idle",
    });
    const berth: Berth = { taskId: task.id, title: `Berth ${round} ${n}`, cardId: "", version: 1, story: `berth-${round}-${n}`.toLowerCase(), lines };
    berth.cardId = put(core, berth);
    berths.push(berth);
  }
  core.services.supervisor.cards.flushBroadcast();
  return { titles: berths.map((berth) => berth.title) };
}

/** Titles to revise and to close, all sent to the phone in one update. */
export async function changeProbeCards(core: Core, said: string) {
  const { revise, close, arrive } = JSON.parse(said) as { revise: string[]; close: string[]; arrive?: string };
  for (const title of revise) {
    const berth = berths.find((each) => each.title === title);
    if (!berth) throw new Error(`No berth ${title}`);
    berth.version += 1;
    put(core, berth);
  }
  for (const title of close) {
    const berth = berths.find((each) => each.title === title);
    if (berth) await core.dispatch("inf:cards:close", [berth.cardId]);
  }
  if (arrive) {
    const task = seedTask(core.services.tasks, { id: `probe-new-${arrive}`, title: `Berth ${arrive}`, status: "idle" });
    const berth: Berth = { taskId: task.id, title: `Berth ${arrive}`, cardId: "", version: 1, story: `berth-new-${arrive}`.toLowerCase(), lines: 5 };
    berth.cardId = put(core, berth);
    berths.push(berth);
  }
  core.services.supervisor.cards.flushBroadcast();
  return { ok: true };
}
