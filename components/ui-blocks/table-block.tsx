import { cn } from "@/lib/utils";

export interface TableBlockProps {
	columns: string[];
	rows: string[][];
	caption?: string;
	className?: string;
}

/**
 * Structured table block (Task 8 brief, Review Focus #4): the wrapper is
 * `overflow-x-auto` so a wide table scrolls inside its own box and the
 * page never gains a horizontal scrollbar at 360px.
 */
export function TableBlock({
	columns,
	rows,
	caption,
	className,
}: TableBlockProps) {
	return (
		<div className={cn("my-4 min-w-0 max-w-full", className)}>
			{caption ? (
				<p className="mb-2 text-sm font-medium text-foreground">{caption}</p>
			) : null}
			<div
				data-testid="table-scroll"
				className="max-w-full overflow-x-auto rounded-lg border border-border"
			>
				<table className="w-full border-collapse text-sm">
					<thead>
						<tr>
							{columns.map((column, i) => (
								<th
									key={`${column}-${i}`}
									className="border-b border-border bg-muted/60 px-3 py-2 text-left font-medium text-foreground"
								>
									{column}
								</th>
							))}
						</tr>
					</thead>
					<tbody className="[&_tr:last-child_td]:border-b-0">
						{rows.map((row, r) => (
							<tr key={r}>
								{row.map((cell, c) => (
									<td
										key={`${r}-${c}`}
										className="border-b border-border px-3 py-2 text-foreground"
									>
										{cell}
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
}
