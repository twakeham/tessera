/**
 * Checks what's changed rather than everything: `pnpm test:changed`.
 *
 * - What changed: files differing from HEAD (staged, unstaged and new), plus those committed since `--since <ref>`
 *   (e.g. `--since origin/main`, to check work that's committed but not pushed).
 * - Typecheck: only the packages those files are in (a core change typechecks everything that uses core).
 * - Unit tests: `vitest related`, the test files that import a changed file (and changed test files themselves).
 * - End-to-end: the spec files mapped to the areas that changed (AREAS below), after a build; none for changes the
 *   e2e tests can't see (core files with their own unit tests, the server's tests, docs).
 * - The whole suite (`pnpm check`) instead when the change is broad: how things are built, run or depended on, many
 *   files, or most of the specs picked anyway. `--all` forces it; `--dry` only says what it would run.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const sinceAt = args.indexOf("--since");
const since = sinceAt >= 0 ? args[sinceAt + 1] : null;
const dry = flag("--dry");

const git = (...a) =>
	spawnSync("git", a, { encoding: "utf8" })
		.stdout.split("\n")
		.map((s) => s.trim())
		.filter(Boolean);
const changed = [...new Set([...(since ? git("diff", "--name-only", `${since}...HEAD`) : []), ...git("diff", "--name-only", "HEAD"), ...git("ls-files", "--others", "--exclude-standard")])];

const SPECS = readdirSync("e2e")
	.filter((f) => f.endsWith(".spec.ts"))
	.map((f) => f.replace(/\.spec\.ts$/, ""));
const ALL = "*";

/**
 * Which e2e spec files cover which files: the first pattern a file matches says (ALL: every spec; []: none). Keep it in
 * step as specs and areas are added; a web app file matching nothing gets SMOKE.
 */
