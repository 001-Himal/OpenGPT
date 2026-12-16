"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
	Brain,
	GitBranch,
	Maximize2,
	Minus,
	Plus,
	RotateCcw,
	Search,
	Trash2,
	X,
} from "lucide-react";

import { getDesktopApi } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import type { BrainCategory, BrainEntry, BrainEntryType } from "@/types/index";

export interface BrainGraphModalProps {
	open: boolean;
	onClose: () => void;
	categories: BrainCategory[];
	entries: BrainEntry[];
	onBrainChanged: () => Promise<void> | void;
}

type NodeKind = "core" | "category" | "entry";

interface GraphNode {
	id: string;
	kind: NodeKind;
	label: string;
	subLabel?: string;
	x: number;
	y: number;
	vx: number;
	vy: number;
	radius: number;
	color: string;
	entry?: BrainEntry;
	category?: BrainCategory;
}

interface GraphEdge {
	id: string;
	source: string;
	target: string;
	kind: "structure" | "related" | "supersedes";
	weight: number;
	reason?: string;
}

const TYPE_COLOR: Record<BrainEntryType, string> = {
	fact: "#60a5fa",
	pattern: "#c084fc",
	preference: "#22d3ee",
	like: "#34d399",
	dislike: "#fb7185",
	focus: "#2dd4bf",
	decision: "#fbbf24",
};

const STOP_WORDS = new Set([
	"the", "and", "for", "with", "that", "this", "from", "have", "your", "about",
	"user", "into", "when", "what", "will", "just", "like", "also", "been", "they",
	"some", "more", "than", "very", "only", "using", "used",
]);

function tokenizeEntry(entry: BrainEntry): Set<string> {
	const raw = `${entry.title} ${entry.content} ${entry.topicKey}`
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, " ");
	const tokens = new Set<string>();
	for (const w of raw.split(/\s+/)) {
		if (w.length >= 3 && !STOP_WORDS.has(w)) {
			tokens.add(w);
			if (w.length >= 6) tokens.add(w.slice(0, 5));
		}
	}
	return tokens;
}

function computeRelatedness(
	a: BrainEntry,
	b: BrainEntry,
	tokensA: Set<string>,
	tokensB: Set<string>,
): { score: number; reason: string } {
	let score = 0;
	const reasons: string[] = [];

	// Same topic root across categories or entries
	const topicA = a.topicKey.split(".")[0];
	const topicB = b.topicKey.split(".")[0];
	if (a.topicKey && a.topicKey === b.topicKey) {
		score += 0.5;
		reasons.push("same topic");
	} else if (topicA && topicA === topicB && topicA !== "general") {
		score += 0.18;
		reasons.push(`topic:${topicA}`);
	}

	// Same source conversation
	if (
		a.sourceConversationId &&
		b.sourceConversationId &&
		a.sourceConversationId === b.sourceConversationId
	) {
		score += 0.25;
		reasons.push("same conversation");
	}

	// Token Jaccard / overlap
	if (tokensA.size > 0 && tokensB.size > 0) {
		let shared = 0;
		const sharedWords: string[] = [];
		for (const t of tokensA) {
			if (tokensB.has(t)) {
				shared++;
				if (sharedWords.length < 3 && t.length >= 3) sharedWords.push(t);
			}
		}
		if (shared > 0) {
			const sim = shared / Math.sqrt(tokensA.size * tokensB.size);
			score += sim * 0.85;
			if (sharedWords.length > 0) {
				reasons.push(`context: ${sharedWords.join(", ")}`);
			}
		}
	}

	return { score, reason: reasons.join(" · ") || "related context" };
}

