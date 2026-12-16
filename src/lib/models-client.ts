import { getDesktopApi, type ModelsResponse, type ProviderInfo } from "./desktop";

export type { ModelsResponse, ProviderInfo };

export async function fetchModels(refresh = false): Promise<ModelsResponse> {
	return getDesktopApi().listModels(refresh);
}
