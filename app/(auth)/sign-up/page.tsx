"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { authClient } from "@/lib/auth-client";

export default function SignUpPage() {
	const router = useRouter();
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setPending(true);
		setError(null);
		try {
			const { error } = await authClient.signUp.email({ email, password, name });
			if (error) {
				setError(error.message ?? "Sign-up failed. Please try again.");
				return;
			}
			router.push("/");
			router.refresh();
		} catch {
			setError("Sign-up failed. Please try again.");
		} finally {
			setPending(false);
		}
	}

	return (
		<main className="flex min-h-dvh items-center justify-center px-4">
			<form
				onSubmit={onSubmit}
				className="w-full max-w-sm space-y-4 rounded-xl border border-border bg-background p-6"
			>
				<h1 className="text-xl font-semibold">Create owner account</h1>
				<p className="text-sm text-muted-foreground">
					HIMAL AI is single-owner: the first account created becomes the
					workspace owner.
				</p>
				<div className="space-y-1">
					<label htmlFor="name" className="text-sm text-muted-foreground">
						Name
					</label>
					<input
						id="name"
						type="text"
						required
						autoComplete="name"
						value={name}
						onChange={(e) => setName(e.target.value)}
						className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
					/>
				</div>
				<div className="space-y-1">
					<label htmlFor="email" className="text-sm text-muted-foreground">
						Email
					</label>
					<input
						id="email"
						type="email"
						required
						autoComplete="email"
						value={email}
						onChange={(e) => setEmail(e.target.value)}
						className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
					/>
				</div>
				<div className="space-y-1">
					<label htmlFor="password" className="text-sm text-muted-foreground">
						Password
					</label>
					<input
						id="password"
						type="password"
						required
						minLength={8}
						autoComplete="new-password"
						value={password}
						onChange={(e) => setPassword(e.target.value)}
						className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
					/>
				</div>
				{error ? (
					<p role="alert" className="text-sm text-red-600 dark:text-red-400">
						{error}
					</p>
				) : null}
				<button
					type="submit"
					disabled={pending}
					className="w-full rounded-md bg-foreground px-3 py-2 text-sm font-medium text-background disabled:opacity-50"
				>
					{pending ? "Creating account…" : "Create account"}
				</button>
				<p className="text-sm text-muted-foreground">
					Already have an account?{" "}
					<Link href="/sign-in" className="underline">
						Sign in
					</Link>
				</p>
			</form>
		</main>
	);
}
