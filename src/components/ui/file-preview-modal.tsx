"use client";

import { useEffect, useState } from "react";
import {
	Check,
	Copy,
	Download,
	FileCode2,
	FileSpreadsheet,
	FileText,
	Image as ImageIcon,
	Presentation,
	Trash2,
	X,
} from "lucide-react";

import { CanvasIcon } from "@/components/icons/chatgpt-icons";
import { getDesktopApi } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/ui-store";

export function formatBytes(bytes?: number): string {
	if (!bytes || bytes <= 0) return "";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileTypeMeta(name: string, mimeType?: string, kind?: string) {
	const lower = name.toLowerCase();
	if (kind === "image" || mimeType?.startsWith("image/") || /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(lower)) {
		return {
			badge: "IMG",
			bg: "bg-purple-500/15 text-purple-400 border-purple-500/30",
			Icon: ImageIcon,
		};
	}
	if (lower.endsWith(".pdf") || mimeType === "application/pdf") {
		return {
			badge: "PDF",
			bg: "bg-rose-500/15 text-rose-400 border-rose-500/30",
			Icon: FileText,
		};
	}
	if (lower.endsWith(".docx") || lower.endsWith(".doc") || mimeType?.includes("wordprocessingml")) {
		return {
			badge: "DOC",
			bg: "bg-blue-500/15 text-blue-400 border-blue-500/30",
			Icon: FileText,
		};
	}
	if (lower.endsWith(".xlsx") || lower.endsWith(".csv") || lower.endsWith(".tsv") || mimeType?.includes("spreadsheet")) {
		return {
			badge: lower.endsWith(".csv") ? "CSV" : "XLS",
			bg: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
			Icon: FileSpreadsheet,
		};
	}
	if (lower.endsWith(".pptx") || mimeType?.includes("presentation")) {
		return {
			badge: "PPT",
			bg: "bg-amber-500/15 text-amber-400 border-amber-500/30",
			Icon: Presentation,
		};
	}
	if (/\.(ts|tsx|js|jsx|py|rs|go|java|c|cpp|h|css|html|json|sql|sh|ps1)$/i.test(lower)) {
		return {
			badge: lower.split(".").pop()?.toUpperCase().slice(0, 4) || "CODE",
			bg: "bg-sky-500/15 text-sky-400 border-sky-500/30",
			Icon: FileCode2,
		};
	}
	return {
		badge: lower.split(".").pop()?.toUpperCase().slice(0, 4) || "FILE",
		bg: "bg-muted text-muted-foreground border-border",
		Icon: FileText,
	};
}

export interface AttachmentChipProps {
	name: string;
	mimeType?: string;
	sizeBytes?: number;
	kind?: string;
	previewUrl?: string;
	onClick?: () => void;
	onRemove?: () => void;
	className?: string;
}

export function AttachmentChip({
	name,
	mimeType,
	sizeBytes,
	kind,
	previewUrl,
	onClick,
	onRemove,
	className,
}: AttachmentChipProps) {
	const meta = getFileTypeMeta(name, mimeType, kind);
	const Icon = meta.Icon;
	const sizeLabel = formatBytes(sizeBytes);

	return (
		<div
			className={cn(
				"group relative inline-flex max-w-[260px] items-center gap-2.5 rounded-2xl border border-border bg-[var(--surface-bubble)]/90 px-3 py-2 text-left transition-colors hover:border-foreground/30 hover:bg-[var(--sidebar-hover)]",
				className,
			)}
		>
			<button
				type="button"
				onClick={onClick}
				title={`Preview ${name}`}
				className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
			>
				{meta.badge === "IMG" && previewUrl ? (
					// eslint-disable-next-line @next/next/no-img-element
					<img
						src={previewUrl}
						alt={name}
						className="size-9 shrink-0 rounded-lg border border-border/60 object-cover"
					/>
				) : (
					<div
						className={cn(
							"flex size-9 shrink-0 items-center justify-center rounded-xl border",
							meta.bg,
						)}
					>
						<Icon className="size-4" />
					</div>
				)}
				<div className="min-w-0 flex-1">
					<p className="truncate text-[13px] font-medium text-foreground">
						{name}
					</p>
					<p className="text-[11px] text-muted-foreground">
						{meta.badge}
						{sizeLabel ? ` · ${sizeLabel}` : ""}
					</p>
				</div>
			</button>
			{onRemove ? (
				<button
					type="button"
					aria-label={`Remove ${name}`}
					onClick={(e) => {
						e.stopPropagation();
						onRemove();
					}}
					className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
				>
					<X className="size-3" />
				</button>
			) : null}
		</div>
	);
}

export function FilePreviewModal() {
	const filePreview = useUiStore((s) => s.filePreview);
	const closeFilePreview = useUiStore((s) => s.closeFilePreview);
	const openCanvas = useUiStore((s) => s.openCanvas);

	const [loadedText, setLoadedText] = useState<string>("");
	const [loadedImageUrl, setLoadedImageUrl] = useState<string | undefined>(
		undefined,
	);
	const [loading, setLoading] = useState(false);
	const [copied, setCopied] = useState(false);
	const [deleting, setDeleting] = useState(false);

	useEffect(() => {
		if (!filePreview) return;
		setLoadedText(filePreview.text ?? "");
		setLoadedImageUrl(filePreview.imageUrl);
		const needsFetch =
			(!filePreview.text && !filePreview.imageUrl) &&
			Boolean(filePreview.fileId || filePreview.localPath);
		if (!needsFetch) return;

		let cancelled = false;
		setLoading(true);
		getDesktopApi()
			.readFilePreview({
				fileId: filePreview.fileId,
				localPath: filePreview.localPath,
				mimeType: filePreview.mimeType,
			})
			.then((res) => {
				if (cancelled) return;
				if (res.text) setLoadedText(res.text);
				if (res.imageDataUrl) setLoadedImageUrl(res.imageDataUrl);
			})
			.catch(() => {})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});

		return () => {
			cancelled = true;
		};
	}, [filePreview]);

	useEffect(() => {
		if (!filePreview) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") closeFilePreview();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [filePreview, closeFilePreview]);

	if (!filePreview) return null;

	const meta = getFileTypeMeta(
		filePreview.name,
		filePreview.mimeType,
		filePreview.kind,
	);
	const Icon = meta.Icon;
	const displayText = loadedText.trim();
	const sizeLabel = formatBytes(filePreview.sizeBytes);

	const handleCopy = async () => {
		if (!displayText) return;
		try {
			await navigator.clipboard.writeText(displayText);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1500);
		} catch {
			// ignore
		}
	};

	const handleSaveCopy = () => {
		if (!displayText) return;
		void getDesktopApi().saveFile(`${filePreview.name}.txt`, displayText);
	};

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-label={`Preview ${filePreview.name}`}
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
			onClick={closeFilePreview}
		>
			<div
				className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] shadow-2xl"
				onClick={(e) => e.stopPropagation()}
			>
				{/* Header */}
				<div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
					<div className="flex min-w-0 items-center gap-3">
						<div
							className={cn(
								"flex size-9 shrink-0 items-center justify-center rounded-xl border",
								meta.bg,
							)}
						>
							<Icon className="size-4" />
						</div>
						<div className="min-w-0">
							<h2 className="truncate text-sm font-semibold text-foreground">
								{filePreview.name}
							</h2>
							<p className="text-xs text-muted-foreground">
								{meta.badge}
								{sizeLabel ? ` · ${sizeLabel}` : ""}
								{displayText
									? ` · ${displayText.length.toLocaleString()} chars`
									: ""}
							</p>
						</div>
					</div>
					<button
						type="button"
						aria-label="Close preview"
						onClick={closeFilePreview}
						className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground"
					>
						<X className="size-4" />
					</button>
				</div>

				{/* Body */}
				<div className="min-h-0 flex-1 overflow-y-auto p-5">
					{loading ? (
						<p className="py-12 text-center text-sm text-muted-foreground">
							Loading document preview…
						</p>
					) : loadedImageUrl ? (
						<div className="flex items-center justify-center rounded-xl bg-black/20 p-3">
							{/* eslint-disable-next-line @next/next/no-img-element */}
							<img
								src={loadedImageUrl}
								alt={filePreview.name}
								className="max-h-[60vh] max-w-full rounded-lg object-contain"
							/>
						</div>
					) : displayText ? (
						<pre className="whitespace-pre-wrap break-words rounded-xl border border-border bg-muted/30 p-4 font-mono text-[12.5px] leading-6 text-foreground">
							{displayText}
						</pre>
					) : (
						<p className="py-12 text-center text-sm text-muted-foreground">
							No readable text preview is available for this file format.
						</p>
					)}
				</div>

				{/* Footer Actions */}
				<div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3">
					<div>
						{filePreview.onDelete ? (
							<button
								type="button"
								disabled={deleting}
								onClick={async () => {
									setDeleting(true);
									try {
										await filePreview.onDelete?.();
										closeFilePreview();
									} finally {
										setDeleting(false);
									}
								}}
								className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/20 disabled:opacity-50"
							>
								<Trash2 className="size-3.5" />
								Remove from project
							</button>
						) : null}
					</div>
					<div className="flex items-center gap-2">
						{displayText ? (
							<>
								<button
									type="button"
									onClick={() => {
										openCanvas({
											title: filePreview.name,
											language: "markdown",
											content: displayText,
											viewMode: "edit",
										});
										closeFilePreview();
									}}
									className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
								>
									<CanvasIcon className="size-3.5" />
									Open in Canvas
								</button>
								<button
									type="button"
									onClick={handleSaveCopy}
									className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
								>
									<Download className="size-3.5" />
									Save .txt
								</button>
								<button
									type="button"
									onClick={() => void handleCopy()}
									className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background"
								>
									{copied ? (
										<Check className="size-3.5" />
									) : (
										<Copy className="size-3.5" />
									)}
									{copied ? "Copied" : "Copy text"}
								</button>
							</>
						) : null}
					</div>
				</div>
			</div>
		</div>
	);
}
