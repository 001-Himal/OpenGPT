import { cn } from "@/lib/utils";

export interface TableBlockProps {
	columns: string[];
	rows: string[][];
	caption?: string;
	className?: string;
}

const PRIORITY_COLORS = [
	"bg-emerald-500/20 text-emerald-400",
	"bg-emerald-500/20 text-emerald-400",
	"bg-emerald-500/20 text-emerald-400",
	"bg-emerald-500/20 text-emerald-400",
	"bg-sky-500/20 text-sky-400",
	"bg-sky-500/20 text-sky-400",
	"bg-amber-500/20 text-amber-400",
];

function renderCell(cell: string, colIdx: number) {
	const trimmed = cell.trim();
	if (colIdx === 0 && /^[1-9]$/.test(trimmed)) {
		const n = Number(trimmed) - 1;
		return (
			<span
				className={cn(
					"inline-flex size-5 items-center justify-center rounded-full text-[11px] font-semibold",
					PRIORITY_COLORS[n % PRIORITY_COLORS.length],
				)}
			>
				{trimmed}
			</span>
		);
	}
	return cell;
}

/**
 * Clean ChatGPT-style horizontal-rule table (matching screenshot:
 * borderless sides, crisp bottom row dividers, priority badges).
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
				className="max-w-full overflow-x-hidden rounded-xl border border-border/70"
			>
				<table className="w-full table-auto border-collapse text-sm [overflow-wrap:anywhere]">
					<thead>
						<tr>
							{columns.map((column, i) => (
								<th
									key={`${column}-${i}`}
									className="border-b border-border/80 bg-muted/40 px-3 py-2.5 text-left text-xs font-semibold whitespace-normal break-words text-muted-foreground"
								>
									{column}
								</th>
							))}
						</tr>
					</thead>
					<tbody className="[&_tr:last-child_td]:border-b-0 [&_td]:whitespace-normal [&_td]:break-words">
						{rows.map((row, r) => (
							<tr key={r} className="transition-colors hover:bg-white/[0.02]">
								{row.map((cell, c) => (
									<td
										key={`${r}-${c}`}
										className="border-b border-border/50 px-3 py-2.5 text-foreground"
									>
										{renderCell(cell, c)}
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
