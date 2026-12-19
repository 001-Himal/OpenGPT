"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, ImageOff, X } from "lucide-react";

import { cn } from "@/lib/utils";

export interface WebImageItem {
	url: string;
	thumbUrl?: string;
	title?: string;
	sourceUrl?: string;
	sourceDomain?: string;
	author?: string;
	license?: string;
	isGenerated?: boolean;
}

export interface ImageGalleryBlockProps {
	title?: string;
	images: WebImageItem[];
	className?: string;
}

function isSafeHttpUrl(url?: string): boolean {
	return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

function domainOf(url?: string, fallback?: string): string {
	if (fallback && fallback.trim()) return fallback.trim();
	if (!url) return "web";
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return "web";
	}
}

/**
 * Web reference image gallery with deduplication, source attribution,
 * explicit Web Reference vs AI-Generated labeling, and a keyboard-accessible lightbox.
 */
export function ImageGalleryBlock({
	title,
	images,
	className,
}: ImageGalleryBlockProps) {
	const [broken, setBroken] = useState<Record<string, boolean>>({});
	const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

	const validImages = useMemo(() => {
		const seen = new Set<string>();
		const out: WebImageItem[] = [];
		for (const img of images ?? []) {
			if (!img || !isSafeHttpUrl(img.url)) continue;
			const key = img.url.trim().toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			out.push(img);
			if (out.length >= 8) break;
		}
		return out;
	}, [images]);

	const visible = validImages.filter((img) => !broken[img.url]);

	useEffect(() => {
		if (lightboxIdx === null) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") setLightboxIdx(null);
			else if (e.key === "ArrowRight") {
				setLightboxIdx((i) => (i === null ? null : (i + 1) % Math.max(1, visible.length)));
			} else if (e.key === "ArrowLeft") {
				setLightboxIdx((i) =>
					i === null ? null : (i - 1 + Math.max(1, visible.length)) % Math.max(1, visible.length),
				);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [lightboxIdx, visible.length]);

	if (validImages.length === 0) return null;

	const activeImage =
		lightboxIdx !== null && visible[lightboxIdx] ? visible[lightboxIdx]! : null;

	const gridCols =
		visible.length <= 1
			? "grid-cols-1"
			: visible.length === 2
				? "grid-cols-1 sm:grid-cols-2"
				: "grid-cols-2 sm:grid-cols-3";

	return (
		<div className={cn("my-2.5 min-w-0 max-w-full space-y-2", className)}>
			{title ? (
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h4 className="text-[13px] font-semibold text-foreground">{title}</h4>
					<span className="rounded-full bg-sky-100/90 px-2 py-0.5 text-[10px] font-medium text-sky-800 dark:bg-sky-300/15 dark:text-sky-200">
						Web references
					</span>
				</div>
			) : null}

			{visible.length === 0 ? (
				<div className="flex items-center gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
					<ImageOff className="size-4 shrink-0" />
					<span>Reference images could not be loaded offline.</span>
				</div>
			) : (
				<div className={cn("grid gap-2", gridCols)}>
					{visible.map((img, idx) => {
						const src = isSafeHttpUrl(img.thumbUrl) ? img.thumbUrl! : img.url;
						const host = domainOf(img.sourceUrl ?? img.url, img.sourceDomain);
						const safeSource = isSafeHttpUrl(img.sourceUrl) ? img.sourceUrl! : img.url;
						return (
							<figure
								key={img.url}
								className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-border/70 bg-muted/20"
							>
								<button
									type="button"
									onClick={() => setLightboxIdx(idx)}
									className="relative aspect-[4/3] w-full overflow-hidden bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
									aria-label={`Open image ${img.title ?? idx + 1}`}
								>
									{/* eslint-disable-next-line @next/next/no-img-element */}
									<img
										src={src}
										alt={img.title ?? "Web reference image"}
										loading="lazy"
										referrerPolicy="no-referrer"
										onError={() =>
											setBroken((prev) => ({ ...prev, [img.url]: true }))
										}
										className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
									/>
									<span className="absolute left-1.5 top-1.5 rounded-full bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-white backdrop-blur-xs">
										{img.isGenerated ? "AI generated" : "Web ref"}
									</span>
								</button>
								<figcaption className="flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5">
									{img.title ? (
										<span className="truncate text-[11.5px] font-medium text-foreground">
											{img.title}
										</span>
									) : null}
									<div className="flex min-w-0 items-center justify-between gap-1.5 text-[10px] text-muted-foreground">
										<span className="truncate">
											{host}
											{img.license ? ` · ${img.license}` : ""}
										</span>
										<a
											href={safeSource}
											target="_blank"
											rel="noopener noreferrer"
											aria-label={`Open source on ${host}`}
											className="inline-flex shrink-0 items-center gap-0.5 text-sky-600 hover:underline dark:text-sky-300"
										>
											<ExternalLink className="size-3" />
										</a>
									</div>
								</figcaption>
							</figure>
						);
					})}
				</div>
			)}

			{activeImage && lightboxIdx !== null ? (
				<div
					role="dialog"
					aria-modal="true"
					aria-label={activeImage.title ?? "Image preview"}
					className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
					onClick={() => setLightboxIdx(null)}
				>
					<div
						className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-zinc-950 text-zinc-100 shadow-2xl"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
							<div className="min-w-0">
								<p className="truncate text-sm font-medium">
									{activeImage.title ?? "Web reference image"}
								</p>
								<p className="truncate text-[11px] text-zinc-400">
									{activeImage.isGenerated ? "AI-generated visual" : "Retrieved web reference"}
									{activeImage.author ? ` · ${activeImage.author}` : ""}
									{activeImage.license ? ` · ${activeImage.license}` : ""}
								</p>
							</div>
							<div className="flex shrink-0 items-center gap-1.5">
								<a
									href={
										isSafeHttpUrl(activeImage.sourceUrl)
											? activeImage.sourceUrl!
											: activeImage.url
									}
									target="_blank"
									rel="noopener noreferrer"
									className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-xs hover:bg-white/10"
								>
									Source
									<ExternalLink className="size-3" />
								</a>
								<button
									type="button"
									aria-label="Close lightbox"
									onClick={() => setLightboxIdx(null)}
									className="inline-flex size-8 items-center justify-center rounded-lg hover:bg-white/10"
								>
									<X className="size-4" />
								</button>
							</div>
						</div>
						<div className="relative flex min-h-0 flex-1 items-center justify-center bg-black/50 p-4">
							{/* eslint-disable-next-line @next/next/no-img-element */}
							<img
								src={activeImage.url}
								alt={activeImage.title ?? "Preview"}
								referrerPolicy="no-referrer"
								className="max-h-[72vh] max-w-full rounded-lg object-contain"
							/>
							{visible.length > 1 ? (
								<>
									<button
										type="button"
										aria-label="Previous image"
										onClick={() =>
											setLightboxIdx((lightboxIdx - 1 + visible.length) % visible.length)
										}
										className="absolute left-3 inline-flex size-9 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
									>
										<ChevronLeft className="size-5" />
									</button>
									<button
										type="button"
										aria-label="Next image"
										onClick={() => setLightboxIdx((lightboxIdx + 1) % visible.length)}
										className="absolute right-3 inline-flex size-9 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
									>
										<ChevronRight className="size-5" />
									</button>
								</>
							) : null}
						</div>
					</div>
				</div>
			) : null}
		</div>
	);
}
