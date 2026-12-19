import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

export type PopupItem = { label: string; icon?: string; onSelect: () => void; disabled?: boolean; danger?: boolean } | "separator";

/**
 * A menu opened at a point (a right-click, or under a ⋯ button): arrow keys move, Enter chooses, Escape or a click
 * outside closes it, and focus goes back where it was.
 */
export function usePopupMenu(): { open: (at: { x: number; y: number }, items: PopupItem[], label?: string) => void; menu: ReactNode } {
	const [state, setState] = useState<{ x: number; y: number; items: PopupItem[]; label: string } | null>(null);
	const back = useRef<HTMLElement | null>(null);
	const open = (at: { x: number; y: number }, items: PopupItem[], label = "Options") => {
		back.current = document.activeElement as HTMLElement | null;
		setState({ ...at, items, label });
	};
	const close = (refocus = true) => {
		setState(null);
		if (refocus) back.current?.focus();
	};
	return { open, menu: state ? <PopupMenu {...state} onClose={close} /> : null };
}

function PopupMenu({ x, y, items, label, onClose }: { x: number; y: number; items: PopupItem[]; label: string; onClose: (refocus?: boolean) => void }) {
	const ref = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState({ left: x, top: y });
	// Keep it on screen.
	useLayoutEffect(() => {
		const r = ref.current?.getBoundingClientRect();
		if (!r) return;
		setPos({ left: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), top: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) });
		ref.current?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus();
	}, [x, y]);
	const opened = useRef(performance.now());
	useEffect(() => {
		const down = (e: MouseEvent) => {
			if (!ref.current?.contains(e.target as Node)) onClose(false);
		};
		// Scrolling elsewhere closes it, but not the scroll that brought what was clicked into view.
		const scroll = (e: Event) => {
			if (performance.now() - opened.current > 200 && !ref.current?.contains(e.target as Node)) onClose(false);
		};
		const resize = () => onClose(false);
		document.addEventListener("mousedown", down);
		window.addEventListener("scroll", scroll, true);
		window.addEventListener("resize", resize);
		return () => {
			document.removeEventListener("mousedown", down);
			window.removeEventListener("scroll", scroll, true);
			window.removeEventListener("resize", resize);
		};
	}, [onClose]);
	const onKey = (e: React.KeyboardEvent) => {
		const all = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? [])];
		const i = all.indexOf(document.activeElement as HTMLElement);
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
		} else if (e.key === "Home" || e.key === "End") {
			e.preventDefault();
			all[e.key === "Home" ? 0 : all.length - 1]?.focus();
		} else if (e.key === "Escape" || e.key === "Tab") {
			e.preventDefault();
			e.stopPropagation();
			onClose();
		}
	};
	return (
		<div ref={ref} className="ts-menu ts-popup-menu" role="menu" aria-label={label} style={pos} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}>
			{items.map((it, i) =>
				it === "separator" ? (
					<div key={i} className="ts-menu-sep" role="separator" />
				) : (
					<button
						key={i}
						type="button"
						role="menuitem"
						disabled={it.disabled}
						className={`ts-menu-item${it.danger ? " is-danger" : ""}`}
						onClick={() => {
							onClose();
							it.onSelect();
						}}
					>
						<Icon name={it.icon ?? "dot"} className={it.icon ? undefined : "is-blank"} />
						<span>{it.label}</span>
					</button>
				),
			)}
		</div>
	);
}