function buildNeuralLayout(
	categories: BrainCategory[],
	entries: BrainEntry[],
	showSuperseded: boolean,
	sensitivity: "tight" | "balanced" | "wide",
): { nodes: GraphNode[]; edges: GraphEdge[] } {
	const visibleEntries = entries.filter(
		(e) => showSuperseded || e.status === "active",
	);
	const nodes: GraphNode[] = [];
	const edges: GraphEdge[] = [];

	const cx = 600;
	const cy = 400;

	nodes.push({
		id: "core",
		kind: "core",
		label: "Second Brain",
		subLabel: `${visibleEntries.length} neurons`,
		x: cx,
		y: cy,
		vx: 0,
		vy: 0,
		radius: 26,
		color: "#38bdf8",
	});

	// Include categories that either have visible entries or are top-level anchors
	const usedCatPaths = new Set(visibleEntries.map((e) => e.categoryPath));
	const visibleCats = categories.filter(
		(c) => c.parentId === null || usedCatPaths.has(c.path),
	);

	const topCats = visibleCats.filter((c) => c.parentId === null);
	const catMap = new Map<string, GraphNode>();

	topCats.forEach((cat, idx) => {
		const angle = (idx / Math.max(1, topCats.length)) * Math.PI * 2 - Math.PI / 2;
		const r = 185;
		const node: GraphNode = {
			id: `cat:${cat.path}`,
			kind: "category",
			label: cat.name,
			subLabel: cat.path,
			x: cx + Math.cos(angle) * r,
			y: cy + Math.sin(angle) * r,
			vx: 0,
			vy: 0,
			radius: 15,
			color: cat.color || "#64748b",
			category: cat,
		};
		nodes.push(node);
		catMap.set(cat.path, node);
		edges.push({
			id: `e-core-${cat.path}`,
			source: "core",
			target: node.id,
			kind: "structure",
			weight: 1,
		});
	});

	// Nested subcategories
	const childCats = visibleCats.filter((c) => c.parentId !== null);
	childCats.forEach((cat, idx) => {
		const parentPath = cat.path.split("/").slice(0, -1).join("/");
		const parentNode = catMap.get(parentPath);
		const baseX = parentNode?.x ?? cx;
		const baseY = parentNode?.y ?? cy;
		const angle = Math.atan2(baseY - cy, baseX - cx) + ((idx % 3) - 1) * 0.45;
		const node: GraphNode = {
			id: `cat:${cat.path}`,
			kind: "category",
			label: cat.name,
			subLabel: cat.path,
			x: baseX + Math.cos(angle) * 95,
			y: baseY + Math.sin(angle) * 95,
			vx: 0,
			vy: 0,
			radius: 12,
			color: cat.color || "#64748b",
			category: cat,
		};
		nodes.push(node);
		catMap.set(cat.path, node);
		edges.push({
			id: `e-cat-${cat.path}`,
			source: parentNode ? parentNode.id : "core",
			target: node.id,
			kind: "structure",
			weight: 0.9,
		});
	});

	// Entry neurons grouped around their category hub
	const entriesByCat = new Map<string, BrainEntry[]>();
	for (const e of visibleEntries) {
		const list = entriesByCat.get(e.categoryPath) ?? [];
		list.push(e);
		entriesByCat.set(e.categoryPath, list);
	}

	const entryNodeIds = new Set<string>();
	for (const [catPath, group] of entriesByCat) {
		const hub = catMap.get(catPath);
		const hx = hub?.x ?? cx;
		const hy = hub?.y ?? cy;
		const outAngle = Math.atan2(hy - cy, hx - cx);

		group.forEach((entry, idx) => {
			const spread = group.length === 1 ? 0 : (idx / (group.length - 1) - 0.5) * 1.9;
			const angle = outAngle + spread;
			const dist = 78 + (idx % 2) * 28;
			const id = `entry:${entry.id}`;
			entryNodeIds.add(id);
			nodes.push({
				id,
				kind: "entry",
				label: entry.title,
				subLabel: `${entry.entryType} · ${entry.eventDate}`,
				x: hx + Math.cos(angle) * dist,
				y: hy + Math.sin(angle) * dist,
				vx: 0,
				vy: 0,
				radius: entry.status === "superseded" ? 7 : 9.5,
				color: entry.status === "superseded" ? "#64748b" : TYPE_COLOR[entry.entryType] ?? "#60a5fa",
				entry,
			});
			edges.push({
				id: `e-hub-${entry.id}`,
				source: hub ? hub.id : "core",
				target: id,
				kind: "structure",
				weight: 0.85,
			});
		});
	}

	// Supersedes edges
	for (const entry of visibleEntries) {
		if (entry.supersedesId && entryNodeIds.has(`entry:${entry.supersedesId}`)) {
			edges.push({
				id: `e-sup-${entry.id}`,
				source: `entry:${entry.supersedesId}`,
				target: `entry:${entry.id}`,
				kind: "supersedes",
				weight: 0.9,
				reason: "updated decision",
			});
		}
	}

	// Related context synapses across entries (cap per node to avoid hairballs)
	const threshold =
		sensitivity === "tight" ? 0.36 : sensitivity === "wide" ? 0.18 : 0.26;
	const tokenCache = new Map<string, Set<string>>();
	for (const e of visibleEntries) {
		tokenCache.set(e.id, tokenizeEntry(e));
	}

	const linkCount = new Map<string, number>();
	const candidates: Array<{ a: BrainEntry; b: BrainEntry; score: number; reason: string }> = [];
	const cappedEntries = visibleEntries.slice(0, 140);
	for (let i = 0; i < cappedEntries.length; i++) {
		for (let j = i + 1; j < cappedEntries.length; j++) {
			const a = cappedEntries[i]!;
			const b = cappedEntries[j]!;
			const rel = computeRelatedness(a, b, tokenCache.get(a.id)!, tokenCache.get(b.id)!);
			if (rel.score >= threshold) {
				candidates.push({ a, b, ...rel });
			}
		}
	}
	candidates.sort((x, y) => y.score - x.score);
	for (const c of candidates) {
		const ca = linkCount.get(c.a.id) ?? 0;
		const cb = linkCount.get(c.b.id) ?? 0;
		if (ca >= 4 || cb >= 4) continue;
		linkCount.set(c.a.id, ca + 1);
		linkCount.set(c.b.id, cb + 1);
		edges.push({
			id: `e-rel-${c.a.id}-${c.b.id}`,
			source: `entry:${c.a.id}`,
			target: `entry:${c.b.id}`,
			kind: "related",
			weight: Math.min(1, c.score),
			reason: c.reason,
		});
	}

	// Fast force-directed relaxation so related nodes cluster & unrelated stay cleanly apart
	const nodeById = new Map(nodes.map((n) => [n.id, n]));
	for (let iter = 0; iter < 110; iter++) {
		// Repulsion
		for (let i = 0; i < nodes.length; i++) {
			const n1 = nodes[i]!;
			for (let j = i + 1; j < nodes.length; j++) {
				const n2 = nodes[j]!;
				const dx = n2.x - n1.x;
				const dy = n2.y - n1.y;
				const distSq = dx * dx + dy * dy + 0.01;
				const dist = Math.sqrt(distSq);
				const minDist = n1.radius + n2.radius + 36;
				const repulse = dist < minDist ? 1400 / distSq : 950 / distSq;
				const fx = (dx / dist) * repulse;
				const fy = (dy / dist) * repulse;
				if (n1.kind !== "core") {
					n1.vx -= fx;
					n1.vy -= fy;
				}
				if (n2.kind !== "core") {
					n2.vx += fx;
					n2.vy += fy;
				}
			}
		}

		// Springs along edges
		for (const edge of edges) {
			const s = nodeById.get(edge.source);
			const t = nodeById.get(edge.target);
			if (!s || !t) continue;
			const dx = t.x - s.x;
			const dy = t.y - s.y;
			const dist = Math.sqrt(dx * dx + dy * dy) || 1;
			const ideal =
				edge.kind === "structure"
					? s.kind === "core"
						? 195
						: 95
					: edge.kind === "related"
						? 125
						: 85;
			const k = edge.kind === "structure" ? 0.055 : 0.025 * edge.weight;
			const force = (dist - ideal) * k;
			const fx = (dx / dist) * force;
			const fy = (dy / dist) * force;
			if (s.kind !== "core") {
				s.vx += fx;
				s.vy += fy;
			}
			if (t.kind !== "core") {
				t.vx -= fx;
				t.vy -= fy;
			}
		}

		// Gentle center gravity + damping
		for (const n of nodes) {
			if (n.kind === "core") continue;
			n.vx += (cx - n.x) * 0.004;
			n.vy += (cy - n.y) * 0.004;
			n.vx *= 0.78;
			n.vy *= 0.78;
			n.x += n.vx;
			n.y += n.vy;
		}
	}

	return { nodes, edges };
}

