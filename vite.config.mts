import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	base: "./",
	plugins: [react()],
	resolve: {
		alias: {
			"@": resolve(process.cwd(), "src"),
		},
	},
	build: {
		outDir: "dist",
		emptyOutDir: true,
		rolldownOptions: {
			output: {
				codeSplitting: {
					groups: [
						{
							name: "vendor-react",
							test: /node_modules[\\/](react|react-dom|react-is|scheduler)[\\/]/,
							priority: 40,
						},
						{
							name: "vendor-openui",
							test: /node_modules[\\/]@openuidev[\\/]/,
							priority: 30,
						},
						{
							name: "vendor-charts",
							test: /node_modules[\\/](recharts|victory-vendor)[\\/]/,
							priority: 25,
						},
						{
							name: "vendor-katex",
							test: /node_modules[\\/](katex|rehype-katex|remark-math)[\\/]/,
							priority: 25,
						},
						{
							name: "vendor-markdown",
							test: /node_modules[\\/](react-markdown|remark-|rehype-|micromark|mdast|hast|unist|unified)[\\/]/,
							priority: 20,
						},
						{
							name: "vendor-motion",
							test: /node_modules[\\/](framer-motion|motion-)[\\/]/,
							priority: 20,
						},
						{
							name: "vendor-radix",
							test: /node_modules[\\/]@radix-ui[\\/]/,
							priority: 20,
						},
					],
				},
			},
		},
	},
});