const AREAS = [
	[/^e2e\/(helpers\.ts|tsconfig\.json)$/, ALL],
	[/^e2e\/(\w+)\.spec\.ts$/, (m) => [m[1]]],
	[/^(docs\/|.*\.md$)/, []],
	// The web app
	[/^apps\/web\/src\/components\/table\//, ["table", "views", "format"]],
	[/^apps\/web\/src\/components\/views\/(Board|BoardOptions)/, ["views"]],
	[/^apps\/web\/src\/components\/views\/Calendar/, ["calendar"]],
	[/^apps\/web\/src\/components\/views\/Format/, ["format"]],
	[/^apps\/web\/src\/components\/views\/(ViewPanel|ViewScreen)/, ["views", "table", "formviews", "calendar"]],
	[/^apps\/web\/src\/components\/views\//, ["views", "table"]],
	[/^apps\/web\/src\/components\/record\/FormView/, ["formviews"]],
	[/^apps\/web\/src\/components\/record\/Create/, ["builder", "views"]],
	[/^apps\/web\/src\/components\/record\//, ["record", "formviews"]],
	[/^apps\/web\/src\/components\/build\/layout\//, ["builder", "formviews"]],
	[/^apps\/web\/src\/components\/build\/WhenEditor/, ["builder", "views", "formviews"]],
	[/^apps\/web\/src\/(components\/build|pages\/build)\//, ["builder"]],
	[/^apps\/web\/src\/lib\/highlight/, ["format"]],
	[/^apps\/web\/src\/lib\/records/, ["table", "record"]],
	[/^apps\/web\/src\/lib\/(views|exportView)/, ["views", "table"]],
	[/^apps\/web\/src\/lib\/draft/, ["builder", "views"]],
	[/^apps\/web\/src\/(lib\/(address|api)|router|main)/, ["urls", "shell", "record"]],
	[/^apps\/web\/src\/(pages\/(WorkspaceHome|SignIn|AppLayout)|components\/(TopBar|WebAddress))/, ["shell", "urls"]],
	[/^apps\/web\/src\/styles\.css$/, ["views", "table", "formviews"]],
	// The server (its API has unit tests of its own)
	[/^apps\/server\/tests\//, []],
	[/^apps\/server\/src\/(slugs|db|auth)/, ["urls", "shell"]],
	[/^apps\/server\/(src|drizzle)\//, ["shell", "record", "table"]],
	// The core: unit-tested; e2e only where the web app's behaviour rests on it
	[/^packages\/core\/src\/model\/(urls|appViews)/, ["urls", "views"]],
	[/^packages\/core\/src\/model\/(board|boardMoves)\./, ["views"]],
	[/^packages\/core\/src\/model\/calendar/, ["calendar"]],
	[/^packages\/core\/src\/model\/highlights/, ["format"]],
	[/^packages\/core\/src\/model\/(formLayout|formViews|formConditions|layoutClipboard)/, ["builder", "formviews", "record"]],
	[/^packages\/core\/src\/model\/(views|viewFilters|viewColumns|summary|exportTable)\./, ["views", "table"]],
	[/^packages\/core\/src\/model\/(appDesign|typeEditing)/, ["builder"]],
	[/^packages\/core\//, []],
];
const SMOKE = ["shell", "record"];
/** Changes to these mean the whole suite: how things are built, run or depended on. */
const BROAD = /(^|\/)(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig[\w.]*\.json|vite\.config\.\w+|vitest\.config\.\w+|playwright\.config\.\w+)$|^scripts\//;
const MANY_FILES = 30;

const specsFor = (file) => {
	for (const [re, to] of AREAS) {
		const m = re.exec(file);
		if (m) return to === ALL ? SPECS : typeof to === "function" ? to(m) : to;
	}
	return /^apps\/web\//.test(file) ? SMOKE : [];
};

const run = (label, cmd, cmdArgs) => {
	console.log(`\n▶ ${label}: ${cmd} ${cmdArgs.join(" ")}`);
	if (dry) return;
	const r = spawnSync(cmd, cmdArgs, { stdio: "inherit", shell: true });
	if (r.status !== 0) {
		console.error(`\n✖ ${label} failed.`);
		process.exit(r.status ?? 1);
	}
};

if (!changed.length && !flag("--all")) {
	console.log("Nothing has changed since the last commit. Use --since <ref> to check committed work, or pnpm check for everything.");
	process.exit(0);
}

const broadFile = changed.find((f) => BROAD.test(f));
const broad = flag("--all") ? "asked for" : broadFile ? `${broadFile} changed` : changed.length > MANY_FILES ? `${changed.length} files changed` : null;
const specs = [...new Set(changed.flatMap(specsFor))].filter((s) => SPECS.includes(s));
const mostSpecs = !broad && specs.length > SPECS.length * 0.7 ? `${specs.length} of ${SPECS.length} specs picked anyway` : null;

console.log(`Changed (${changed.length}):\n  ${changed.join("\n  ")}`);
if (broad || mostSpecs) {
	console.log(`\nRunning the whole suite: ${broad ?? mostSpecs}.`);
	run("Everything", "pnpm", ["check"]);
	process.exit(0);
}

// Typecheck what the changes are in (the server and web app use core).
const touches = (re) => changed.some((f) => re.test(f));
const tsTargets = touches(/^packages\/core\//) ? ["./packages/*", "./apps/*"] : [touches(/^apps\/server\//) && "./apps/server", touches(/^apps\/web\//) && "./apps/web"].filter(Boolean);
if (tsTargets.length) run("Typecheck", "pnpm", [...tsTargets.flatMap((t) => ["--filter", `"${t}"`]), "typecheck"]);
if (touches(/^e2e\//)) run("Typecheck e2e", "pnpm", ["exec", "tsc", "-p", "e2e", "--noEmit"]);

// Unit tests that import what changed.
const code = changed.filter((f) => /\.(ts|tsx|mts|js|mjs)$/.test(f) && /^(packages|apps)\//.test(f));
if (code.length) run("Unit tests", "pnpm", ["exec", "vitest", "related", "--run", "--passWithNoTests", ...code]);
else console.log("\nNo unit tests to run.");

// End-to-end specs for the areas that changed (against a fresh build).
if (specs.length) {
	run("Build", "pnpm", ["build"]);
	run(`E2E (${specs.length} of ${SPECS.length} specs)`, "pnpm", ["exec", "playwright", "test", ...specs.map((s) => `e2e/${s}.spec.ts`)]);
} else console.log("\nNo end-to-end specs cover these changes.");
console.log(`\n✔ Checked what changed${dry ? " (dry run: nothing was run)" : ""}. pnpm check runs the whole suite.`);
