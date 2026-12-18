/**
 * A formula editor: CodeMirror with colouring (fields, functions, text, numbers; unknown names marked), completion
 * (type [ for fields, or the start of a function), help on hover, live checking with the error underlined where it is,
 * and a searchable list of fields and functions that insert at the cursor. It edits the formula as written, with
 * fields by their labels; the caller stores it.
 */
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { bracketMatching } from "@codemirror/language";
import { linter, type Diagnostic } from "@codemirror/lint";
import { Annotation, EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, hoverTooltip, keymap, placeholder, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { findColumn, FTYPE_LABEL, FUNCTIONS, functionDef, type FnCategory, type FnDef, type RefColumn } from "@tessera/core/formula";
import { useEffect, useRef, useState } from "react";

/** Marks changes put into the editor from outside (they aren't edits to report back). */
const external = Annotation.define<boolean>();

const KEYWORDS = ["and", "or", "not", "true", "false"];
const CATEGORIES: FnCategory[] = ["Logic", "Maths", "Text", "Dates", "Lists", "Links"];
const VIEW_FUNCTIONS = FUNCTIONS.filter((f) => !f.workflow);

/** What's wrong with a formula, where (character positions), or what it gives. */
export interface FormulaCheck {
	error?: { message: string; from: number; to: number };
	/** the result type's name, such as "Number" */
	gives?: string;
}

/** Tokens to colour: lenient, so unfinished formulas colour too. */
function highlightRanges(src: string, known: (name: string) => boolean): { from: number; to: number; cls: string }[] {
	const out: { from: number; to: number; cls: string }[] = [];
	const re = /\[[^\]\n]*\]?|"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|\d+(?:\.\d+)?|[A-Za-z_]\w*|<=|>=|!=|<>|==|&&|\|\||[-+*/%&=<>!]/g;
	for (let m = re.exec(src); m; m = re.exec(src)) {
		const t = m[0];
		const from = m.index;
		const to = from + t.length;
		let cls: string;
		if (t.startsWith("[")) cls = t.endsWith("]") && known(t.slice(1, -1)) ? "ts-fx-ref" : "ts-fx-ref is-bad";
		else if (t.startsWith('"') || t.startsWith("'")) cls = "ts-fx-str";
		else if (/^\d/.test(t)) cls = "ts-fx-num";
		else if (/^[A-Za-z_]/.test(t)) {
			const call = /^\s*\(/.test(src.slice(to));
			cls = KEYWORDS.includes(t.toLowerCase()) ? "ts-fx-kw" : call ? (functionDef(t) ? "ts-fx-fn" : "ts-fx-fn is-bad") : "ts-fx-name";
		} else cls = "ts-fx-op";
		out.push({ from, to, cls });
	}
	return out;
}

/** A function's signature, what it does and an example, for completion and hover help. */
function fnInfo(f: FnDef): HTMLElement {
	const el = document.createElement("div");
	el.className = "ts-fx-info";
	const sig = document.createElement("div");
	sig.className = "ts-fx-info-sig";
	sig.textContent = f.sig;
	const desc = document.createElement("div");
	desc.textContent = f.desc;
	const ex = document.createElement("code");
	ex.className = "ts-fx-info-ex";
	ex.textContent = f.example;
	el.append(sig, desc, ex);
	return el;
}

const theme = EditorView.theme({
	"&": { fontSize: "var(--font-ui-small)", backgroundColor: "var(--background-modifier-form-field)", color: "var(--text-normal)" },
	"&.cm-focused": { outline: "none" },
	".cm-content": { fontFamily: "var(--font-monospace)", padding: "8px 0", caretColor: "var(--text-normal)" },
	".cm-line": { padding: "0 10px" },
	".cm-placeholder": { color: "var(--text-faint)" },
	".cm-tooltip": { border: "1px solid var(--background-modifier-border)", backgroundColor: "var(--background-primary)", color: "var(--text-normal)", borderRadius: "8px", boxShadow: "var(--shadow-l)", overflow: "hidden" },
	".cm-tooltip-autocomplete > ul > li": { padding: "3px 10px" },
	".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--background-modifier-active-hover)", color: "var(--text-normal)" },
	".cm-completionDetail": { color: "var(--text-faint)", fontStyle: "normal", marginLeft: "8px" },
	".cm-completionInfo": { padding: "8px 10px", maxWidth: "320px" },
	".cm-matchingBracket": { backgroundColor: "var(--background-modifier-active-hover)", outline: "none" },
	".cm-lintRange-error": { backgroundImage: "none", textDecoration: "underline wavy var(--text-error)", textUnderlineOffset: "3px" },
	".cm-diagnostic-error": { borderLeft: "3px solid var(--text-error)" },
});

