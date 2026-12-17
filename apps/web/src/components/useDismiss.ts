import { useEffect, useRef, type RefObject } from "react";

/** Calls `onClose` on a click outside `ref`, or Escape. */
export function useDismiss(ref: RefObject<HTMLElement | null>, onClose: () => void) {
	const close = useRef(onClose);
	close.current = onClose;
	useEffect(() => {
		const down = (e: MouseEvent) => {
			if (!ref.current?.contains(e.target as Node)) close.current();
		};
		const key = (e: KeyboardEvent) => {
			if (e.key === "Escape") close.current();
		};
		document.addEventListener("mousedown", down);
		document.addEventListener("keydown", key);
		return () => {
			document.removeEventListener("mousedown", down);
			document.removeEventListener("keydown", key);
		};
	}, [ref]);
}
