// Diagnostic only: takes this checkout's own installed-app journey, keeps
// its first steps, and puts one observing step in place of the window's join.
import { readFileSync, writeFileSync } from "node:fs";

const source = "tests/windows/installed-windows.spec.ts";
let text = readFileSync(source, "utf8").replaceAll("\r\n", "\n");
const replaceOnce = (from, to) => {
  const parts = text.split(from);
  if (parts.length !== 2) throw new Error(`${parts.length - 1} places for: ${from}`);
  text = parts.join(to);
};
const steps = text.match(/^ {2}await test\.step\(/gm)?.length ?? 0;
if (steps < 10) throw new Error(`only ${steps} steps found`);
text = text.replace(/^ {2}await test\.step\(/gm, "  await labStep(");
const helpers = readFileSync("lab/observe.ts", "utf8").replaceAll("\r\n", "\n");
replaceOnce(
  'test("the Windows installer installs for this person',
  `${helpers}\ntest("the Windows installer installs for this person`,
);
const title = text.match(/^ {2}await labStep\("the window joins a home by its pasted link/m);
if (!title) throw new Error("no join step");
text = `${text.slice(0, title.index)}  await labStep("lab: join and watch", async () => {
    await labJoinAndWatch(join(appData, "infinitary"), executable, localAppData);
  });

${text.slice(title.index)}`;
writeFileSync("tests/windows/lab-join.spec.ts", text);
console.log(`kept 3 of ${steps} steps and added one`);
