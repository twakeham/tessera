import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A button that opens a menu under it. The menu closes on Escape, a click outside, or choosing an item.
 * `children` gets a `close` function.
 */
export function Menu({ label, button, className, title, align = "start", children }: { label: string; button: ReactNode; className?: string; title?: string; align?: "start" | "end"; children: (close: () => void) => ReactNode }) {
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) return;
		const onDown = (e: MouseEvent) => {
			if (!ref.current?.contains(e.target as Node)) setOpen(false);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") setOpen(false);
		};
		document.addEventListener("mousedown", onDown);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mousedown", onDown);
			document.removeEventListener("keydown", onKey);
		};
	}, [open]);
	return (
		<div className="ts-menu-wrap" ref={ref}>
			<button type="button" className={className} aria-label={label} title={title} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
				{button}
			</button>
			{open && (
				<div className={`ts-menu is-${align}`} role="menu">
					{children(() => setOpen(false))}
				</div>
			)}
		</div>
	);
}
