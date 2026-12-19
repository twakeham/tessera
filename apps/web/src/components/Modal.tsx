import { useEffect, useRef, type ReactNode } from "react";

/** A modal dialog shown while it's mounted; Escape calls `onClose`. */
export function Modal({ title, onClose, children, className = "is-small" }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	return (
		<dialog
			ref={ref}
			className={`ts-dialog ${className}`}
			aria-label={title}
			onKeyDown={(e) => {
				if (e.key !== "Escape") return;
				e.preventDefault();
				onClose();
			}}
			onCancel={(e) => e.preventDefault()}
			onClose={onClose}
		>
			<h2>{title}</h2>
			{children}
		</dialog>
	);
}
