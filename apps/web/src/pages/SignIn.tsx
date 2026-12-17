import { useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { authClient } from "../lib/auth";

/** Sign in, or create an account (`mode="sign-up"`); then go on to `next`, or home. */
export function SignInPage({ mode, next }: { mode: "sign-in" | "sign-up"; next?: string }) {
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const router = useRouter();
	const queryClient = useQueryClient();
	const signingUp = mode === "sign-up";

	const submit = async (e: FormEvent) => {
		e.preventDefault();
		setBusy(true);
		setError(null);
		const res = signingUp ? await authClient.signUp.email({ name: name.trim(), email: email.trim(), password }) : await authClient.signIn.email({ email: email.trim(), password });
		setBusy(false);
		if (res.error) {
			setError(res.error.message ?? "That didn't work. Try again.");
			return;
		}
		queryClient.clear();
		// Only paths on this site, so a link can't send someone elsewhere after signing in.
		router.history.push(next?.startsWith("/") && !next.startsWith("//") ? next : "/");
	};

	return (
		<main className="ts-auth">
			<form className="ts-auth-card" onSubmit={(e) => void submit(e)}>
				<div className="ts-auth-brand">
					<span className="ts-brand-mark" aria-hidden />
					<span>Tessera</span>
				</div>
				<h1>{signingUp ? "Create your account" : "Sign in"}</h1>
				{signingUp && (
					<label className="ts-field">
						<span>Name</span>
						<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required autoFocus />
					</label>
				)}
				<label className="ts-field">
					<span>Email</span>
					<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus={!signingUp} />
				</label>
				<label className="ts-field">
					<span>Password</span>
					<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={signingUp ? "new-password" : "current-password"} minLength={signingUp ? 8 : undefined} required />
				</label>
				{error && (
					<p className="ts-error" role="alert">
						{error}
					</p>
				)}
				<button type="submit" className="ts-btn is-primary" disabled={busy}>
					{busy ? "One moment…" : signingUp ? "Create account" : "Sign in"}
				</button>
				<p className="ts-auth-alt">
					{signingUp ? (
						<>
							Already have an account?{" "}
							<Link to="/sign-in" search={{ next }}>
								Sign in
							</Link>
						</>
					) : (
						<>
							New here?{" "}
							<Link to="/sign-up" search={{ next }}>
								Create an account
							</Link>
						</>
					)}
				</p>
			</form>
		</main>
	);
}
