import { NON_COPY } from "@shared/cardHeadings";
import type { CardAction } from "@shared/cards";
import { type BodyNode, parsedBody } from "@shared/cardWords";
import { seatTool } from "../axi/appToolWords";
import { servedBodyWords } from "./readerData";

/** Marks a card's own words for an agent: an unsafe data reader's come back fenced. */
type Served = (words: string) => string;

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
  const { effect } = action;
  return {
    id: action.id,
    label: served(action.label),
    ...(action.default ? { default: true } : {}),
    ...(effect
      ? {
          effect:
            effect.kind === "merge" && effect.asksFirst
              ? { ...effect, asksFirst: served(effect.asksFirst) }
              : effect,
        }
      : {}),
    ...(action.danger ? { danger: true } : {}),
    ...(action.declines ? { declines: true } : {}),
    ...(action.until ? { until: action.until } : {}),
    ...(action.care ? { care: action.care } : {}),
    ...(action.passes ? { passes: action.passes } : {}),
    ...(action.critique ? { critique: true } : {}),
  };
}

const nameOf = (node: BodyNode): string => node.name?.toLowerCase() ?? "";
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const textOf = (node: BodyNode): string =>
  node.data ?? (node.children ?? []).map((child) => textOf(child as BodyNode)).join(" ");

/** An SVG's elements that hold words a person reads. */
const DRAWN_WORDS: ReadonlySet<string> = new Set(["text", "title", "desc", "foreignobject"]);

/** One line for each drawing's labels, in order, and each picture's description. */
function drawnWords(nodes: readonly BodyNode[]): string[] {
  return nodes.flatMap((node) => {
    const name = nameOf(node);
    if (NON_COPY.has(name)) return [];
    if (name === "img") {
      const alt = oneLine(node.attribs?.alt ?? "");
      return alt ? [`picture: ${alt}`] : [];
    }
    const children = (node.children ?? []) as BodyNode[];
    if (name !== "svg") return drawnWords(children);
    const labels = [node.attribs?.["aria-label"] ?? "", ...svgWords(children)]
      .map(oneLine)
      .filter(Boolean);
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

/** One line for each named field: the values it may send, or the text it holds. */
function fieldWords(nodes: readonly BodyNode[]): string[] {
  const fields = new Map<string, string[]>();
  const add = (name: string, value: string, attribs: Record<string, string>) => {
    const marks = [
      ...(attribs["data-inf-recommended"] !== undefined ? ["recommended"] : []),
      ...(attribs["data-inf-write-in"] !== undefined ? ["write-in"] : []),
    ];
    const said = `${oneLine(value)}${marks.length ? ` (${marks.join(", ")})` : ""}`.trim();
    fields.set(name, [...(fields.get(name) ?? []), ...(said ? [said] : [])]);
  };
  const walk = (all: readonly BodyNode[], select?: string) => {
    for (const node of all) {
      const element = nameOf(node);
      if (NON_COPY.has(element)) continue;
      const attribs = node.attribs ?? {};
      const children = (node.children ?? []) as BodyNode[];
      if (element === "input" && attribs.name) add(attribs.name, attribs.value ?? "", attribs);
      else if (element === "textarea" && attribs.name) add(attribs.name, textOf(node), attribs);
      else if (element === "option" && select) {
        const value = attribs.value ?? textOf(node);
        if (value) add(select, value, attribs);
      } else if (element === "select" && attribs.name) {
        fields.set(attribs.name, fields.get(attribs.name) ?? []);
        walk(children, attribs.name);
      } else walk(children, select);
    }
  };
  walk(nodes);
  return [...fields].map(([name, values]) => `${name}: ${values.join(", ") || "text"}`);
}
