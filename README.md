# Provider Request Logger Extension for Pi

> **Note:** This extension was written early in my journey with the Pi coding agent. I wanted to understand how Pi works under the hood, and this was the first thing I built with it. The repository includes a session export (`pi-session-*.html`) from that early exploration.
>
> If you simply want to export or review a Pi session, Pi already has a built-in **`/export`** command that produces a comprehensive HTML transcript. You may not need this extension at all.
>
> ⚠️ **Disclaimer:** This project is provided as-is, without any support, warranty, or maintenance. It has not been reviewed, vetted, or endorsed by the Pi maintainers. Use at your own risk.

A Pi coding-agent extension that creates a detailed, timestamped log of the agent's interactions with its model provider. It captures the **full request payload**, **HTTP response metadata** (status and headers), **parsed assistant messages**, **streaming chunks** (optional), **tool results**, and **session events**.

This is useful for:
- Understanding exactly what Pi sends to the LLM provider.
- Debugging unexpected model behavior.
- Learning how the agent structures prompts and handles responses.
- Auditing or replaying agent sessions.

> **Important caveat:** Because of limitations in the Pi Extension API, this extension cannot capture the **raw, unparsed HTTP response body** returned by the provider. It logs the request in full, plus the response as *parsed* by Pi, but not the raw bytes or JSON/SSE stream that the provider sent back.

---

## Installation

### Permanent
Copy the extension into Pi's extensions folder so it loads automatically:

```bash
mkdir -p ~/.pi/agent/extensions
cp provider-request-logger.ts ~/.pi/agent/extensions/
```

### Temporary
Run Pi with the extension for a single session:

```bash
pi -e ./provider-request-logger.ts
```

---

## How It Works

The extension registers handlers for several Pi lifecycle hooks. Each time an event fires, the extension appends a structured JSON record to a log file.

### Captured Events

| Event | When it fires | What is logged |
|---|---|---|
| `session_start` | A new agent session begins | Session start reason, previous session file (if resuming) |
| `turn_start` | A new conversational turn begins | Turn index |
| `before_provider_request` | Pi is about to send a request to the LLM provider | The **full request payload** (messages, tools, model parameters, etc.) |
| `after_provider_response` | The provider's HTTP response has returned | HTTP **status** and **response headers** only. The raw response body is **not** exposed by the Pi Extension API. |
| `message_update` *(optional)* | A streaming chunk arrives from the provider | The chunk event (very verbose) |
| `message_end` | The provider has finished streaming the full assistant message | The **complete parsed message** (content, tool calls, etc.) |
| `turn_end` | The turn is fully complete | Final message and any **tool results** |
| `session_shutdown` | The session ends | Shutdown reason |

### Log File Format

By default, logs are written as **JSON Lines** (`.jsonl`)—one compact JSON object per line. This makes the file easy to stream, grep, or import into data-processing tools.

Example log entries:

```jsonl
{"timestamp":"2026-04-27T17:57:02.123Z","type":"session_start","reason":"new"}
{"timestamp":"2026-04-27T17:57:02.456Z","type":"turn_start","turnIndex":0}
{"timestamp":"2026-04-27T17:57:02.789Z","type":"before_provider_request","turnIndex":0,"payload":{"model":"gpt-4o","messages":[...],"tools":[...]}}
{"timestamp":"2026-04-27T17:57:04.012Z","type":"after_provider_response","turnIndex":0,"status":200,"headers":{"content-type":"text/event-stream","...":"..."}}
{"timestamp":"2026-04-27T17:57:05.345Z","type":"message_end","turnIndex":0,"message":{"role":"assistant","content":"...","tool_calls":[...]}}
```

---

## Configuration

Control the extension via environment variables:

| Variable | Description |
|---|---|
| `PI_REQUEST_LOG` | Custom path for the log file. Defaults to `./.pi/provider-request-logs/YYYY-MM-DD_HH-mm-ss.jsonl`. |
| `PI_REQUEST_LOG_PRETTY` | If set (to any value), writes pretty-printed JSON with line breaks instead of compact JSONL. |
| `PI_REQUEST_LOG_STREAM` | If set (to any value), also logs every individual streaming chunk in the `message_update` events. **Warning:** this can produce very large files. |

### Examples

```bash
# Write logs to a custom location
PI_REQUEST_LOG=/tmp/pi-audit.jsonl pi

# Pretty-printed logs for human reading
PI_REQUEST_LOG_PRETTY=1 pi -e ./provider-request-logger.ts

# Capture everything, including every streaming chunk
PI_REQUEST_LOG_STREAM=1 PI_REQUEST_LOG=./verbose.jsonl pi
```

---

## Built-in Command

The extension registers a Pi command you can run inside a session:

```
/request-log
```

This prints (or shows in the UI) the path to the current session's log file.

---

## Viewing Logs

Because the default format is JSONL, you can inspect it with standard command-line tools:

```bash
# Pretty-print the last entry
jq . < pi-requests.jsonl | tail -n 50

# Extract all request payloads
cat pi-requests.jsonl | jq 'select(.type == "before_provider_request") | .payload'

# Filter by turn index
cat pi-requests.jsonl | jq 'select(.turnIndex == 0)'
```

For ad-hoc analysis, import the `.jsonl` file into a notebook (Python/Pandas, Jupyter, etc.) or a JSON viewer.

---

## Limitations & Caveats

### Raw response body is not accessible
The Pi `after_provider_response` hook only exposes `status` and `headers`:

```typescript
pi.on("after_provider_response", (event) => {
  // event.status  - HTTP status code
  // event.headers - normalized response headers
  // event.body    // ❌ NOT AVAILABLE
});
```

The raw HTTP response stream is consumed internally by Pi after this hook fires. Extensions cannot read the original JSON, SSE stream, or raw bytes returned by the provider.

**What this means for the log:**
- **Request side:** The log contains the complete, unmodified payload sent to the provider (`before_provider_request`).
- **Response side:** The log contains HTTP metadata (status/headers) plus the *parsed* message events (`message_update` / `message_end`).
- **What's missing:** The exact raw response body as it arrived over the wire. If you need to see the provider's original JSON or SSE chunks unaltered, you would need to proxy the network traffic outside of Pi.

### Header availability varies
Per the Pi docs: *"Header availability depends on provider and transport. Providers that abstract HTTP responses may not expose headers."* Some providers may return empty or partial headers in this event.

### Streaming chunks are parsed events
When `PI_REQUEST_LOG_STREAM` is enabled, the `message_update` events are Pi's parsed token-by-token streaming events (`assistantMessageEvent`), not the raw SSE lines from the provider.

---

## File Structure

```
.
├── provider-request-logger.ts   # The extension source
└── README.md                    # This file
```

The extension has no external dependencies beyond Node's built-in `fs`/`path` modules and the Pi `ExtensionAPI` types.
