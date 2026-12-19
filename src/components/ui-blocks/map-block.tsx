"use client";

import { useMemo, useRef, useState, type PointerEvent } from "react";
import { ExternalLink, MapPin, Minus, Navigation, Plus, RotateCcw } from "lucide-react";

import { cn } from "@/lib/utils";

export interface MapLocation {
	name: string;
	lat: number;
	lng: number;
	time?: string;
	note?: string;
	category?: string;
}

export interface MapBlockProps {
	title?: string;
	route?: boolean;
	locations: MapLocation[];
	className?: string;
}

const TILE_SIZE = 256;
const MAP_HEIGHT = 270;
const PIN_TONES = [
	"bg-amber-400 text-amber-950",
	"bg-sky-400 text-sky-950",
	"bg-emerald-400 text-emerald-950",
	"bg-violet-400 text-violet-950",
	"bg-cyan-400 text-cyan-950",
	"bg-rose-400 text-rose-950",
];

function project(lat: number, lng: number, zoom: number): { x: number; y: number } {
	const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
	const scale = TILE_SIZE * Math.pow(2, zoom);
	const x = ((lng + 180) / 360) * scale;
	const rad = (clampedLat * Math.PI) / 180;
	const y =
		((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * scale;
	return { x, y };
}

function unproject(x: number, y: number, zoom: number): { lat: number; lng: number } {
	const scale = TILE_SIZE * Math.pow(2, zoom);
	const lng = (x / scale) * 360 - 180;
	const n = Math.PI - (2 * Math.PI * y) / scale;
	const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
	return { lat, lng };
}

function computeInitialView(locations: MapLocation[]): {
	lat: number;
	lng: number;
	zoom: number;
} {
	if (locations.length === 0) return { lat: 0, lng: 0, zoom: 2 };
	if (locations.length === 1) {
		return { lat: locations[0]!.lat, lng: locations[0]!.lng, zoom: 13 };
	}
	const lats = locations.map((l) => l.lat);
	const lngs = locations.map((l) => l.lng);
	const minLat = Math.min(...lats);
	const maxLat = Math.max(...lats);
	const minLng = Math.min(...lngs);
	const maxLng = Math.max(...lngs);
	const centerLat = (minLat + maxLat) / 2;
	const centerLng = (minLng + maxLng) / 2;

	for (let z = 15; z >= 2; z--) {
		const a = project(maxLat, minLng, z);
		const b = project(minLat, maxLng, z);
		if (Math.abs(b.x - a.x) < 420 && Math.abs(b.y - a.y) < MAP_HEIGHT - 80) {
			return { lat: centerLat, lng: centerLng, zoom: z };
		}
	}
	return { lat: centerLat, lng: centerLng, zoom: 2 };
}

/**
 * Zero-dependency interactive OpenStreetMap slippy tile map with drag-pan,
 * zoom controls, pastel numbered pins, route polyline, ordered stop notes,
 * offline grid fallback, and direct OpenStreetMap links.
 */
export function MapBlock({ title, route, locations, className }: MapBlockProps) {
	const valid = useMemo(
		() =>
			(locations ?? []).filter(
				(l) =>
					l &&
					typeof l.name === "string" &&
					Number.isFinite(l.lat) &&
					Number.isFinite(l.lng) &&
					Math.abs(l.lat) <= 90 &&
					Math.abs(l.lng) <= 180,
			),
		[locations],
	);

	const initial = useMemo(() => computeInitialView(valid), [valid]);
	const [view, setView] = useState(initial);
	const [selectedIdx, setSelectedIdx] = useState(0);
	const [tileError, setTileError] = useState(false);
	const dragRef = useRef<{ x: number; y: number; lat: number; lng: number } | null>(
		null,
	);
	const containerWidth = 640;

	if (valid.length === 0) return null;

	const centerWorld = project(view.lat, view.lng, view.zoom);
	const halfW = containerWidth / 2;
	const halfH = MAP_HEIGHT / 2;
	const maxTile = Math.pow(2, view.zoom);

	const minTileX = Math.floor((centerWorld.x - halfW) / TILE_SIZE);
	const maxTileX = Math.floor((centerWorld.x + halfW) / TILE_SIZE);
	const minTileY = Math.max(0, Math.floor((centerWorld.y - halfH) / TILE_SIZE));
	const maxTileY = Math.min(
		maxTile - 1,
		Math.floor((centerWorld.y + halfH) / TILE_SIZE),
	);

	const tiles: Array<{ key: string; url: string; left: number; top: number }> = [];
	for (let tx = minTileX; tx <= maxTileX; tx++) {
		const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
		for (let ty = minTileY; ty <= maxTileY; ty++) {
			tiles.push({
				key: `${view.zoom}/${tx}/${ty}`,
				url: `https://tile.openstreetmap.org/${view.zoom}/${wrappedX}/${ty}.png`,
				left: tx * TILE_SIZE - (centerWorld.x - halfW),
				top: ty * TILE_SIZE - (centerWorld.y - halfH),
			});
		}
	}

	const projectedPins = valid.map((loc) => {
		const pt = project(loc.lat, loc.lng, view.zoom);
		return {
			loc,
			leftPct: ((pt.x - (centerWorld.x - halfW)) / containerWidth) * 100,
			topPx: pt.y - (centerWorld.y - halfH),
		};
	});

	const activeLoc = valid[selectedIdx] ?? valid[0]!;
	const osmUrl = `https://www.openstreetmap.org/?mlat=${activeLoc.lat}&mlon=${activeLoc.lng}#map=${view.zoom}/${activeLoc.lat}/${activeLoc.lng}`;
	const routeUrl =
		valid.length >= 2
			? `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${valid
					.map((l) => `${l.lat},${l.lng}`)
					.join(";")}`
			: osmUrl;

	const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
		e.currentTarget.setPointerCapture(e.pointerId);
		dragRef.current = { x: e.clientX, y: e.clientY, lat: view.lat, lng: view.lng };
	};

	const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
		if (!dragRef.current) return;
		const dx = e.clientX - dragRef.current.x;
		const dy = e.clientY - dragRef.current.y;
		const startWorld = project(dragRef.current.lat, dragRef.current.lng, view.zoom);
		const next = unproject(startWorld.x - dx, startWorld.y - dy, view.zoom);
		setView((prev) => ({
			...prev,
			lat: Math.max(-85, Math.min(85, next.lat)),
			lng: next.lng,
		}));
	};

	const handlePointerUp = () => {
		dragRef.current = null;
	};

	const polylinePoints = projectedPins
		.map((p) => `${(p.leftPct / 100) * containerWidth},${p.topPx}`)
		.join(" ");

	return (
		<div
			className={cn(
				"my-2.5 min-w-0 max-w-full overflow-hidden rounded-xl border border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-300/20 dark:bg-emerald-300/[0.04]",
				className,
			)}
		>
			<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-3 py-2 text-xs">
				<div className="flex min-w-0 items-center gap-2">
					<MapPin className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-300" />
					<span className="truncate font-semibold text-foreground">
						{title ?? "Interactive Map"}
					</span>
					<span className="rounded-full bg-emerald-100/90 px-2 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-300/15 dark:text-emerald-200">
						{valid.length} stop{valid.length === 1 ? "" : "s"}
					</span>
				</div>
				<div className="flex shrink-0 items-center gap-1.5">
					<a
						href={routeUrl}
						target="_blank"
						rel="noopener noreferrer"
						className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/60 px-2 py-1 text-[11px] font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
					>
						{valid.length >= 2 && route ? (
							<>
								<Navigation className="size-3" />
								<span>Route</span>
							</>
						) : (
							<>
								<ExternalLink className="size-3" />
								<span>OpenStreetMap</span>
							</>
						)}
					</a>
				</div>
			</div>

			{/* Interactive pan/zoom viewport */}
			<div
				className="relative w-full cursor-grab select-none overflow-hidden bg-slate-100 active:cursor-grabbing dark:bg-slate-900"
				style={{ height: MAP_HEIGHT }}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerUp}
				onPointerCancel={handlePointerUp}
			>
				{!tileError ? (
					tiles.map((t) => (
						// eslint-disable-next-line @next/next/no-img-element
						<img
							key={t.key}
							src={t.url}
							alt=""
							draggable={false}
							onError={() => setTileError(true)}
							className="pointer-events-none absolute max-w-none dark:brightness-[0.82] dark:contrast-[1.06]"
							style={{
								left: `${(t.left / containerWidth) * 100}%`,
								top: t.top,
								width: `${(TILE_SIZE / containerWidth) * 100}%`,
								height: TILE_SIZE,
							}}
						/>
					))
				) : (
					<div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(148,163,184,0.3)_1px,transparent_0)] [background-size:24px_24px]" />
				)}

				{route && projectedPins.length >= 2 ? (
					<svg
						viewBox={`0 0 ${containerWidth} ${MAP_HEIGHT}`}
						preserveAspectRatio="none"
						className="pointer-events-none absolute inset-0 h-full w-full"
					>
						<polyline
							points={polylinePoints}
							fill="none"
							stroke="#10b981"
							strokeWidth="3"
							strokeDasharray="6 4"
							strokeLinecap="round"
							strokeLinejoin="round"
						/>
					</svg>
				) : null}

				{projectedPins.map((p, idx) => {
					const active = idx === selectedIdx;
					return (
						<button
							key={`${p.loc.name}-${idx}`}
							type="button"
							title={p.loc.name}
							aria-label={`Select ${p.loc.name}`}
							onClick={(e) => {
								e.stopPropagation();
								setSelectedIdx(idx);
								setView((prev) => ({ ...prev, lat: p.loc.lat, lng: p.loc.lng }));
							}}
							className={cn(
								"absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold shadow-md transition-transform",
								PIN_TONES[idx % PIN_TONES.length],
								active && "z-10 scale-125 ring-2 ring-emerald-500/60",
							)}
							style={{ left: `${p.leftPct}%`, top: p.topPx }}
						>
							{idx + 1}
						</button>
					);
				})}

				{/* Zoom controls */}
				<div className="absolute bottom-2.5 right-2.5 z-20 flex flex-col gap-1">
					<button
						type="button"
						aria-label="Zoom in"
						onClick={(e) => {
							e.stopPropagation();
							setView((v) => ({ ...v, zoom: Math.min(18, v.zoom + 1) }));
						}}
						className="inline-flex size-7 items-center justify-center rounded-lg border border-border/80 bg-background/90 text-foreground shadow-sm hover:bg-background"
					>
						<Plus className="size-3.5" />
					</button>
					<button
						type="button"
						aria-label="Zoom out"
						onClick={(e) => {
							e.stopPropagation();
							setView((v) => ({ ...v, zoom: Math.max(2, v.zoom - 1) }));
						}}
						className="inline-flex size-7 items-center justify-center rounded-lg border border-border/80 bg-background/90 text-foreground shadow-sm hover:bg-background"
					>
						<Minus className="size-3.5" />
					</button>
					<button
						type="button"
						aria-label="Reset map view"
						onClick={(e) => {
							e.stopPropagation();
							setView(initial);
						}}
						className="inline-flex size-7 items-center justify-center rounded-lg border border-border/80 bg-background/90 text-foreground shadow-sm hover:bg-background"
					>
						<RotateCcw className="size-3" />
					</button>
				</div>

				<div className="pointer-events-none absolute bottom-1.5 left-2 rounded bg-background/80 px-1.5 py-0.5 text-[9px] text-muted-foreground">
					© OpenStreetMap contributors
				</div>
			</div>

			{/* Ordered stop cards */}
			<div className="grid grid-cols-1 gap-1.5 p-2.5 sm:grid-cols-2">
				{valid.map((loc, idx) => {
					const active = idx === selectedIdx;
					return (
						<button
							key={`${loc.name}-${idx}`}
							type="button"
							onClick={() => {
								setSelectedIdx(idx);
								setView((prev) => ({ ...prev, lat: loc.lat, lng: loc.lng }));
							}}
							className={cn(
								"flex min-w-0 items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors",
								active
									? "border-emerald-400/50 bg-emerald-100/60 dark:bg-emerald-300/10"
									: "border-border/60 bg-background/50 hover:bg-[var(--sidebar-hover)]",
							)}
						>
							<span
								className={cn(
									"mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
									PIN_TONES[idx % PIN_TONES.length],
								)}
							>
								{idx + 1}
							</span>
							<div className="min-w-0 flex-1">
								<div className="flex flex-wrap items-baseline justify-between gap-1">
									<span className="break-words text-xs font-semibold text-foreground">
										{loc.name}
									</span>
									{loc.time ? (
										<span className="text-[10px] text-muted-foreground tabular-nums">
											{loc.time}
										</span>
									) : null}
								</div>
								{loc.note ? (
									<p className="mt-0.5 break-words text-[11px] leading-snug text-muted-foreground">
										{loc.note}
									</p>
								) : null}
							</div>
						</button>
					);
				})}
			</div>
		</div>
	);
}
