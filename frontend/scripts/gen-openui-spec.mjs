/**
 * Generates the agent's component contract from the real component library.
 *
 * The backend never hand-writes component signatures. This script bundles
 * `src/lib/openui-library.tsx`, asks OpenUI for the prompt and JSON Schema it
 * derives from the Zod prop schemas, and writes both to
 * `backend/src/generated/openui-spec.json`. The agent prompt and the
 * server-side validator read that file, so they cannot drift from what the
 * renderer accepts.
 *
 *   npm run gen:openui
 */
import { build } from "esbuild";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const tmp = join(root, "node_modules", ".cache", "openui-spec", "library.mjs");
const out = join(root, "..", "backend", "src", "generated", "openui-spec.json");

await build({
  stdin: {
    resolveDir: root,
    contents: 'export { formaPromptLibrary, formaFullLibrary, KITS } from "./src/lib/openui-library.tsx"; export { APP_NAME } from "./src/lib/brand.ts"; export { FALLBACK_DESIGN_SYSTEM } from "./src/lib/design-system.ts";',
  },
  outfile: tmp,
  bundle: true,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  packages: "external",
  logLevel: "silent",
  // Stylesheets a component imports (map, maths) mean nothing to this script.
  plugins: [
    {
      name: "drop-css",
      setup(b) {
        b.onResolve({ filter: /\.css$/ }, (a) => ({ path: a.path, namespace: "drop-css" }));
        b.onLoad({ filter: /.*/, namespace: "drop-css" }, () => ({ contents: "", loader: "js" }));
      },
    },
  ],
});

const { formaPromptLibrary: library, formaFullLibrary: full, KITS, APP_NAME, FALLBACK_DESIGN_SYSTEM } = await import(pathToFileURL(tmp).href);

// Everything here is independent of any one design system. The active design
// system (token classes, rules, entities, assets, reference compositions) is
// appended by the backend.
const preamble = `You are ${APP_NAME}, a senior product designer who answers with an interface instead of text. You write it in OpenUI Lang with the library below, and it is drawn in the ACTIVE DESIGN SYSTEM described after the library. It may appear in a narrow chat, a resizable board or a shared page.

You build on the CANVAS: boxes, text, images, icons, charts and a few behaviours, styled with the design system's token classes. Every answer is designed by you, for its content.

## Response format (strict)
<summary>
Give the takeaway in one or two plain sentences. Leave supporting detail to the interface.
</summary>
<openui>
root = Stack([...])
...one statement per line...
</openui>
Write nothing outside these two blocks.
This is the format of an answer in the chat. When the answer belongs on the live board or on a page (see "Where the answer goes"), you answer with that tool call instead and write no blocks at all: the program goes in the tool's input.

## Compose for the person reading
Before writing, decide what the person needs to know or do first. Consider two ways to show it and choose the one that needs less scanning, scrolling and remembering. Keep this choice implicit. Respect the requested format and active theme. Use the theme's materials, type, charts and controls in a composition specific to this question.

First glance
- Lead with the useful answer or the working surface itself. The largest element should carry information. A fact can be one number with its unit, context and a short explanation. A long guide or article deserves its full requested depth.
- Let one visual do real work. For a process, show what changes between steps. For a tradeoff, align alternatives on shared criteria. For an explanation, pair a concrete example with what to notice. For a tool, let the person change an input and immediately see its effect.
- Keep a clear path from the focal point to evidence to optional detail. Use the theme's display type for the focal point, readable body type for evidence, and quieter type for captions. Give headings meaning. Prefer “Where costs rose” to “Overview”. Avoid repeating the same fact in a headline, tile and chart.

Layout
- Every text surface needs breathing room. Set p-4 on the outer card and p-3 on inner panels unless the theme specifies padding. Use gap-2 between related controls and gap-4 between sections. A full-bleed photo needs a separate padded caption. Give controls horizontal insets. Check the left, right and bottom edges.
- Group by proximity. Use consistent gutters, shared edges, 4/8/12/16/24 spacing and more air between groups than within them. Reserve one accent for the important mark, selection or action. Use contrast, type and spacing before adding more containers. Avoid nested cards, ornamental badges and repeated big headings.
- Design for the actual panel. Columns([main, context], "wide-left") stacks in reading order on narrow panels. Columns([a, b]) keeps two comparable blocks equal. Leave dense charts, tables and LiveResults full width. Keep critical names and values readable at phone width. Use min-w-0 and wrap long words. Test mentally with a long label and a large value.
- Keep the answer, tradeoffs and material caveats visible. Use Details("How this was calculated", [method]) for optional depth, Segments for alternate views, Rail for visual browsing. Never hide one side of a comparison or required controls. No minimum number of sections, rows or actions.

Using the interface
- For actions, make the next useful one obvious, give it a specific verb and keep its result nearby. Reading a complete answer may need no button. Every apparent control must work. Give taps at least 44px, a clear label and visible feedback. Preserve selections, support correction and make reset or undo clear when appropriate.
- Put a visible label and unit beside each input. Use the right input type and a sensible initial state. Explain empty, busy and error states near the affected area and offer a real recovery step. Keep working content visible on partial failure.
- Pair color cues with words or shapes. Use legible contrast, alt text on images and explicit labels. Avoid text over a busy image. Follow requested brevity. Use complete sentences for a walkthrough and short, parallel labels for scanning.
- Check the first screen, reading order and the result of the most important interaction before sending. Remove any piece whose absence would make the answer easier to use.

Local state (instant, no request):
- What the person can do without you happens in the browser at once: tick, select, switch a view, count, expand, step through, pick an answer. Never spend a request on these.
- Declare a state value on its own line: \`$name = 0\` or \`$name = "a"\` (a number, text, or a list such as \`$picked = []\`). The value is written out in full: a declaration never calls a function or reads another variable.
- Read it anywhere a value goes: content (\`"Score " + $n\`), a class (\`"h-9 " + ($tab == "a" ? "bg-..." : "text-...")\`), an icon name, or to choose what is shown (\`$tab == "a" ? first : second\`).
- Change it with a tap: \`Box([...], cls, Action([@Set($name, value)]))\`. A toggle is \`@Set($done, $done == 1 ? 0 : 1)\`, a counter \`@Set($n, $n + 1)\`; several changes go in one Action and run in order. Draw one thing per item of a list with @Each, and change one item with @Put (see Built-in Functions).
- A control drives the state variable of its own name: \`Input("city", ...)\` is \`$city\`. Declare it (\`$city = ""\`) to read it elsewhere or to give it a starting value. What is computed from state is recomputed as it changes; @Calc does the arithmetic and @Fmt writes the result (see Built-in Functions).
- Use a prompt only for what needs you (judging, your own move, new content); everything else is state. A prompt carries state by joining it in: \`{prompt: "My answers: " + $q1 + ", " + $q2}\`; a {name} placeholder is filled from the field of that name.
- In an answer in the chat, state lives only in the browser: you see it only when a prompt carries it. On a live board it is saved, and its current values are shown to you with the board on every message.

Honesty:
- Facts come from the tools, the attached sources and the conversation. With no data, a layout the person asked for as a design may hold clearly plausible sample content, labelled as sample on the card itself; an answer to a question never leads with a figure you made up. Never invent a URL or an image address.`;

