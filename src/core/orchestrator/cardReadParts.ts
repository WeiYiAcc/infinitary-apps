import { NON_COPY, textOf } from "@shared/cardHeadings";
import { optionValue, selectOptions } from "@shared/cardQuestions";
import type { CardAction, PastCard } from "@shared/cards";
import { type BodyNode, parsedBody } from "@shared/cardWords";
import { hasHook } from "@shared/codeNames";
import { seatTool } from "../axi/appToolWords";
import { choiceWithAuthorWordsMarked, servedBodyWords } from "./readerData";

/** Marks a card's own words for an agent: an unsafe data reader's come back fenced. */
type Served = (words: string) => string;

/** A closed card with what each choice did, which `PastCard` leaves out so no window can run it. */
export type AgentPastCard = Omit<PastCard, "actions"> & { actions: CardAction[] };

/**
 * A card's body as the first mate reads it: its words, what its drawings and
 * pictures say, and the fields the captain fills with the values each may
 * send. `markup` names the read of the body as saved whenever these differ from it.
 */
export function servedCardParts(
  body: string,
  served: Served,
): { body?: string; drawings?: string; fields?: string; markup?: string } {
  const whole = served(body);
  const words = servedBodyWords(whole);
  if (words === whole) return body ? { body: whole } : {};
  const nodes = parsedBody(body);
  const drawings = drawnWords(nodes).join("\n");
  const fields = fieldWords(nodes).join("\n");
  return {
    ...(words.trim() ? { body: words } : {}),
    ...(drawings ? { drawings: served(drawings) } : {}),
    ...(fields ? { fields: served(fields) } : {}),
    // i18n-exempt: served to the first mate in English
    markup: `left out; ${seatTool("open_work")} with card and markup true reads it`,
  };
}

/** A card's choice and what pressing it does. */
export function servedChoice(action: CardAction, served: Served) {
  const { label, effect, until } = choiceWithAuthorWordsMarked(action, served);
  return {
    id: action.id,
    label,
    ...(action.default ? { default: true } : {}),
    ...(effect ? { effect } : {}),
    ...(action.danger ? { danger: true } : {}),
    ...(action.declines ? { declines: true } : {}),
    ...(until ? { until } : {}),
    ...(action.care ? { care: action.care } : {}),
    ...(action.passes ? { passes: action.passes } : {}),
    ...(action.critique ? { critique: true } : {}),
  };
}

const nameOf = (node: BodyNode): string => node.name?.toLowerCase() ?? "";
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** An SVG's elements that hold words a person reads. */
const DRAWN_WORDS: ReadonlySet<string> = new Set(["text", "title", "desc", "foreignobject"]);

/** One line for each figure's label, each drawing's labels, in order, and each picture's description. */
function drawnWords(nodes: readonly BodyNode[]): string[] {
  return nodes.flatMap((node) => {
    const name = nameOf(node);
    if (NON_COPY.has(name)) return [];
    if (name === "img") {
      const alt = oneLine(node.attribs?.alt ?? "");
      return alt ? [`picture: ${alt}`] : [];
    }
    const children = (node.children ?? []) as BodyNode[];
    const label = oneLine(node.attribs?.["aria-label"] ?? "");
    if (name !== "svg") {
      const inside = drawnWords(children);
      if (name !== "figure" || !label) return inside;
      const repeated = inside.some((line) => `${line} | `.startsWith(`drawing: ${label} | `));
      return repeated ? inside : [`figure: ${label}`, ...inside];
    }
    const labels = [label, ...svgWords(children)].map(oneLine).filter(Boolean);
    return labels.length ? [`drawing: ${labels.join(" | ")}`] : [];
  });
}

function svgWords(nodes: readonly BodyNode[]): string[] {
  return nodes.flatMap((node) => {
    const name = nameOf(node);
    if (NON_COPY.has(name)) return [];
    return DRAWN_WORDS.has(name) ? [textOf(node)] : svgWords((node.children ?? []) as BodyNode[]);
  });
}

/** One line for each named field a person can fill: the values it may send, or the text it holds. */
function fieldWords(nodes: readonly BodyNode[]): string[] {
  const fields = new Map<string, string[]>();
  const add = (name: string, value: string, attribs: BodyNode["attribs"]) => {
    const marks = ["recommended", "write-in"].filter((mark) => hasHook(attribs, mark));
    const said = `${oneLine(value)}${marks.length ? ` (${marks.join(", ")})` : ""}`.trim();
    fields.set(name, [...(fields.get(name) ?? []), ...(said ? [said] : [])]);
  };
  const walk = (all: readonly BodyNode[]) => {
    for (const node of all) {
      const element = nameOf(node);
      const { attribs = {} } = node;
      if (NON_COPY.has(element)) continue;
      if (FIELDS.has(element) && attribs.disabled !== undefined) continue;
      const name = attribs.name;
      if (element === "input" && name) {
        const picked = /^(radio|checkbox)$/i.test(attribs.type ?? "");
        add(name, attribs.value ?? (picked ? "on" : ""), attribs);
      } else if (element === "textarea" && name) {
        // i18n-exempt: served to the first mate in English
        add(name, textOf(node).trim() ? "text, filled with its words in body" : "", attribs);
      } else if (element === "select" && name) {
        fields.set(name, fields.get(name) ?? []);
        for (const { option, disabled } of selectOptions(node)) {
          if (!disabled) add(name, optionValue(option), option.attribs);
        }
      } else walk((node.children ?? []) as BodyNode[]);
    }
  };
  walk(nodes);
  return [...fields].map(([name, values]) => `${name}: ${values.join(", ") || "text"}`);
}

/** Elements whose `disabled` keeps what they hold from being sent. */
const FIELDS: ReadonlySet<string> = new Set(["input", "textarea", "select", "fieldset"]);