export function BrainGraphModal({
	open,
	onClose,
	categories,
	entries,
	onBrainChanged,
}: BrainGraphModalProps) {
	const [search, setSearch] = useState("");
	const [showSuperseded, setShowSuperseded] = useState(false);
	const [sensitivity, setSensitivity] = useState<"tight" | "balanced" | "wide">("balanced");
	const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
	const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
	const [zoom, setZoom] = useState(1);
	const [pan, setPan] = useState({ x: 0, y: 0 });
	const [dragPositions, setDragPositions] = useState<Record<string, { x: number; y: number }>>({});

	const draggingRef = useRef<
		| { type: "pan"; startX: number; startY: number; origX: number; origY: number }
		| { type: "node"; nodeId: string; startX: number; startY: number; origX: number; origY: number }
		| null
	>(null);

	const graph = useMemo(
		() => buildNeuralLayout(categories, entries, showSuperseded, sensitivity),
		[categories, entries, showSuperseded, sensitivity],
	);

	useEffect(() => {
		setDragPositions({});
	}, [categories, entries, showSuperseded, sensitivity]);

	if (!open) return null;

	const getPos = (node: GraphNode) => dragPositions[node.id] ?? { x: node.x, y: node.y };

	const activeFocusId = hoveredNodeId ?? selectedNodeId;
	const connectedIds = new Set<string>();
	if (activeFocusId) {
		connectedIds.add(activeFocusId);
		for (const e of graph.edges) {
			if (e.source === activeFocusId) connectedIds.add(e.target);
			if (e.target === activeFocusId) connectedIds.add(e.source);
		}
	}

	const q = search.trim().toLowerCase();
	const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) ?? null;

	const relatedEdgesForSelected = selectedNode
		? graph.edges.filter(
				(e) =>
					(e.source === selectedNode.id || e.target === selectedNode.id) &&
					e.kind === "related",
			)
		: [];

	const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
	const relatedCount = graph.edges.filter((e) => e.kind === "related").length;

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-label="Second Brain Neural Graph"
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 backdrop-blur-xs sm:p-5"
			onClick={onClose}
		>
			<div
				className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--popover-border)] bg-[#090d16] text-slate-100 shadow-2xl"
				onClick={(e) => e.stopPropagation()}
			>
				{/* Top Toolbar */}
				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0d1322] px-4 py-2.5">
					<div className="flex items-center gap-2.5">
						<div className="flex size-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
							<Brain className="size-4" />
						</div>
						<div>
							<h2 className="text-sm font-semibold text-white">
								Neural Brain Graph
							</h2>
							<p className="text-[11px] text-slate-400">
								{graph.nodes.filter((n) => n.kind === "entry").length} neurons ·{" "}
								{relatedCount} related-context synapses · Drag nodes or scroll to zoom
							</p>
						</div>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<div className="relative">
							<Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
							<input
								type="search"
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder="Highlight neuron…"
								className="w-44 rounded-lg border border-white/15 bg-black/40 py-1.5 pl-8 pr-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-sky-400"
							/>
						</div>

						<select
							value={sensitivity}
							onChange={(e) =>
								setSensitivity(e.target.value as "tight" | "balanced" | "wide")
							}
							aria-label="Synapse sensitivity"
							className="rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-slate-200"
						>
							<option value="tight">Synapses: Strict</option>
							<option value="balanced">Synapses: Balanced</option>
							<option value="wide">Synapses: Wide</option>
						</select>

						<button
							type="button"
							onClick={() => setShowSuperseded((v) => !v)}
							className={cn(
								"inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
								showSuperseded
									? "border-amber-400/40 bg-amber-500/15 text-amber-300"
									: "border-white/15 text-slate-300 hover:bg-white/10",
							)}
						>
							<GitBranch className="size-3.5" />
							Superseded
						</button>

						<div className="flex items-center rounded-lg border border-white/15 bg-black/30">
							<button
								type="button"
								aria-label="Zoom out"
								onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
								className="p-1.5 text-slate-300 hover:text-white"
							>
								<Minus className="size-3.5" />
							</button>
							<span className="px-1.5 text-[11px] text-slate-300">
								{Math.round(zoom * 100)}%
							</span>
							<button
								type="button"
								aria-label="Zoom in"
								onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.15).toFixed(2))))}
								className="p-1.5 text-slate-300 hover:text-white"
							>
								<Plus className="size-3.5" />
							</button>
							<button
								type="button"
								aria-label="Reset view"
								title="Reset pan & zoom"
								onClick={() => {
									setZoom(1);
									setPan({ x: 0, y: 0 });
									setDragPositions({});
								}}
								className="border-l border-white/10 p-1.5 text-slate-300 hover:text-white"
							>
								<RotateCcw className="size-3.5" />
							</button>
						</div>

						<button
							type="button"
							onClick={onClose}
							aria-label="Close Neural Graph"
							className="inline-flex size-8 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
						>
							<X className="size-4" />
						</button>
					</div>
				</div>

				{/* Graph Canvas + Inspector */}
				<div className="relative flex min-h-0 flex-1 overflow-hidden">
					<div
						className="relative min-w-0 flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
						style={{
							backgroundImage:
								"radial-gradient(circle at 50% 45%, rgba(56, 189, 248, 0.12), transparent 60%), radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)",
							backgroundSize: "100% 100%, 26px 26px",
						}}
						onWheel={(e) => {
							e.preventDefault();
							const delta = e.deltaY < 0 ? 0.1 : -0.1;
							setZoom((z) => Math.max(0.4, Math.min(2.6, Number((z + delta).toFixed(2)))));
						}}
						onMouseDown={(e) => {
							if ((e.target as HTMLElement).closest("[data-node-id]")) return;
							draggingRef.current = {
								type: "pan",
								startX: e.clientX,
								startY: e.clientY,
								origX: pan.x,
								origY: pan.y,
							};
						}}
						onMouseMove={(e) => {
							const drag = draggingRef.current;
							if (!drag) return;
							if (drag.type === "pan") {
								setPan({
									x: drag.origX + (e.clientX - drag.startX),
									y: drag.origY + (e.clientY - drag.startY),
								});
							} else {
								const dx = (e.clientX - drag.startX) / zoom;
								const dy = (e.clientY - drag.startY) / zoom;
								setDragPositions((prev) => ({
									...prev,
									[drag.nodeId]: { x: drag.origX + dx, y: drag.origY + dy },
								}));
							}
						}}
						onMouseUp={() => {
							draggingRef.current = null;
						}}
						onMouseLeave={() => {
							draggingRef.current = null;
						}}
					>
						<svg
							viewBox="0 0 1200 800"
							className="h-full w-full select-none"
						>
							<defs>
								<filter id="neuron-glow" x="-50%" y="-50%" width="200%" height="200%">
									<feGaussianBlur stdDeviation="3.5" result="blur" />
									<feMerge>
										<feMergeNode in="blur" />
										<feMergeNode in="SourceGraphic" />
									</feMerge>
								</filter>
							</defs>

							<g transform={`translate(${pan.x}, ${pan.y}) translate(600, 400) scale(${zoom}) translate(-600, -400)`}>
								{/* Edges / Synapses */}
								{graph.edges.map((edge) => {
									const s = nodeById.get(edge.source);
									const t = nodeById.get(edge.target);
									if (!s || !t) return null;
									const p1 = getPos(s);
									const p2 = getPos(t);

									const isHighlighted =
										activeFocusId !== null &&
										(edge.source === activeFocusId || edge.target === activeFocusId);
									const dimmed = activeFocusId !== null && !isHighlighted;

									const mx = (p1.x + p2.x) / 2;
									const my = (p1.y + p2.y) / 2;
									const dx = p2.x - p1.x;
									const dy = p2.y - p1.y;
									const curveOffset = edge.kind === "related" ? 0.14 : 0.04;
									const cxCtrl = mx - dy * curveOffset;
									const cyCtrl = my + dx * curveOffset;
									const d = `M ${p1.x} ${p1.y} Q ${cxCtrl} ${cyCtrl} ${p2.x} ${p2.y}`;

									const stroke =
										edge.kind === "related"
											? "#38bdf8"
											: edge.kind === "supersedes"
												? "#fbbf24"
												: "rgba(148, 163, 184, 0.35)";

									return (
										<path
											key={edge.id}
											d={d}
											fill="none"
											stroke={stroke}
											strokeWidth={
												isHighlighted
													? 2.2
													: edge.kind === "related"
														? 1.35
														: 1
											}
											strokeDasharray={edge.kind === "supersedes" ? "4 3" : undefined}
											opacity={
												dimmed
													? 0.08
													: isHighlighted
														? 0.95
														: edge.kind === "related"
															? 0.55
															: 0.38
											}
										/>
									);
								})}

								{/* Neurons */}
								{graph.nodes.map((node) => {
									const pos = getPos(node);
									const matchesSearch =
										!q ||
										node.label.toLowerCase().includes(q) ||
										(node.entry?.content.toLowerCase().includes(q) ?? false);
									const isSelected = selectedNodeId === node.id;
									const isConnected = !activeFocusId || connectedIds.has(node.id);
									const opacity = !matchesSearch
										? 0.14
										: !isConnected
											? 0.2
											: 1;

									return (
										<g
											key={node.id}
											data-node-id={node.id}
											transform={`translate(${pos.x}, ${pos.y})`}
											opacity={opacity}
											className="cursor-pointer"
											onMouseEnter={() => setHoveredNodeId(node.id)}
											onMouseLeave={() => setHoveredNodeId(null)}
											onMouseDown={(e) => {
												e.stopPropagation();
												setSelectedNodeId(node.id);
												draggingRef.current = {
													type: "node",
													nodeId: node.id,
													startX: e.clientX,
													startY: e.clientY,
													origX: pos.x,
													origY: pos.y,
												};
											}}
										>
											{(isSelected || node.kind === "core" || (q && matchesSearch)) ? (
												<circle
													r={node.radius + 6}
													fill={node.color}
													opacity={0.22}
													filter="url(#neuron-glow)"
												/>
											) : null}

											<circle
												r={node.radius}
												fill={node.color}
												stroke={isSelected ? "#ffffff" : "#0b1120"}
												strokeWidth={isSelected ? 2.5 : 1.5}
												filter={node.kind !== "entry" ? "url(#neuron-glow)" : undefined}
											/>

											<text
												y={node.radius + 13}
												textAnchor="middle"
												fill={node.kind === "entry" ? "#cbd5e1" : "#f8fafc"}
												fontSize={node.kind === "core" ? 12 : node.kind === "category" ? 10.5 : 9.5}
												fontWeight={node.kind === "entry" ? 500 : 700}
											>
												{node.label.length > 22
													? `${node.label.slice(0, 20)}…`
													: node.label}
											</text>
										</g>
									);
								})}
							</g>
						</svg>

						{/* Legend overlay */}
						<div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-[#0b1120]/85 px-3 py-2 text-[10px] text-slate-300 backdrop-blur-xs">
							<span className="inline-flex items-center gap-1.5">
								<span className="size-2.5 rounded-full bg-[#60a5fa]" /> Fact
							</span>
							<span className="inline-flex items-center gap-1.5">
								<span className="size-2.5 rounded-full bg-[#34d399]" /> Like
							</span>
							<span className="inline-flex items-center gap-1.5">
								<span className="size-2.5 rounded-full bg-[#fb7185]" /> Dislike
							</span>
							<span className="inline-flex items-center gap-1.5">
								<span className="size-2.5 rounded-full bg-[#fbbf24]" /> Decision
							</span>
							<span className="inline-flex items-center gap-1.5">
								<span className="size-2.5 rounded-full bg-[#2dd4bf]" /> Focus
							</span>
							<span className="inline-flex items-center gap-1.5">
								<span className="h-0.5 w-4 bg-sky-400" /> Related Context
							</span>
						</div>
					</div>

					{/* Neuron Inspector Sidebar */}
					{selectedNode ? (
						<aside className="flex w-72 shrink-0 flex-col border-l border-white/10 bg-[#0d1322] p-4">
							<div className="flex items-start justify-between gap-2">
								<div>
									<span
										className="inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
										style={{
											backgroundColor: `${selectedNode.color}25`,
											color: selectedNode.color,
										}}
									>
										{selectedNode.entry?.entryType ?? selectedNode.kind}
									</span>
									<h3 className="mt-1.5 text-sm font-semibold text-white">
										{selectedNode.label}
									</h3>
									{selectedNode.subLabel ? (
										<p className="text-[11px] text-slate-400">
											{selectedNode.subLabel}
										</p>
									) : null}
								</div>
								<button
									type="button"
									onClick={() => setSelectedNodeId(null)}
									className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
								>
									<X className="size-3.5" />
								</button>
							</div>

							{selectedNode.entry ? (
								<>
									<div className="mt-3 rounded-xl border border-white/10 bg-black/30 p-3 text-xs leading-relaxed text-slate-200">
										{selectedNode.entry.content}
									</div>
									<p className="mt-2 font-mono text-[10px] text-slate-400">
										{selectedNode.entry.categoryPath} · {selectedNode.entry.topicKey}
									</p>

									<div className="mt-4 min-h-0 flex-1 overflow-y-auto">
										<p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
											Related Context ({relatedEdgesForSelected.length})
										</p>
										{relatedEdgesForSelected.length === 0 ? (
											<p className="mt-1.5 text-xs text-slate-500">
												No cross-context links at this sensitivity (isolated cluster).
											</p>
										) : (
											<ul className="mt-2 space-y-1.5">
												{relatedEdgesForSelected.map((edge) => {
													const otherId =
														edge.source === selectedNode.id
															? edge.target
															: edge.source;
													const other = nodeById.get(otherId);
													if (!other) return null;
													return (
														<li key={edge.id}>
															<button
																type="button"
																onClick={() => setSelectedNodeId(other.id)}
																className="w-full rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-left transition-colors hover:bg-white/10"
															>
																<div className="truncate text-xs font-medium text-sky-300">
																	{other.label}
																</div>
																{edge.reason ? (
																	<div className="truncate text-[10px] text-slate-400">
																		{edge.reason}
																	</div>
																) : null}
															</button>
														</li>
													);
												})}
											</ul>
										)}
									</div>

									<button
										type="button"
										onClick={async () => {
											const id = selectedNode.entry!.id;
											setSelectedNodeId(null);
											await getDesktopApi().deleteBrainEntry(id);
											await onBrainChanged();
										}}
										className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20"
									>
										<Trash2 className="size-3.5" />
										Delete Neuron
									</button>
								</>
							) : (
								<div className="mt-3 text-xs text-slate-400">
									{selectedNode.category?.description ||
										"Click any connected neuron to inspect its content, context links, or delete it."}
								</div>
							)}
						</aside>
					) : (
						<div className="pointer-events-none absolute right-3 top-3 flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0b1120]/80 px-2.5 py-1.5 text-[11px] text-slate-400">
							<Maximize2 className="size-3" />
							Click any neuron to inspect related context
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
