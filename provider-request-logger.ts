/**
 * Provider Request/Response Logger Extension for pi
 *
 * Logs exactly what pi sends to the model provider and exactly what it
 * receives back. Output is written to a timestamped log file.
 *
 * Installation:
 *   mkdir -p ~/.pi/agent/extensions
 *   cp provider-request-logger.ts ~/.pi/agent/extensions/
 *
 * Or run temporarily:
 *   pi -e ./provider-request-logger.ts
 *
 * Configuration (optional environment variables):
 *   PI_REQUEST_LOG          - Path to log file (default: ./.pi/provider-request-logs/YYYY-MM-DD_HH-mm-ss.jsonl)
 *   PI_REQUEST_LOG_PRETTY   - If set, write pretty-printed JSON instead of JSONL
 *   PI_REQUEST_LOG_STREAM   - If set, also log every streaming chunk (very verbose)
 */

import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

interface LogEntry {
	timestamp: string;
	type: string;
	turnIndex?: number;
	[data: string]: unknown;
}

function getLogFilePath(): string {
	if (process.env.PI_REQUEST_LOG) {
		return process.env.PI_REQUEST_LOG;
	}

	const now = new Date();
	const stamp = now.toISOString().replace(/[:T]/g, "-").slice(0, 19);
	return join(process.cwd(), ".pi", "provider-request-logs", `${stamp}.jsonl`);
}

function ensureDir(filePath: string): void {
	const dir = dirname(filePath);
	if (!existsSync(dir)) {
		mkdirSync(dir, { recursive: true });
	}
}

function writeLog(filePath: string, entry: LogEntry): void {
	ensureDir(filePath);
	const pretty = process.env.PI_REQUEST_LOG_PRETTY;
	const line = pretty
		? JSON.stringify(entry, null, 2) + "\n"
		: JSON.stringify(entry) + "\n";
	appendFileSync(filePath, line, "utf8");
}

function now(): string {
	return new Date().toISOString();
}

export default function (pi: ExtensionAPI) {
	const logFile = getLogFilePath();
	let currentTurnIndex = -1;
	const logStream = !!process.env.PI_REQUEST_LOG_STREAM;

	// Log what pi sends to the provider
	pi.on("before_provider_request", (event) => {
		writeLog(logFile, {
			timestamp: now(),
			type: "before_provider_request",
			turnIndex: currentTurnIndex,
			payload: event.payload,
		});
	});

	// Log the raw HTTP response status and headers
	pi.on("after_provider_response", (event) => {
		writeLog(logFile, {
			timestamp: now(),
			type: "after_provider_response",
			turnIndex: currentTurnIndex,
			status: event.status,
			headers: event.headers,
		});
	});

	// Track turn index
	pi.on("turn_start", (event) => {
		currentTurnIndex = event.turnIndex;
		writeLog(logFile, {
			timestamp: now(),
			type: "turn_start",
			turnIndex: event.turnIndex,
		});
	});

	// Log every streaming chunk from the provider (optional, very verbose)
	if (logStream) {
		pi.on("message_update", (event) => {
			writeLog(logFile, {
				timestamp: now(),
				type: "message_update",
				turnIndex: currentTurnIndex,
				assistantMessageEvent: event.assistantMessageEvent,
			});
		});
	}

	// Log the fully parsed assistant message (what the provider returned)
	pi.on("message_end", (event) => {
		writeLog(logFile, {
			timestamp: now(),
			type: "message_end",
			turnIndex: currentTurnIndex,
			message: event.message,
		});
	});

	// Log tool results for this turn
	pi.on("turn_end", (event) => {
		writeLog(logFile, {
			timestamp: now(),
			type: "turn_end",
			turnIndex: event.turnIndex,
			message: event.message,
			toolResults: event.toolResults,
		});
	});

	// Log session boundaries
	pi.on("session_start", (event) => {
		writeLog(logFile, {
			timestamp: now(),
			type: "session_start",
			reason: event.reason,
			previousSessionFile: event.previousSessionFile,
		});
	});

	pi.on("session_shutdown", (event) => {
		writeLog(logFile, {
			timestamp: now(),
			type: "session_shutdown",
			reason: event.reason,
		});
	});

	// Register a command to show the current log file path
	pi.registerCommand("request-log", {
		description: "Show the provider request log file path",
		handler: async (_args, ctx) => {
			const msg = `Provider request log: ${logFile}`;
			if (ctx.hasUI) {
				ctx.ui.notify(msg, "info");
			} else {
				console.log(msg);
			}
		},
	});
}
