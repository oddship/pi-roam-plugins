import type { Command } from "./protocol.ts";

// No display selector, shortcut chords, clipboard, tab metadata or navigation.
export function xInput(command: Command) {
	const { action } = command;
	switch (action) {
		case "state":
			return [action];
		case "type":
			if (/^[ -~]{1,256}$/.test(command.text)) return [action, command.text];
			break;
		case "key":
			if (
				/^(Enter|Backspace|Tab|Escape|Arrow(Left|Right|Up|Down)|Delete|Home|End|PageUp|PageDown)$/.test(command.key)
			)
				return [action, command.key];
			break;
		case "mouse":
		case "scroll": {
			const { x, y } = command;
			if (
				x === undefined ||
				y === undefined ||
				!Number.isInteger(x) ||
				!Number.isInteger(y) ||
				x < 0 ||
				x >= 1480 ||
				y < 0 ||
				y >= 1100
			)
				break;
			if (action === "mouse") {
				if (
					(!command.button || command.button === "left") &&
					["down", "up", "move", "click"].includes(command.event)
				)
					return [action, x, y, command.event];
			} else if (Number.isFinite(command.dx) && Number.isFinite(command.dy)) {
				const bound = (n: number) => Math.max(-1200, Math.min(n, 1200));
				return [action, x, y, bound(command.dx), bound(command.dy)];
			}
			break;
		}
	}
	return undefined;
}
