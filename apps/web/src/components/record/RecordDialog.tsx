import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { AppData } from "../../lib/records";
import { RecordDetails } from "./RecordDetails";

/**
 * A record in a dialog over where it was opened from, edited as on its page; "Open as a page" goes
 * there. Shown while it's mounted; closing it (the button, Escape, or the record being deleted) calls `onClose`.
 */
export function RecordDialog({ id, data, onClose }: { id: string; data: AppData; onClose: () => void }) {
	const ref = useRef<HTMLDialogElement>(null);
	const navigate = useNavigate();
	const downOnBackdrop = useRef(false);
	const exists = data.byId.has(id);
	useEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	useEffect(() => {
		if (!exists) onClose();
	}, [exists, onClose]);
	// Escape closes it, unless it's closing a value's editor or a menu. Listened for on the window, as
	// focus can leave the dialog (to the page) when an editor closes.
	useEffect(() => {
		let keepOpen = false;
		const before = (e: KeyboardEvent) => {
			if (e.key === "Escape") keepOpen = !!ref.current?.querySelector(".is-editing, .ts-popover, .ts-menu");
		};
		const after = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.preventDefault();
			if (keepOpen) keepOpen = false;
			else onClose();
		};
		window.addEventListener("keydown", before, true);
		window.addEventListener("keydown", after);
		return () => {
			window.removeEventListener("keydown", before, true);
			window.removeEventListener("keydown", after);
		};
	}, [onClose]);
	return (
		<dialog
			ref={ref}
			className="ts-dialog ts-record-dialog"
			aria-label={data.byId.get(id)?.name ?? "Record"}
			onCancel={(e) => e.preventDefault()}
			onClose={onClose}
			onPointerDown={(e) => {
				const r = e.currentTarget.getBoundingClientRect();
				downOnBackdrop.current = e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
			}}
			onClick={(e) => {
				// A click on the backdrop (outside the dialog's box) closes it.
				if (e.target === e.currentTarget && downOnBackdrop.current) onClose();
				downOnBackdrop.current = false;
			}}
		>
			{exists && <RecordDetails key={id} id={id} data={data} dialog={{ onClose, onExpand: () => void navigate({ to: "/a/$app/r/$id", params: { app: data.app.id, id } }) }} />}
		</dialog>
	);
}