/**
 * The editor. `value` is the formula as written (fields by label); `onChange` gets each edit. `columns` are the fields
 * it can use; `check` says what's wrong (with where) or what it gives.
 */
export function FormulaEditor({
	label,
	value,
	columns,
	check,
	onChange,
	same = (a, b) => a === b,
	functions = VIEW_FUNCTIONS,
}: {
	label: string;
	value: string;
	columns: RefColumn[];
	check: (src: string) => FormulaCheck;
	onChange: (src: string) => void;
	/** whether two formulas are the same (say, a field written in other capitals): the editor keeps what's typed */
	same?: (a: string, b: string) => boolean;
	functions?: FnDef[];
}) {
	const host = useRef<HTMLDivElement>(null);
	const view = useRef<EditorView | null>(null);
	// The latest callbacks and columns, for the editor's extensions (made once).
	const latest = useRef({ columns, check, onChange });
	latest.current = { columns, check, onChange };
	/** edits sent out that haven't come back as `value` yet, oldest first */
	const sent = useRef<string[]>([]);
	const [text, setText] = useState(value);
	const [search, setSearch] = useState("");
	const status = check(text);

	useEffect(() => {
		const el = host.current;
		if (!el) return;
		const known = (n: string) => !!findColumn(n, latest.current.columns);
		const colour = ViewPlugin.fromClass(
			class {
				decorations: DecorationSet;
				constructor(v: EditorView) {
					this.decorations = this.make(v);
				}
				update(u: ViewUpdate) {
					if (u.docChanged) this.decorations = this.make(u.view);
				}
				make(v: EditorView): DecorationSet {
					const b = new RangeSetBuilder<Decoration>();
					for (const r of highlightRanges(v.state.doc.toString(), known)) b.add(r.from, r.to, Decoration.mark({ class: r.cls }));
					return b.finish();
				}
			},
			{ decorations: (v) => v.decorations },
		);
		const complete = (cx: CompletionContext): CompletionResult | null => {
			const before = cx.state.sliceDoc(Math.max(0, cx.pos - 200), cx.pos);
			const ref = /\[([^\]\n]*)$/.exec(before);
			if (ref) {
				const from = cx.pos - ref[1].length;
				const closed = cx.state.sliceDoc(cx.pos, cx.pos + 1) === "]";
				const options: Completion[] = latest.current.columns.map((c) => ({
					label: c.label,
					detail: FTYPE_LABEL[c.type],
					type: "variable",
					apply: (v, _c, f, t) => v.dispatch({ changes: { from: f, to: closed ? t + 1 : t, insert: `${c.label}]` }, selection: { anchor: f + c.label.length + 1 } }),
				}));
				return { from, options, validFor: /^[^\]\n]*$/ };
			}
			const word = cx.matchBefore(/[A-Za-z_]\w*/);
			if (!word && !cx.explicit) return null;
			const fns: Completion[] = functions.map((f) => ({
				label: f.name,
				detail: f.sig.slice(f.sig.indexOf("(")),
				type: "function",
				section: f.cat,
				info: () => fnInfo(f),
				apply: (v, _c, a, b) => v.dispatch({ changes: { from: a, to: b, insert: `${f.name}()` }, selection: { anchor: a + f.name.length + (f.max === 0 ? 2 : 1) } }),
			}));
			return { from: word ? word.from : cx.pos, options: [...fns, ...KEYWORDS.map((k): Completion => ({ label: k, type: "keyword" }))], validFor: /^\w*$/ };
		};
		const hover = hoverTooltip((v, pos) => {
			const line = v.state.doc.lineAt(pos);
			const rel = pos - line.from;
			const s = line.text;
			const open = s.lastIndexOf("[", rel);
			const close = s.indexOf("]", open);
			if (open >= 0 && close >= rel && !s.slice(open, rel).includes("]")) {
				const c = findColumn(s.slice(open + 1, close), latest.current.columns);
				return {
					pos: line.from + open,
					end: line.from + close + 1,
					above: true,
					create: () => {
						const dom = document.createElement("div");
						dom.className = "ts-fx-info";
						dom.textContent = c ? `${c.label}: ${FTYPE_LABEL[c.type].toLowerCase()}` : "No field has this name.";
						return { dom };
					},
				};
			}
			let a = rel;
			let b = rel;
			while (a > 0 && /\w/.test(s[a - 1])) a--;
			while (b < s.length && /\w/.test(s[b])) b++;
			const f = a < b ? functionDef(s.slice(a, b)) : undefined;
			return f ? { pos: line.from + a, end: line.from + b, above: true, create: () => ({ dom: fnInfo(f) }) } : null;
		});
		const lint = linter(
			(v) => {
				const doc = v.state.doc.toString();
				const err = doc.trim() ? latest.current.check(doc).error : undefined;
				if (!err) return [];
				const len = doc.length;
				const from = Math.min(err.from, len);
				const to = Math.min(Math.max(err.to, from + 1), len);
				return [{ from: from === len && len ? len - 1 : from, to: from === len && len ? len : to, severity: "error", message: err.message } as Diagnostic];
			},
			{ delay: 200 },
		);
		const ev = new EditorView({
			parent: el,
			state: EditorState.create({
				doc: value,
				extensions: [
					history(),
					closeBrackets(),
					bracketMatching(),
					autocompletion({ override: [complete], activateOnTyping: true, icons: false }),
					colour,
					hover,
					lint,
					theme,
					placeholder("Type [ for a field, or a function's name"),
					EditorView.lineWrapping,
					EditorView.contentAttributes.of({ "aria-label": label, role: "textbox", "aria-multiline": "true" }),
					keymap.of([...closeBracketsKeymap, ...completionKeymap, ...historyKeymap, ...defaultKeymap]),
					EditorView.updateListener.of((u) => {
						if (!u.docChanged) return;
						const doc = u.state.doc.toString();
						setText(doc);
						// Changes made here (not ones from outside, below) are the caller's to keep.
						if (!u.transactions.some((t) => t.annotation(external))) {
							sent.current = [...sent.current.slice(-49), doc];
							latest.current.onChange(doc);
						}
					}),
				],
			}),
		});
		view.current = ev;
		return () => {
			ev.destroy();
			view.current = null;
		};
		// Made once; the extensions read the latest columns and callbacks through `latest`.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// A change from elsewhere (undo, a field renamed): put it in the editor. An edit made here coming back (perhaps
	// after more typing, so older than what's in the editor) isn't one.
	useEffect(() => {
		const v = view.current;
		if (!v) return;
		const echo = sent.current.findIndex((s) => same(s, value));
		if (echo >= 0) {
			sent.current = sent.current.slice(echo + 1);
			return;
		}
		sent.current = [];
		if (same(v.state.doc.toString(), value)) return;
		v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value }, annotations: external.of(true) });
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [value]);

	const insert = (snippet: string, caret: number) => {
		const v = view.current;
		if (!v) return;
		const { from, to } = v.state.selection.main;
		v.dispatch({ changes: { from, to, insert: snippet }, selection: { anchor: from + caret } });
		v.focus();
	};

	const q = search.trim().toLowerCase();
	const cols = columns.filter((c) => !q || c.label.toLowerCase().includes(q));
	const fns = functions.filter((f) => !q || f.name.includes(q) || f.desc.toLowerCase().includes(q)).sort((a, b) => Number(!a.name.includes(q)) - Number(!b.name.includes(q)));

	return (
		<div className="ts-fx">
			<div ref={host} className={`ts-fx-editor${status.error && text.trim() ? " has-error" : ""}`} />
			<div className={`ts-fx-status${status.error && text.trim() ? " is-error" : ""}`} role="status">
				{!text.trim() ? "Type [ for a field, or start a function's name. Ctrl+Space shows suggestions." : status.error ? status.error.message : `Gives ${status.gives ?? "a value"}.`}
			</div>
			<div className="ts-fx-ref-panel">
				<input className="ts-input" type="search" aria-label="Search fields and functions" placeholder="Search fields and functions…" value={search} onChange={(e) => setSearch(e.target.value)} />
				<div className="ts-fx-ref-list">
					{cols.length > 0 && (
						<section>
							<h4>Fields</h4>
							{cols.map((c) => (
								<button key={c.id} type="button" className="ts-fx-ref-item" title={`Insert [${c.label}]`} onClick={() => insert(`[${c.label}]`, c.label.length + 2)}>
									<span className="ts-fx-ref">[{c.label}]</span>
									<span className="ts-faint">{FTYPE_LABEL[c.type]}</span>
								</button>
							))}
						</section>
					)}
					{CATEGORIES.map((cat) => {
						const list = fns.filter((f) => f.cat === cat);
						if (!list.length) return null;
						return (
							<section key={cat}>
								<h4>{cat}</h4>
								{list.map((f) => (
									<button key={f.name} type="button" className="ts-fx-ref-item is-fn" title={`${f.desc} For example: ${f.example}`} onClick={() => insert(`${f.name}()`, f.name.length + (f.max === 0 ? 2 : 1))}>
										<span>
											<span className="ts-fx-fn">{f.name}</span>
											<span className="ts-faint">{f.sig.slice(f.sig.indexOf("("))}</span>
										</span>
										<span className="ts-muted ts-fx-ref-desc">{f.desc}</span>
									</button>
								))}
							</section>
						);
					})}
					{!cols.length && !fns.length && <p className="ts-faint">Nothing matches.</p>}
				</div>
			</div>
		</div>
	);
}