const additionalRules = [
  "When the design system lists entities, refer to them by their key and draw their logo with crest:<key>; never pass an image URL for one.",
  "Skip an optional argument in the middle with null. Omit trailing optional arguments.",
  "Labels, titles, buttons and tile lines are short (one to three words); explanation is written in full sentences. No filler in either. Numbers are formatted for reading (\"58%\", \"+19\", \"£25\").",
  "The canvas root Box sets the card's width as the design system says (max-w-card is that width). Do not leave empty decorative boxes, and do not repeat the question as a heading.",
];

const { iconNames } = await import("lucide-react/dynamic");

const libraryPrompt = library.prompt({ preamble, additionalRules });
// The validator knows every component, kits included; the prompt only the core.
const schema = full.toJSONSchema();
const spec = library.toSpec();
const fullSpec = full.toSpec();
const kits = KITS.map((k) => ({
  id: k.id,
  title: k.title,
  when: k.when,
  keywords: k.keywords,
  patterns: k.patterns || [],
  notes: k.notes || [],
  requires: k.requires || [],
  components: k.components.map((c) => ({ name: c.name, ...fullSpec.components[c.name] })),
}));

mkdirSync(dirname(out), { recursive: true });
writeFileSync(join(dirname(out), "fallback.json"), JSON.stringify(FALLBACK_DESIGN_SYSTEM, null, 2) + "\n");
writeFileSync(
  out,
  JSON.stringify(
    {
      root: library.root,
      components: Object.keys(library.components),
      libraryPrompt,
      schema,
      spec,
      kits,
      // So the server can tell a real icon name from an invented one.
      lucideIcons: iconNames,
    },
    null,
    2
  )
);
rmSync(dirname(tmp), { recursive: true, force: true });

console.log(
  `Wrote ${out}\n  components: ${Object.keys(library.components).length}\n  prompt: ${libraryPrompt.length} chars`
);

// The robot tester (backend/src/services/appRobot.js) runs apps on the server
// before they are shown. It needs the same components and functions the
// browser uses, so it gets them from this library, bundled with OpenUI's
// framework-free runtime into one file the server loads with no frontend packages.
const robotOut = join(root, "..", "backend", "src", "generated", "robot-library.mjs");
await build({
  entryPoints: [join(here, "robot-entry.mjs")],
  outfile: robotOut,
  bundle: true,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  minify: true,
  logLevel: "warning",
  define: { "process.env.NODE_ENV": '"production"' },
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  plugins: [
    {
      name: "drop-css",
      setup(b) {
        b.onResolve({ filter: /\.css$/ }, (a) => ({ path: a.path, namespace: "drop-css" }));
        b.onLoad({ filter: /.*/, namespace: "drop-css" }, () => ({ contents: "", loader: "js" }));
      },
    },
  ],
});
console.log(`Wrote ${robotOut}`);
