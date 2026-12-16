"use client";

import {
	Bar,
	BarChart,
	CartesianGrid,
	Cell,
	Line,
	LineChart,
	Pie,
	PieChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";

export interface ChartBlockProps {
	chartType: "bar" | "line" | "pie";
	data: unknown;
	options?: Record<string, unknown>;
}

const PALETTE = [
	"#3b82f6",
	"#10b981",
	"#f59e0b",
	"#ec4899",
	"#8b5cf6",
	"#06b6d4",
];

function normalizeRows(data: unknown): Array<Record<string, unknown>> {
	if (!Array.isArray(data)) return [];
	return data.filter(
		(item): item is Record<string, unknown> =>
			typeof item === "object" && item !== null && !Array.isArray(item),
	);
}

export function ChartBlock({ chartType, data, options }: ChartBlockProps) {
	const rows = normalizeRows(data);
	if (rows.length === 0) {
		return (
			<pre className="my-3 overflow-x-auto rounded-xl border border-border bg-muted/40 p-3 text-xs">
				{JSON.stringify(data, null, 2)}
			</pre>
		);
	}

	const sample = rows[0]!;
	const keys = Object.keys(sample);
	const xKey =
		(typeof options?.xKey === "string" && options.xKey) ||
		keys.find((k) => typeof sample[k] === "string") ||
		keys[0] ||
		"name";
	const yKeys = keys.filter((k) => k !== xKey && typeof sample[k] === "number");
	const primaryY =
		(typeof options?.yKey === "string" && options.yKey) || yKeys[0] || "value";
	const title = typeof options?.title === "string" ? options.title : null;

	return (
		<div className="my-4 rounded-2xl border border-border bg-muted/20 p-4">
			{title ? (
				<p className="mb-3 text-sm font-semibold text-foreground">{title}</p>
			) : null}
			<div className="h-64 w-full min-w-0">
				<ResponsiveContainer width="100%" height="100%">
					{chartType === "line" ? (
						<LineChart data={rows}>
							<CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.2)" />
							<XAxis dataKey={xKey} tick={{ fontSize: 12 }} stroke="#9b9b9b" />
							<YAxis tick={{ fontSize: 12 }} stroke="#9b9b9b" />
							<Tooltip
								contentStyle={{
									backgroundColor: "#1f1f1f",
									border: "1px solid #333",
									borderRadius: "10px",
									fontSize: "12px",
								}}
							/>
							{(yKeys.length > 0 ? yKeys : [primaryY]).map((key, idx) => (
								<Line
									key={key}
									type="monotone"
									dataKey={key}
									stroke={PALETTE[idx % PALETTE.length]}
									strokeWidth={2}
									dot={{ r: 3 }}
								/>
							))}
						</LineChart>
					) : chartType === "pie" ? (
						<PieChart>
							<Tooltip
								contentStyle={{
									backgroundColor: "#1f1f1f",
									border: "1px solid #333",
									borderRadius: "10px",
									fontSize: "12px",
								}}
							/>
							<Pie
								data={rows}
								dataKey={primaryY}
								nameKey={xKey}
								cx="50%"
								cy="50%"
								outerRadius={85}
								label
							>
								{rows.map((_, i) => (
									<Cell key={i} fill={PALETTE[i % PALETTE.length]} />
								))}
							</Pie>
						</PieChart>
					) : (
						<BarChart data={rows}>
							<CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.2)" />
							<XAxis dataKey={xKey} tick={{ fontSize: 12 }} stroke="#9b9b9b" />
							<YAxis tick={{ fontSize: 12 }} stroke="#9b9b9b" />
							<Tooltip
								contentStyle={{
									backgroundColor: "#1f1f1f",
									border: "1px solid #333",
									borderRadius: "10px",
									fontSize: "12px",
								}}
							/>
							{(yKeys.length > 0 ? yKeys : [primaryY]).map((key, idx) => (
								<Bar
									key={key}
									dataKey={key}
									fill={PALETTE[idx % PALETTE.length]}
									radius={[6, 6, 0, 0]}
								/>
							))}
						</BarChart>
					)}
				</ResponsiveContainer>
			</div>
		</div>
	);
}
