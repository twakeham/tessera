# Tessera: design

Tessera is a web app for building your own business apps without code. You define **types** of records and how they relate, then build **views**, **forms**, **dashboards** and **workflows** over them. The result is packaged as an **app** that other people use.

It grows out of the Obsidian Entities plugin (`obs-entity`), without the notes: records and their fields only.

This document is deliberately high-level. It records what's been decided and lists what's still open. Detailed design comes later, area by area, as each one is built.

---

## 1. Who it's for

- **Small teams and individuals**: 1–50 people per workspace.
- **Uses:** project and portfolio tracking, CRMs, registers (risks, assets, suppliers), and hobby uses such as TTRPG campaigns.
- **Builders** are "spreadsheet power users": comfortable with formulas, but not programmers. They design the apps.
- **App users** just use a published app: they fill in forms, work through views and press workflow buttons. They never see the builder.

**Not aimed at:**
- large enterprises (SSO, compliance and audit at scale);
- developers who want to write code;
- public-facing websites.

## 2. Decisions so far

| Area | Decision |
|---|---|
| **Hosting** | A hosted web app (SaaS) first, multi-tenant: many workspaces share one deployment, each workspace's data kept separate. Built so it can be self-hosted later from one Docker image and a Postgres database. It works on phones and tablets in the browser. There are no offline, desktop or native mobile apps for now. |
| **Stack** | One TypeScript monorepo (pnpm workspaces): `packages/core` (logic, no UI), `apps/web` (React 19, Vite, TanStack Router and Query), `apps/server` (Node, Hono, Postgres with Drizzle, Better Auth). Tests use vitest and Playwright. |
| **Database in development** | [PGlite](https://pglite.dev): Postgres running inside Node, so there's nothing to install. It's kept in a folder for `pnpm dev`, and in memory for tests. Production uses an ordinary Postgres server through the same Drizzle code. |
| **Plugin code** | Copied and then adapted, with no shared package. The plugin's model (and its tests) seeds `packages/core`, and its React UI is ported as the builder is built. Tessera can import the plugin's pack and app files, so its packs become Tessera's first app templates. |
| **Workspaces and apps** | A workspace is a team's space: members, apps and data. A person can belong to several. An app is a bundle inside a workspace: its types (and their records), views, dashboards, forms, workflows and navigation. Types belong to one app, but other apps in the same workspace can link to them, with the owning app's permissions still applying. |
| **Building and publishing** | Builders switch an app into **Edit app**. Changes are a draft: users keep the published version until a builder publishes. Publishing previews the effect on existing data and applies it. Each publish is a version that can be rolled back (the design, not the data). Records are always live. |
| **Permissions** | Design the full model, but build it in stages (see §4). |
| **App layout** | Each app designs its own: navigation style (sidebar, top bar or none), branding (name, icon or logo, accent colour), home page, how records open (full page or side drawer) and density. Free-form page design is wanted too: see the open questions. |

## 3. The main pieces

- **Workspace home:** the apps you can open, plus **New app** (blank, from a template, or by importing a file).
- **The app (use mode):**
  - the app's navigation and pages (views, dashboards, forms, the record browser);
  - record pages built from the type's layout, with related records;
  - search;
  - **New** for the types you can create.
- **The builder (edit mode):**
  - types and fields, with validation, formulas and roll-ups;
  - record layouts;
  - views (table, board, calendar, Gantt) and dashboards;
  - workflows;
  - app layout and navigation;
  - roles;
  - publish and history.
- **The server:**
  - storage, the API and sign-in;
  - enforcing permissions;
  - running workflows (record triggers and schedules);
  - applying schema changes when an app is published.

## 4. Permissions, in stages

**The full model:**
- **Workspace roles:** Owner, Admin, Member and Guest.
- **App roles:** each app has Builder, Editor and Viewer, plus custom roles a builder can add (such as "Project manager" or "Player"). For each role:
  - **per type:** create, read, edit and delete, each All, None, or only where a rule matches ("Owner is me");
  - **per field:** hidden or read-only;
  - **pages:** which ones appear in the role's navigation;
  - **workflow buttons:** which roles can run each one. Workflows run with the app's own rights.
- **Enforced on the server:** the browser never receives records or fields a user can't see.

**MVP:** the workspace roles, and fixed Builder, Editor and Viewer roles per app. Custom roles and row, field, page and workflow rules come after.

## 5. Architecture sketch

- **Data:** Postgres.
  - A `records` table: id, workspace, type, name, status, the fields as JSON, and who and when it was created and updated.
  - A `links` table for relations: from, field, to and label, indexed both ways so inverses are cheap.
  - App definitions are stored as versioned JSON (draft and published).
  - There's no table per type: schema edits then don't need database migrations.
- **Relations** hold record IDs, not the plugin's `[[Name]]` links.
- **Queries:** to start with, the browser loads an app's records and reuses the plugin's in-memory filtering, sorting, formulas and roll-ups. The server applies permissions before sending anything. Filtering moves into SQL if workspaces outgrow this.
- **Shared logic:** `packages/core` runs in both the browser and the server, so validation, formulas and workflows give the same answers in both.

## 6. Open questions

To settle before or while building the area concerned:

1. **Free-form pages:**
   - Are they a grid canvas built on dashboards, or something else?
   - Can record pages be redesigned as canvases?
   - Which components are needed beyond today's dashboard components (forms, record details, containers, images)?
2. **Record pages:** what do they show by default, and how do they relate to the plugin's form layouts and Connections panel?
3. **Files and images:** a file field kind, and where uploads are stored.
4. **Integrations:** email, webhooks, outgoing HTTP from workflows, and a public API.
5. **Data in and out:** CSV import and export, and importing from other tools.
6. **History:** a per-record change log, undo, and audit.
7. **Collaboration:**
   - real-time updates when someone else edits;
   - comments on records;
   - notifications.
8. **Templates and sharing:**
   - a gallery of app templates;
   - sharing apps between workspaces;
   - upgrading installed copies when a template changes.
9. **Business model:** pricing and plans, limits, and billing.
10. **Sign-in:** which methods are offered at launch (email and password, magic links, Google, others).
11. **Scale:** the largest workspace to support before filtering has to move into SQL.

## 7. Next steps

1. **Set up the monorepo** ✅: the three packages, TypeScript, vitest, and a health check from the web app through the server to PGlite.
2. **Copy the plugin's model into `packages/core`** ✅: copied with its tests, then adapted:
   - relations store record IDs (`{ id, label }` when labelled), and reading still accepts the plugin's links, for imports;
   - the note-only parts are gone: folders and paths, note templates and sections, the Markdown body, view notes, link chips, Obsidian property types and the Folder column;
   - the plugin's settings became workspace preferences and an app's configuration;
   - workflows lost "Add text to a note" and "Move the note", and "Create a note" lost its folder, template, body and no-type options.

   Left for when the UI needs them: the code and its messages still say "note" and "entity" (to become "record"), and identify records by `path` (now an opaque ID).
3. **A first working slice** to test the architecture, in three parts:
   - **The server** ✅:
     - sign-in with email and password (Better Auth), where each new account gets its own workspace;
     - apps installed from the built-in packs, with example records for Project delivery;
     - an API for apps and records, where every route checks workspace membership and the core validates values before they're saved.

     Relations stay inside the record's fields JSON for now; the `links` table comes when queries need it. A development account (`dev@tessera.local`) starts with Project delivery installed.
   - **The web shell** ✅:
     - sign-in and sign-up, which return you to the page you were going to;
     - the workspace home: app tiles plus **New app**, which picks a pack;
     - a top bar with an app switcher and an account menu;
     - an app page with a sidebar of types by group, with record counts.

     Routing is TanStack Router (code-based routes) and data is TanStack Query. Icons are Lucide, loaded as one chunk the first time one is shown.
   - **The table** ✅: one type's records through the core's `runView`, with every field as a column.
     - Sort by clicking a header (Shift adds a level); search by name.
     - Edit in place: text, long text, numbers (read back in the field's format), dates, checkboxes, choices, statuses, tags and relations (a picker of the records the field can link to).
     - The core's problems (required fields, rules, wrong values) show under the cell.
     - **New** adds a record with the type's defaults; deleting offers Undo.
     - Changes show at once and are put back if the server turns them down.

     Dates use dayjs in place of the plugin's moment.js.
   - **The record page** ✅: at its own URL (opened from the table's ↗ button), with:
     - its name (click to rename), status and Delete (with Undo);
     - the type's form layout from the core: frames, columns, tabs, headings, text and "show only when" conditions, every value edited in place with the table's editors;
     - the type's fields in order when it has no layout;
     - a links panel: **Linked from here** (its relation fields) and **Links to here** (other records' relation fields, under their inverse names). Its chips open the linked records.

     Chips inside values (table cells, form slots) don't navigate, so clicking a value always edits it.

   The UI is deliberately lean: no component library, CSS variables named like the plugin's, and light and dark themes that follow the system. The plugin's richer pieces are ported later.
4. Then detailed design area by area, starting with the open questions the spike runs into.
5. **The builder, first round.** First the server checks record values with the core's validation, as the browser does. Then:
   - **Draft and publish.**
     - **Edit app** (for workspace owners and admins, until app roles exist) switches you into the app's draft: one per app, shared by its builders.
     - Builders see the draft working on the real records; everyone else keeps the published app.
     - A bar shows "Editing draft · N changes" with **Publish** and **Discard**.
     - Publishing saves the old definition as a numbered version (rolling back comes later).
     - Records stay live throughout.
   - **Publishing never rewrites data:**
     - Field and type keys are fixed once published; labels can change freely.
     - A deleted field's values stay in the records, hidden.
     - Values that no longer fit a changed field, and statuses that were removed, show as problems with the core's fixes.
     - Deleting a type deletes its records, recoverably.
     - Publish first shows a summary: each change and the records it affects.
   - **The editor:**
     - In edit mode the sidebar gets ⚙ buttons, **+ Add type** and **+ Add group**, drag to reorder, and the app's settings.
     - A type opens as a full page with the tabs General, Fields, Relationships and Display, each at its own address.
     - Changes save into the draft as you make them, with undo and redo for the session.
     - The core's validation runs as you edit, and errors block Publish.
   - **In order, one commit each:**
     1. draft and publish, the app's settings and groups ✅;
     2. types' General tab ✅ (and adding, deleting, and dragging types and groups in the sidebar);
     3. the Fields tab ✅: every kind, choices with colours and values, relations, defaults, display formats, validation rules, roll-ups and formulas, with a preview of what a roll-up gives for one of the type's records. A field's key follows its label until it's published (or records have values for it). A roll-up's "only include" is built with the views' filter editor (step 7);
     4. the Relationships tab ✅ (a diagram, both directions, and Add relationship), and the Display tab ✅: parent fields (a record's page shows what it sits inside), the subtitle (under the name, in link pickers and in search) and hiding empty fields on record pages;
     5. the formula editor ✅, in the field's Formula tab and saving as you type:
        - fields and functions are coloured, and names it doesn't know are marked;
        - typing `[` suggests the type's fields, and a word suggests functions;
        - hovering over a function shows what it does;
        - errors are underlined and explained;
        - a searchable list of fields and functions inserts at the cursor;
        - the result type is automatic or chosen;
        - a preview shows what it gives for the type's first five records.

     Workflow editing comes later.

6. **The builder, second round: forms.**
   - **Conditions** ✅: a compact editor of *field, test, value* rows, all or any of which must hold. The value control suits the field (a choice's options, a date or a relative one like `-7d`, records to link to). Rows that can't be used yet say why. It's used for layout conditions and a field's "Required when".
   - **The Layout tab** ✅, laid out like the plugin's designer:
     - a palette of the type's fields, the record's own properties and layout pieces (frames, columns, tabs, headings, text);
     - a canvas that looks like the record page, with a real record's values;
     - settings for whatever's selected.
     - Things are added by clicking or dragging (with a mouse, pen or touch), moved by dragging, from their ⋯ menu or with the keyboard, and removed by dragging them back onto the palette ✅.
     - "Start from fields" and "Reset" are offered, and the canvas switches between Design, the Record page as it will look (for any sample record), and the Create dialog.
   - **A create dialog** ✅ laid out by the same layout ("New project" opens it):
     - Name at the top (or where the layout places it), required fields it wouldn't otherwise show in a "Required" frame, and "Show more fields". Frames and tabs can be left out of it.
     - Values are edited as on a record's page. Defaults fill in, "from a linked record" ones as the link is chosen, and auto-numbered fields get their number on creating.
     - Create (Ctrl+Enter) or Create and open; it waits for required fields and values that break a rule.
     - The table's last row adds a record by name, for quick adds.
   - **Copy and paste** ✅ frames, columns, tabs and fields through the system clipboard (the ⋯ menu, or Ctrl+C, Ctrl+X, Ctrl+V; Ctrl+D duplicates), between types and apps. Fields are matched by key, then label. If the pasted part uses fields the type doesn't have, a dialog offers to add them; if fields are already placed, it offers to move them here.
   - **Saved components** ✅: each person's own library on the server (`/api/me/components`), in a "Saved" section of the palette. They're dragged or clicked in like a paste, and renamed, replaced with the selection, copied or deleted (with Undo) from their menu.

7. **Views, first round: tables.**
   - **Who makes them:**
     - **The app's views** are part of its definition: builders make and change them in the draft, and publishing gives them to everyone. A pack's views come with it.
     - **Anyone can adjust a view** while using it (filter, sort, group, hide or resize columns): their tweaks are kept for them, on the server, and "Modified · Reset" shows. When a builder changes the view, tweaks that no longer fit (a removed column) are dropped.
     - **Personal views:** "Save as my view" keeps the tweaks as a view of their own. In Edit app, "Save to app" puts them into the app's view (or adds it as a new one), in the draft.
     - **A type's own table** is its default view, "All <plural>"; a builder can make one of the app's views the default instead.
   - **Where they show:**
     - a type's views are tabs above its table (the default, the app's, then your own, marked with a person), with **+** for a new one;
     - the sidebar lists them under their type; views of several types go under their group, or in a **Views** section;
     - each has its own address (`/a/<app>/v/<view>`).
   - **In order, one commit each:**
     1. views themselves ✅: tabs, sidebar, addresses, tweaks and Reset, Save as my view, Save to app, renaming, duplicating and deleting, and a view's settings (name, icon, the types it shows, where it's listed). A builder can make one of a type's views its default. Deleting a type deletes the views that show only it. The search box isn't kept: a remembered search would hide records without saying so;
     2. the filter builder ✅: *field, test, value* rows in all/any groups (one level of nesting; deeper groups from imports show in words), values that suit the field (relative dates too), applied as you type with "12 of 40" in the toolbar. "Filter by this…" is in each column's menu (with sorting); right-clicking a cell gives "Only show this value" and "Hide this value" (hiding keeps empty values). Unusable rows are greyed with the reason, and the Filter button warns of them. New records fill in what the filter pins; records made or changed in the view that no longer match stay, under "Outside this view's filter", until you leave. The roll-up "Only include" uses it, with "this record" (the record the roll-up is on). A "me" value waits until records can stand for people who sign in;
     3. columns ✅: a Columns panel (tick to show or hide, drag or Alt+↑/↓ to move, a search, and the fields, record properties and links to here it could add), dragging headers to reorder, resizing by a header's edge (double-click, or "Size to fit", fits the column to its content), freezing up to a column, wrapping, and number and date formats, from the panel and each header's menu. Every column has a width (its own, or a default for its kind) and the table is exactly as wide as its columns, so resizing one changes only that one, unless it's set to fill spare width (from its menu). A View button holds the view's options: column widths (fixed, or "Fill the window", where columns stretch to use spare width), resetting all widths, row height (compact, normal, roomy), how many lines wrapped text shows, and what group headings show. Cells stay on one line, cut short, unless their column wraps;
     4. sorting and grouping ✅: Sort and Group panels under their toolbar buttons (levels dragged or moved with Alt+↑/↓; clicking a header still sorts). Up to three grouping levels, dates by day, month or year, also from a column's menu ("Group by this"); a grouped column moves into the headings. Headings collapse, show their count, and line up the column summaries under their columns (both can be turned off). Summaries are picked in the footer row (or "Summary…" in a column's menu): sum, average, median, min, max, range, earliest, latest, counts, % filled, each value's count and so on;
     5. calculated columns ✅: "Formula column" and "Roll-up column" in the Columns panel open an editor like the field editors (the formula editor, over the view's columns and the types' fields; roll-ups' From, Calculate, Of field and Only include), with a label and a preview from the view's first records; nothing changes until Save. They're edited from their column's menu or the panel, and removed like any column.

   Conditional formatting, and board, calendar and Gantt views, come after. Until then those views show as tables.

8. **Views, second round: boards, calendars, Gantt charts and conditional formatting.**
   - **Layouts:** a switch in the toolbar picks Table, Board, Calendar or Gantt; each keeps its own settings (in the View panel, which follows the layout), and filters, sorting and search apply to all of them.
   - **The board:** buckets from status (the default), a choice, yes/no or single-link field, plus "(none)"; cards with the name and chosen fields (size, labels, subtitle), shown but not edited on the card (so they're easy to drag); clicking a card opens its record in a dialog, edited as on its page, with "Open as a page"; dragging (or "Move to…") between buckets changes the value, and within a bucket keeps a manual order unless the view is sorted. Bucket headers show the count and an optional limit (red when over) and collapse, hide, reorder (dragged by the header, or Move left/right), add a card there or set the limit; "Hide empty buckets" is a View option. Swimlanes split the board by the Group panel's first level. Buckets from fields that can't be changed don't take drops, and say so.
   - **The calendar:** Month, Week and Agenda (the next 30 days), with Today and back and forward; weeks start on Monday unless the view picks another day. Each type uses a start date field and optionally an end (spans), picked automatically and changeable per type. Entries are dragged to move them and by their ends to resize; clicking a day's empty space adds a record of that day. Month shows names, Week and Agenda the card fields too (both switchable); entries are edged by status, a choice field or nothing; Month shows up to four a day, then "+N more". Undated records wait in a "No date" tray, dropped onto a day to date them.
   - **The Gantt chart:** a list (name and chosen columns) beside a timeline scrolling with it, zoomed by day, week, month, quarter, year or to fit, with a two-row header, today's line and weekends. Bars use the calendar's dates (one date: a milestone diamond), coloured like it, optionally filled with progress and labelled. Bars are dragged and resized, snapping to the zoom; dependency arrows follow a relation field, and dragging from a bar's end to another adds one. Baselines (planned dates) draw under bars; records nest under their parents, collapsibly. Undated records are dated by dragging across their row.
   - **Conditional formatting:** a Format panel of rules in priority order (dragged, switched off, duplicated, deleted, with how many rows each matches): highlights (conditions → the row's or a column's fill, text colour, bold, italic, strikethrough, icon), data bars and colour scales (number and date columns; bounds automatic, fixed, a percentile or a date), optionally only on rows a condition picks. "Format cells when…" in a column's menu starts one; the table shows changes as they're made. Highlights also edge board cards and calendar and Gantt entries.
   - **In order, one commit each:**
     1. switching layout, and the board ✅;
     2. the calendar ✅;
     3. the Gantt chart;
     4. conditional formatting ✅ (done before the Gantt chart: a Format button and panel; rules are made in a sheet at the right while the view shows them; board cards and calendar entries take a row highlight's colour as their edge).

9. **Tables, more** (between the calendar and the Gantt chart):
   - **Edit in grid** ✅: a switch at the right of a table's heading. Off (as each view opens, and not remembered), cells are read-only and a record's name is a link that opens it in the record dialog (Ctrl or the middle button: its page). On, cells edit in place as before. The "Add … by name" row works either way.
   - **Ticking rows** ✅: a checkbox at the start of each row, frozen at the left, whatever the switch: one at a time, a range with Shift, a group from its heading, or every shown row from the header (a dash when only some are). A bar in place of Save and New says how many are ticked, with Clear; actions on them (workflows) come later. Rows the view stops showing are unticked; another view, layout or a reload clears it, as does Escape.
   - **A table scrolls in its own box** ✅: as wide and tall as the window leaves it, so its border, header, checkboxes, frozen columns and footer (summaries, "Add … by name") stay put while its cells scroll. Pickers opened from a cell float over the page, above the cell when there's no room below.
   - **Unfreezing Name** ✅: Name is frozen unless the view says otherwise; its column menu has Unfreeze (every column, as "Unfreeze all" when others are frozen too) and then Freeze. The View panel's Frozen columns says what's frozen, with Unfreeze (disabled when nothing is). Views write it as `freeze: none`.
   - **Linked records open from a table** ✅: a link chip in a cell opens its record in the record dialog (Ctrl or the middle button: its page); while Edit in grid is on, a click edits the links and Ctrl or Cmd opens the record.
   - **Undo for records** ✅: Ctrl+Z undoes your last change to the app's records in this tab (a value edited anywhere, a card or entry dragged, a record added or deleted) and Ctrl+Shift+Z or Ctrl+Y redoes it, except while typing in a box (its own undo) and in Edit app (the draft's). Each says what it did in a toast offering the opposite. A value changed since (by someone else) is left alone and the toast says so; the step is used up. The last 50 steps per app are kept until a reload.
   - **The toolbar squeezes onto one line** ✅ rather than wrapping, in steps as room runs out (measured on the bar, as the sidebar takes its share): the panel buttons drop their words (named in a tooltip); search shrinks to its icon (clicked, or Ctrl+F, opens the box, which stays while it has text); "New task" and "Modified · Reset" shorten to "New" and "Reset"; then the panel buttons and Save go into a ⋯ menu and the layout switch into a menu of its own. The heading's "Edit in grid" drops its words likewise, and a long view name ends in an ellipsis.
   - **Big tables** ✅: past 300 rows and group headings, a table draws only those in sight and a margin around them (TanStack Virtual, measuring rows as they're drawn, so wrapping and density still work), with spacers for the rest; the row being edited stays drawn, so its editor isn't lost. Ticking, sorting, summaries, formatting and search use every row. Boards and calendars are left as they are.
   - **Export** ✅: "Export as CSV" in a view's menu, whatever its layout, downloads it as a table shows it: its shown columns, its rows filtered, searched and sorted (by group, without headings), values as displayed (Yes/No, record names, lists joined with ", "), UTF-8 with a BOM for Excel, named "Tasks - All tasks 2026-07-12.csv". Text a spreadsheet would read as a formula gets a leading apostrophe. With rows ticked, the selection bar has Copy (tab-separated with a header row, and an HTML table; Ctrl+C does the same when no text is selected) and Export (just those rows).

10. **Views on forms** ✅ (before the Gantt chart):
   - **A View part** (clicked in from the palette, as it asks what it shows first) in the Layout tab's palette, wherever a frame can go (the top level, a tab, a column), with an optional caption. Its definition is its own, kept in the layout (not in the sidebar or a type's tabs). Adding one asks what it shows: records linked to this one ("Tasks whose Project is this record": each type and relation field pointing at this type, and the reverse, with the condition made for you), a copy of an existing view (its columns, sorting, grouping and formatting), or blank (pick the types). It's set up in the designer with the view screen's Filter, Sort, Group, Columns, Format and View panels and the layout switch (table, board or calendar; the Gantt chart later), previewed on a sample record.
   - **Filtering by the record**: "this record" is a value in any link condition (as in roll-ups): "Project is any of: this record". "This record's…" matches the record's own values (picked beside the value, or among a list's choices and a link's records; formatting rules too): "Milestone is any of: this record's Milestones", "Owner is: this record's Owner", "Due is after this record's Start" (link, status, choice and date fields). On the page they become the record shown; in the designer, the sample; elsewhere they're ignored with a warning. Records made from the view (New, "Add … by name") get the link filled in, as the filter's prefill does.
   - **On the record's page**: it fits its content up to a height set per part (Short, about 6 rows; Medium, about 12, the default; Tall, about 24), then scrolls inside its box with its header and footer in place. A slim toolbar (search, Filter, Sort, Group, the layout switch, Edit in grid, New, and ⋯ with Reset, Save as my version, Go back to the form's version, Export as CSV, and Open as a view of my own, which copies it, with this record filled in, to your views) can be turned off per part, leaving New. Records open in the record dialog (Ctrl-click: their page). Parts aren't in the create dialog, and draw once they're in sight (or their tab or frame opens).
   - **Your version**: changes made on the page are kept as your tweaks to that part ("Modified · Reset"); "Save as my version" keeps them, and the form opens with your version from then on until you go back to the form's. Both are stored with your view tweaks (keys `form:<type>:<part>` and `form:<type>:<part>#mine`), so they follow you; "this record" stays as it is in them.
   - **Built** in two commits after the core: the view screen's toolbar and records split out (ViewPanel) so a form can show them, then the designer, the record page and the filter editor together.
11. **Readable web addresses** ✅: `/<workspace>/<app>/<type plural>` for a type's default view, `…/<type>/<view>` for its others (`…/views/<view>` for views not under a type, `…/<type>/my/<view>` for your own), `…/<type>/<record name>-<code>` for a record, and `…/edit`, `…/edit/<type>/fields`, `…/edit/groups/<group>` in the builder. Lowercase ASCII letters, digits and hyphens, accents folded.
   - **Workspaces and apps** get a slug from their name when they're made (`project-delivery-2` when taken; workspaces can't take Tessera's own words). Renaming doesn't change it; their "Web address" setting does (an app's in App settings, a workspace's under Workspace settings on its home), and the old slug keeps leading there.
   - **Records** end in a short code fixed when they're made, which is how they're found: renaming one changes the address, and old ones still work. **Types** go by their plural and **views** by their name; renaming them and publishing keeps their old slugs working.
   - **How:** the app's routes keep their ids (`/a/<app>/r/<record>`, which still work and turn readable); the router shows them readably from what's loaded and reads them back, and an address it didn't make goes through `/go/…`, which looks up the workspace and app by slug (`/api/resolve`) and works out the rest. The address bar updates in place as names change. Existing workspaces, apps and records got their slugs and codes when the server started.