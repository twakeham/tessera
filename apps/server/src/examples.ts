/**
 * Example records some packs install with, so a new app isn't empty. Records refer to each other by `ref`: a relation
 * value "@ref" (or a list of them) becomes that record's ID when they're installed. Dates are days from today.
 */
export interface ExampleRecord {
	ref: string;
	type: string;
	name: string;
	status?: string;
	fields?: Record<string, unknown>;
}

type Day = (offset: number) => string;

const delivery = (d: Day): ExampleRecord[] => [
	// People
	{ ref: "elena", type: "person", name: "Elena Rossi", status: "active", fields: { role: "Programme manager", email: "elena@example.com" } },
	{ ref: "sam", type: "person", name: "Sam Okafor", status: "active", fields: { role: "Tech lead", email: "sam@example.com" } },
	{ ref: "priya", type: "person", name: "Priya Nair", status: "active", fields: { role: "Designer", email: "priya@example.com" } },
	{ ref: "tom", type: "person", name: "Tom Becker", status: "active", fields: { role: "Developer", email: "tom@example.com" } },
	{ ref: "mei", type: "person", name: "Mei Tanaka", status: "away", fields: { role: "Analyst", email: "mei@example.com" } },

	// Projects
	{
		ref: "portal",
		type: "project",
		name: "Customer Portal",
		status: "active",
		fields: { description: "A self-service portal for customers to see orders and raise requests.", owner: "@elena", team: ["@sam", "@priya", "@tom"], priority: "High", start: d(-45), due: d(60) },
	},
	{
		ref: "mobile",
		type: "project",
		name: "Portal mobile app",
		status: "planned",
		fields: { description: "The portal's features on iOS and Android.", owner: "@sam", team: ["@tom"], priority: "Medium", start: d(30), due: d(150), parent_project: "@portal" },
	},
	{
		ref: "warehouse",
		type: "project",
		name: "Data warehouse",
		status: "on-hold",
		fields: { description: "One place for sales and support reporting.", owner: "@mei", team: ["@mei"], priority: "Low", start: d(-90), due: d(20) },
	},

	// Milestones
	{ ref: "m-design", type: "milestone", name: "Design signed off", status: "done", fields: { project: "@portal", due: d(-20), owner: "@priya" } },
	{ ref: "m-beta", type: "milestone", name: "Beta release", status: "in-progress", fields: { project: "@portal", due: d(14), owner: "@sam" } },
	{ ref: "m-launch", type: "milestone", name: "Public launch", status: "planned", fields: { project: "@portal", due: d(60), owner: "@elena" } },
	{ ref: "m-model", type: "milestone", name: "Data model agreed", status: "in-progress", fields: { project: "@warehouse", due: d(-5), owner: "@mei" } },

	// Tasks
	{ ref: "t1", type: "task", name: "Wireframe the order history", status: "done", fields: { project: "@portal", milestone: "@m-design", assignee: "@priya", priority: "High", estimate: 6, due: d(-30), completed: d(-28) } },
	{ ref: "t2", type: "task", name: "Usability test the prototype", status: "done", fields: { project: "@portal", milestone: "@m-design", assignee: "@priya", priority: "Medium", estimate: 8, due: d(-22), completed: d(-21) } },
	{ ref: "t3", type: "task", name: "Build sign-in and accounts", status: "done", fields: { project: "@portal", milestone: "@m-beta", assignee: "@tom", priority: "High", estimate: 16, due: d(-7), completed: d(-6) } },
	{ ref: "t4", type: "task", name: "Order history page", status: "in-progress", fields: { project: "@portal", milestone: "@m-beta", assignee: "@tom", priority: "High", estimate: 12, due: d(5) } },
	{ ref: "t5", type: "task", name: "Raise a support request", status: "todo", fields: { project: "@portal", milestone: "@m-beta", assignee: "@sam", priority: "Medium", estimate: 10, due: d(10), blocked_by: ["@t3"] } },
	{ ref: "t6", type: "task", name: "Load test the API", status: "blocked", fields: { project: "@portal", milestone: "@m-beta", assignee: "@sam", priority: "Medium", estimate: 6, due: d(12), blocked_by: ["@t4"] } },
	{ ref: "t7", type: "task", name: "Accessibility review", status: "review", fields: { project: "@portal", milestone: "@m-beta", assignee: "@priya", priority: "High", estimate: 4, due: d(3) } },
	{ ref: "t8", type: "task", name: "Write the launch FAQ", status: "todo", fields: { project: "@portal", milestone: "@m-launch", assignee: "@elena", priority: "Low", estimate: 3, due: d(45) } },
	{ ref: "t9", type: "task", name: "Choose the app framework", status: "todo", fields: { project: "@mobile", assignee: "@sam", priority: "Medium", estimate: 5, due: d(35) } },
	{ ref: "t10", type: "task", name: "Map the source systems", status: "in-progress", fields: { project: "@warehouse", milestone: "@m-model", assignee: "@mei", priority: "Medium", estimate: 8, due: d(-2) } },
	{ ref: "t11", type: "task", name: "Draft the reporting KPIs", status: "todo", fields: { project: "@warehouse", milestone: "@m-model", assignee: "@mei", priority: "Low", estimate: 4, due: d(15) } },

	// Risks
	{
		ref: "r1",
		type: "risk",
		name: "Payment provider changes its API",
		status: "open",
		fields: { project: "@portal", owner: "@sam", likelihood: "Medium", impact: "High", raised: d(-40), mitigation: "Wrap the provider behind our own interface; watch their change log." },
	},
	{ ref: "r2", type: "risk", name: "Designer away during beta", status: "monitoring", fields: { project: "@portal", owner: "@elena", likelihood: "Low", impact: "Medium", raised: d(-15), mitigation: "Agree cover with the design team." } },
	{ ref: "r3", type: "risk", name: "Source data quality is poor", status: "open", fields: { project: "@warehouse", owner: "@mei", likelihood: "High", impact: "High", raised: d(-60), mitigation: "Profile the data first; agree fixes with each source's owner." } },

	// Meetings and decisions
	{ ref: "mt1", type: "meeting", name: "Portal kick-off", status: "held", fields: { date: d(-45), project: "@portal", attendees: ["@elena", "@sam", "@priya", "@tom"], outcome: "Scope and team agreed; fortnightly reviews." } },
	{ ref: "mt2", type: "meeting", name: "Beta readiness review", status: "scheduled", fields: { date: d(7), project: "@portal", attendees: ["@elena", "@sam"] } },
	{ ref: "mt3", type: "meeting", name: "Warehouse pause", status: "held", fields: { date: d(-10), project: "@warehouse", attendees: ["@elena", "@mei"], outcome: "Paused until the portal launches." } },
	{ ref: "dc1", type: "decision", name: "Launch on web first", status: "accepted", fields: { project: "@portal", meeting: "@mt1", owner: "@elena", decided_on: d(-45), rationale: "Most customers use desktop; mobile follows as its own project." } },
	{ ref: "dc2", type: "decision", name: "Pause the data warehouse", status: "accepted", fields: { project: "@warehouse", meeting: "@mt3", owner: "@elena", decided_on: d(-10), rationale: "The team is needed on the portal." } },
];

const EXAMPLES: Record<string, (day: Day) => ExampleRecord[]> = { "project-delivery": delivery };

/** A pack's example records (none for most packs), with dates counted from `today`. */
export function exampleRecords(packId: string, today = new Date()): ExampleRecord[] {
	const make = EXAMPLES[packId];
	if (!make) return [];
	const base = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
	return make((offset) => new Date(base + offset * 86_400_000).toISOString().slice(0, 10));
}

/** Relation values with "@ref"s replaced by the IDs given to those records (unknown refs are left out). */
export function resolveRefs(fields: Record<string, unknown>, ids: Map<string, string>): Record<string, unknown> {
	const one = (v: unknown): unknown => (typeof v === "string" && v.startsWith("@") ? (ids.get(v.slice(1)) ?? null) : v);
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(fields)) out[k] = Array.isArray(v) ? v.map(one).filter((x) => x !== null) : one(v);
	return out;
}
