import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

interface Toast {
	id: number;
	message: string;
	tone?: "error";
	action?: { label: string; run: () => void };
}

interface ToastApi {
	show(t: Omit<Toast, "id">): void;
}

const ToastContext = createContext<ToastApi>({ show: () => {} });

/** Short messages at the bottom of the screen, each with an optional action (Undo); they go after a few seconds. */
export function ToastProvider({ children }: { children: ReactNode }) {
	const [toasts, setToasts] = useState<Toast[]>([]);
	const next = useRef(1);
	const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
	const api = useMemo<ToastApi>(
		() => ({
			show: (t) => {
				const id = next.current++;
				setToasts((ts) => [...ts.slice(-2), { ...t, id }]);
				window.setTimeout(() => dismiss(id), t.action ? 8000 : 5000);
			},
		}),
		[dismiss],
	);
	return (
		<ToastContext.Provider value={api}>
			{children}
			<div className="ts-toasts" role="status" aria-live="polite">
				{toasts.map((t) => (
					<div key={t.id} className={`ts-toast${t.tone ? ` is-${t.tone}` : ""}`}>
						<span>{t.message}</span>
						{t.action && (
							<button
								type="button"
								className="ts-toast-action"
								onClick={() => {
									t.action!.run();
									dismiss(t.id);
								}}
							>
								{t.action.label}
							</button>
						)}
					</div>
				))}
			</div>
		</ToastContext.Provider>
	);
}

export const useToast = () => useContext(ToastContext);
