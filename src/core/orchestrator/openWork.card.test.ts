/**
 * The first mate's read of one card (the approved plan's words: "its words,
 * fields, thread, choices and what each does; its markup only with one
 * option, which the answer names", with each fact said once), driven through
 * a real CrewSupervisor (tests/helpers/crewHarness.ts).
 */
import { describe, expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  reportTurn,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { pickFrom, seededRandom } from "../../../tests/helpers/seededRandom";
import { type OpenWorkHost, openWorkHost, readOpenWork } from "./openWork";

fakeCrewTimersEachTest();

const BODY =
  '<p>You asked when counting <b>starts</b>.</p><svg viewBox="0 0 750 90" aria-label="Trees by field"><text x="1" y="2">North</text><text x="1" y="9">412 trees</text></svg>' +
  '<fieldset><legend>When should counting start?</legend><label><input type="radio" name="start" value="spring" data-inf-recommended> In spring</label><label><input type="radio" name="start" value="autumn"> In autumn</label><label><input type="radio" name="start" value="other" data-inf-write-in> Something else</label></fieldset>' +
  '<label for="n">Note</label><textarea id="n" name="note"></textarea>';

/** An open_work answer's body, below the line saying when it was read. */
const afterReadAt = (text: string) => text.slice(text.indexOf("\n") + 1);

async function harvestCard() {
  const crewmate = fakeCrewmate();
  const h = setup(crewmate);
  const { taskId } = await h.supervisor.intake.commission({
    title: "Plan the harvest count",
    intent: intentOf("plan the harvest count"),
  });
  await tick();
  const cardId = `card-${taskId}-start`;
  await h.specs
    .find((spec) => spec.taskId === taskId)
    ?.onCard?.({
      id: cardId,
      title: "When does counting start?",
      body: BODY,
      asking: true,
      actions: [
        { id: "use", label: "Use this", default: true },
        { id: "devices", label: "Open Devices", effect: { kind: "open", target: "devices" } },
      ],
    } as never);
  await reportTurn(crewmate, taskId, "I asked when counting starts.");
  h.supervisor.cards.flushBroadcast();
  const host = openWorkHost(h.tasks, h.supervisor);
  const read = async (input: object = {}, from: OpenWorkHost = host) =>
    afterReadAt((await readOpenWork(from, { card: cardId, ...input })).text);
  return { h, host, cardId, read };
}

/** Every part of a read, joined; only a read that names a next part has part lines. */
async function wholeRead(host: OpenWorkHost, input: object): Promise<string> {
  const PART = /^part \d+ of \d+(?:; the rest continues: .* with next "([^"]+)")?\n/;
  let text = afterReadAt((await readOpenWork(host, input)).text);
  let part = PART.exec(text);
  if (!part?.[1]) return text;
  let whole = "";
  while (part) {
    whole += text.slice(part[0].length);
    if (!part[1]) break;
    text = afterReadAt((await readOpenWork(host, { next: part[1] })).text);
    part = PART.exec(text);
  }
  return whole;
}

describe("open_work card", () => {
  it("reads an open card's words, drawings, fields and what each choice does, and names the markup read", async () => {
    const { read } = await harvestCard();
    const text = await read();
    expect(text).not.toMatch(/\n\s/);
    const card = JSON.parse(text);
    expect(card.body).toBe(
      "You asked when counting starts.\n\nWhen should counting start?\nIn spring In autumn Something else\n\nNote",
    );
    expect(card.drawings).toBe("drawing: Trees by field | North | 412 trees");
    expect(card.fields).toBe("start: spring (recommended), autumn, other (write-in)\nnote: text");
    expect(card.actions).toContainEqual({ id: "use", label: "Use this", default: true });
    expect(card.actions).toContainEqual({
      id: "devices",
      label: "Open Devices",
      effect: { kind: "open", target: "devices" },
    });
    expect(card.markup).toBe("left out; open_work with card and markup true reads it");
    expect(card).not.toHaveProperty("messages");
    expect(await read({ markup: true })).toBe(BODY);
  });

  it("says the captain's waiting words once, in the thread", async () => {
    const { h, cardId, read } = await harvestCard();
    h.supervisor.cards.addMessage(cardId, "captain", "Which field is first?");
    const text = await read();
    expect(text.split("Which field is first?")).toHaveLength(2);
    const card = JSON.parse(text);
    expect(card.messages).toMatchObject([{ who: "captain", text: "Which field is first?" }]);
    expect(card.waits_on).toBe("its author's answer");
  });

  it("reads a closed card's choice and answers whole beside its words", async () => {
    const { h, cardId, read } = await harvestCard();
    const card = h.supervisor.cards.get(cardId);
    if (!card) throw new Error("no card");
    const answers = [{ name: "start", values: ["autumn"], labels: ["In autumn"], changed: true }];
    h.supervisor.cards.resolve(card, "use", "Use this", { answers } as never);
    const past = JSON.parse(await read());
    expect(past.state).toBe("closed");
    expect(past.ending.chose).toBe("Use this");
    expect(past.body).toContain("When should counting start?");
    expect(await read({ markup: true })).toBe(BODY);
  });

  it("asks for a card when markup comes without one", async () => {
    const { host } = await harvestCard();
    expect((await readOpenWork(host, { markup: true })).text).toBe(
      "markup reads one card's body: pass card with it.",
    );
  });

  // The rule: for every card, the markup read gives its body back exactly as saved, however many parts it takes.
  it("gives any body back as saved through the markup read", async () => {
    const { host, cardId } = await harvestCard();
    const next = seededRandom(19747);
    const pieces = [
      "<p>Count each tree.</p>",
      "🍎",
      "\n",
      "part 1 of 2\n",
      '{"card_id":"x"}',
      "&amp;&lt;",
      "<script>const a = 1;</script>",
      "é\u2028",
      " ",
    ];
    for (let index = 0; index < 150; index++) {
      const count = Math.floor(next() * 40);
      const repeat = next() < 0.3 ? 1 + Math.floor(next() * 400) : 1;
      let body = "";
      for (let at = 0; at < count; at++) body += pickFrom(next, pieces).repeat(repeat);
      const saved: OpenWorkHost = {
        ...host,
        openCards: () => host.openCards().map((card) => ({ ...card, body })),
      };
      expect(await wholeRead(saved, { card: cardId, markup: true }), `case ${index}`).toBe(body);
    }
  });
});
