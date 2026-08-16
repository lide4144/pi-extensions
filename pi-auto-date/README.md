# pi-auto-date

A [Pi coding agent](https://pi.dev) extension that **automatically injects the current date and year** into the system prompt on every startup.

## Why

LLMs don't inherently know today's date. Without this extension, asking "what's today's date?" or "plan a schedule for next week" produces unreliable answers. This extension ensures the model always has accurate temporal context.

## How it works

Hooks into `before_agent_start` to append a `## Current Date` section to the system prompt:

```
## Current Date
Today is 2026-01-15 (Year 2026). Use this when you need to reference dates, plan schedules, or perform date-sensitive operations.
```

The date is computed fresh on every turn, so it's always correct regardless of session length.

## Installation

```bash
# via npm (if published)
pi install npm:@lide4144/pi-auto-date

# or via git
pi install git:github.com/lide4144/pi-auto-date

# or manually — copy extensions/auto-date.ts to ~/.pi/agent/extensions/
cp extensions/auto-date.ts ~/.pi/agent/extensions/
```

## Usage

No configuration needed. Once installed, restart pi (or `/reload`) and the extension is active.

## Customization

Edit `~/.pi/agent/extensions/auto-date.ts` (or the copy in your package install location) to change the date format or prompt text. Then run `/reload` to apply changes.

## License

MIT
