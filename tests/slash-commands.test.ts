import { describe, expect, it } from "vitest";
import { matchSlashCommands } from "../src/lib/slash-commands";

describe("slash-commands", () => {
	it("returns all commands for lone /", () => {
		const res = matchSlashCommands("/");
		expect(res.length).toBeGreaterThanOrEqual(10);
	});

	it("filters commands by prefix, label, or description", () => {
		const quiz = matchSlashCommands("/quiz");
		expect(quiz.some((c) => c.command === "/quiz")).toBe(true);

		const think = matchSlashCommands("/th");
		expect(think.some((c) => c.command === "/think")).toBe(true);
	});

	it("returns empty once whitespace is typed or when not starting with /", () => {
		expect(matchSlashCommands("hello")).toEqual([]);
		expect(matchSlashCommands("/quiz about dns")).toEqual([]);
	});
});
