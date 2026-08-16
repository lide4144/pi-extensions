/**
 * Auto-inject current date into system prompt on every pi startup.
 *
 * Hook into before_agent_start to append the current date/year to the
 * system prompt, so the LLM always knows today's date.
 *
 * Installation:
 *   pi install npm:@lide4144/pi-auto-date
 *   # or clone and: pi install git:github.com/lide4144/pi-auto-date
 *
 * No configuration needed — the extension auto-loads on startup.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	pi.on("before_agent_start", async (event) => {
		const now = new Date();

		// ISO date string, e.g. "2026-01-15"
		const dateStr = now.toISOString().split("T")[0];
		const year = now.getFullYear();

		return {
			// Append current date info to the system prompt
			systemPrompt: `${event.systemPrompt}

## Current Date
Today is ${dateStr} (Year ${year}). Use this when you need to reference dates, plan schedules, or perform date-sensitive operations.`,
		};
	});
}
