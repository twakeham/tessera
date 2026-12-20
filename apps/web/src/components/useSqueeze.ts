import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * The width a flex row's in-flow children need side by side, with its gaps (ignoring panels floating out of them).
 * A child that clips what's in it (a heading with an ellipsis) needs all of it.
 */
function neededWidth(el: HTMLElement): number {
	const kids = [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.getClientRects().length > 0 && getComputedStyle(c).position !== "absolute");
	const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
	const width = (c: HTMLElement) => (getComputedStyle(c).overflowX === "visible" ? c.offsetWidth : Math.max(c.offsetWidth, c.scrollWidth));
	return kids.reduce((w, c) => w + width(c), 0) + gap * Math.max(0, kids.length - 1);
}

/**
 * How far a row of controls has to squeeze to fit on one line: 0 (as it is) up to `max`. It steps up while the
 * row's children are wider than it, and back down when the width a looser step needed is there again. When `content`
 * changes (what's in the row), it starts again from 0; the steps happen before the row is drawn.
 */
export function useSqueeze(ref: RefObject<HTMLElement | null>, max: number, content = ""): number {
	const [level, setLevel] = useState(0);
	const needs = useRef<number[]>([]);
	const lastContent = useRef(content);
	const check = useRef(() => {});
	check.current = () => {
		const el = ref.current;
		if (!el) return;
		const room = el.clientWidth;
		const need = neededWidth(el);
		needs.current[level] = need;
		if (need > room + 0.5 && level < max) setLevel(level + 1);
		else if (level > 0 && (needs.current[level - 1] ?? Infinity) <= room) setLevel(level - 1);
	};
	// The row may come and go (it's not there while loading): watch whichever is there for resizing.
	const observed = useRef<{ el: HTMLElement; ro: ResizeObserver } | null>(null);
	useLayoutEffect(() => {
		const el = ref.current;
		if (observed.current?.el !== el) {
			observed.current?.ro.disconnect();
			observed.current = el ? { el, ro: new ResizeObserver(() => check.current()) } : null;
			if (el) observed.current!.ro.observe(el);
		}
		if (lastContent.current !== content) {
			lastContent.current = content;
			needs.current = [];
			if (level !== 0) return setLevel(0);
		}
		check.current();
	});
	useEffect(
		() => () => {
			observed.current?.ro.disconnect();
			observed.current = null;
		},
		[],
	);
	return level;
}
