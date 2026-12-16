import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import "./index.css";

import { applyTheme, readStoredTheme } from "@/lib/theme";
import { App } from "./App";

class RootErrorBoundary extends Component<
	{ children: ReactNode },
	{ error: Error | null }
> {
	state: { error: Error | null } = { error: null };

	static getDerivedStateFromError(error: Error) {
		return { error };
	}

	render() {
		if (this.state.error) {
			return (
				<div className="flex h-screen flex-col items-center justify-center gap-3 bg-background p-6 text-center text-foreground">
					<h1 className="text-lg font-semibold">Something went wrong</h1>
					<p className="max-w-md text-sm text-muted-foreground">
						{this.state.error.message}
					</p>
					<button
						type="button"
						onClick={() => {
							this.setState({ error: null });
						}}
						className="rounded-xl bg-foreground px-4 py-2 text-xs font-medium text-background"
					>
						Recover workspace
					</button>
				</div>
			);
		}
		return this.props.children;
	}
}

applyTheme(readStoredTheme() ?? "dark");

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<RootErrorBoundary>
			<App />
		</RootErrorBoundary>
	</StrictMode>,
);
