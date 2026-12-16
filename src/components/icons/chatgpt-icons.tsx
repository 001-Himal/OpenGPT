import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

/** Crisp 6-petal OpenAI / ChatGPT-style swirl logo. */
export function ChatGPTLogo({ className = "size-6", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="currentColor"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" />
		</svg>
	);
}

/** ChatGPT sidebar toggle icon (rounded rect with left pane divider). */
export function SidebarToggleIcon({ className = "size-[18px]", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<rect x="3" y="4" width="18" height="16" rx="3" />
			<line x1="9" y1="4" x2="9" y2="20" />
		</svg>
	);
}

/** ChatGPT New Chat icon (open square with diagonal pen). */
export function NewChatIcon({ className = "size-[18px]", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" />
			<path d="M18.375 3.625a1.5 1.5 0 1 1 2.121 2.121L12.5 13.75l-3 .75.75-3 8.125-7.875Z" />
		</svg>
	);
}

/** Search chats magnifying glass. */
export function SearchIcon({ className = "size-[18px]", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<circle cx="11" cy="11" r="7" />
			<path d="m20 20-3.5-3.5" />
		</svg>
	);
}

/** ChatGPT Images nav icon (rounded photo frame). */
export function ImagesIcon({ className = "size-[18px]", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<rect x="3" y="4" width="18" height="16" rx="3" />
			<circle cx="8.5" cy="9.5" r="1.5" />
			<path d="m21 16-5-5-4.5 4.5-2.5-2.5L4 18" />
		</svg>
	);
}

/** ChatGPT Library nav icon (three vertical books / items). */
export function LibraryIcon({ className = "size-[18px]", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<path d="M5 5v14" />
			<path d="M9.5 5v14" />
			<path d="m14 5.5 4.5 13" />
			<path d="M3 19h18" />
		</svg>
	);
}

/** ChatGPT Plugins / Tools nav icon (orbit / ring). */
export function PluginsIcon({ className = "size-[18px]", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<circle cx="12" cy="12" r="8.5" />
			<circle cx="12" cy="12" r="3" />
			<path d="M12 3.5V9" />
			<path d="M19.36 16.25 14.6 13.5" />
			<path d="M4.64 16.25 9.4 13.5" />
		</svg>
	);
}

/** ChatGPT More 2x2 grid icon. */
export function MoreGridIcon({ className = "size-[18px]", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
			<rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
			<rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
			<rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
		</svg>
	);
}

/** Voice Mode 5-bar waveform icon (blue circle button in screenshot). */
export function VoiceWaveIcon({ className = "size-[18px]", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="currentColor"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<rect x="3" y="9.5" width="2.4" height="5" rx="1.2" />
			<rect x="7" y="6.5" width="2.4" height="11" rx="1.2" />
			<rect x="11" y="4" width="2.4" height="16" rx="1.2" />
			<rect x="15" y="7" width="2.4" height="10" rx="1.2" />
			<rect x="19" y="9.5" width="2.4" height="5" rx="1.2" />
		</svg>
	);
}

/** Think / Reasoning bulb icon (matches "Think" pill in screenshot). */
export function ThinkIcon({ className = "size-4", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<path d="M9 18h6" />
			<path d="M10 21h4" />
			<path d="M12 3a6 6 0 0 0-3.9 10.56c.62.53 1.15 1.35 1.32 2.44h5.16c.17-1.09.7-1.91 1.32-2.44A6 6 0 0 0 12 3Z" />
		</svg>
	);
}

/** Share / Export icon (tray + upward arrow, matches top-right & action bar). */
export function ShareUpIcon({ className = "size-4", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" />
			<path d="M12 4v11" />
			<path d="m7.5 8.5 4.5-4.5 4.5 4.5" />
		</svg>
	);
}

/** Temporary Chat dashed speech bubble icon. */
export function TemporaryChatIcon({ className = "size-[18px]", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<path
				d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z"
				strokeDasharray="3.2 2.8"
			/>
		</svg>
	);
}

/** Gift icon (matches "Free offer" & "Claim offer" in screenshot). */
export function GiftOfferIcon({ className = "size-4", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<rect x="3" y="8" width="18" height="4" rx="1" />
			<path d="M12 8v13" />
			<path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
			<path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
		</svg>
	);
}

/** Branch in new chat icon. */
export function BranchIcon({ className = "size-4", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<circle cx="6" cy="6" r="2.5" />
			<circle cx="6" cy="18" r="2.5" />
			<circle cx="18" cy="8" r="2.5" />
			<path d="M6 8.5v7" />
			<path d="M18 10.5c0 4.5-6 4-12 5" />
		</svg>
	);
}

/** Canvas document-edit icon. */
export function CanvasIcon({ className = "size-4", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<rect x="3" y="4" width="18" height="16" rx="2.5" />
			<path d="M12 4v16" />
			<path d="M15.5 9h2.5" />
			<path d="M15.5 13h2.5" />
		</svg>
	);
}

/** Two-line ChatGPT mobile menu icon (left of mobile header). */
export function MobileMenuIcon({ className = "size-5", ...props }: IconProps) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.9"
			strokeLinecap="round"
			aria-hidden="true"
			className={className}
			{...props}
		>
			<line x1="4" y1="8.5" x2="20" y2="8.5" />
			<line x1="4" y1="15.5" x2="14" y2="15.5" />
		</svg>
	);
}
