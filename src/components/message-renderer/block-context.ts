import { createContext, useContext } from "react";

export interface BlockRuntimeContextValue {
	conversationId?: string;
	isStreaming?: boolean;
}

export const BlockRuntimeContext = createContext<BlockRuntimeContextValue>({});

export function useBlockRuntime(): BlockRuntimeContextValue {
	return useContext(BlockRuntimeContext);
}
