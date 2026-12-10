import { defineConfig } from "drizzle-kit";

export default defineConfig({
	dialect: "postgresql",
	schema: "lib/server/db/schema.ts",
	out: "./drizzle",
	// Migrations connect directly (unpooled); app runtime uses the pooled URL.
	// Empty fallback keeps `drizzle-kit generate` usable without env set.
	dbCredentials: {
		url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "",
	},
});
