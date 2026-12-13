# dsh-gemini-image

**English** | [中文](README.zh.md)

Render images returned by model APIs directly in the DeepSeek Harness chat — they are saved as workspace files and shown inline in the assistant turn.

## Why this exists

DSH's Gemini adapter (`@earendil-works/pi-ai`) maps only `part.text` and `part.functionCall`. Image payloads arrive as `candidates[].content.parts[].inlineData` and are **dropped during parsing**; DSH's `StreamChunk` vocabulary has no image block either. Image-capable Gemini models often return little or no text next to the picture, so the assistant turn looks empty. The stream may also end without a `finishReason`, which pi-ai reports as `Google stream ended without a finish reason` and DSH treats as a TRANSPORT error and retries.

This plugin works below the adapter, at the `fetch` layer, so the bytes reach the model provider unchanged while the images are rescued on the side.

## How it works

1. On `apply`, the plugin wraps `globalThis.fetch` once and restores it on unload.
2. Each request URL is matched against a rule table (built-in + user rules). No match means an untouched passthrough — the response body is never read.
3. For a matched `2xx` response, SSE frames are forwarded byte for byte while they are parsed. A JSON body is read in full and re-serialized whenever extraction finds an image or text: the byte formatting changes (whitespace is dropped) while the JSON semantics stay the same. A JSON response with neither images nor text is returned untouched, as are empty, oversized and non-JSON bodies.
4. Base64 inline images are decoded and written to the session working directory; only `image/jpeg`, `image/jpg`, `image/png` and `image/webp` are accepted.
5. When the `llm/stream` turn ends, the plugin appends `![生成图像](file)` text chunks so the front end's `resolveWorkspacePath(cwd, path)` can render them. If the model already referenced the same file in the last 8192 characters of its own text, nothing is appended twice.
6. If a matched Gemini stream still has no `finishReason` at the end, a synthetic `finishReason: "STOP"` frame is appended so pi-ai closes cleanly instead of asking DSH to retry. For a single JSON response the synthetic frame is only appended when the last frame carries `candidates[0]`; other shapes get no synthetic frame, though they may still be re-serialized when extraction finds images or text (step 3).
7. Any failure in steps 2–6 (bad URL, unreadable body, unwritable directory) degrades silently to passthrough; inference itself is not affected.

Boundaries: matched requests must have a parseable URL; non-`2xx` responses are returned untouched; bodies over 64 MB are not parsed or rewritten (the JSON branch has already read the body in full by then, and the SSE branch stops reading and forwarding at the cap); a local proxy prefix such as `http://127.0.0.1:<port>/bili/<original URL>` (or `/__bili/`) is unwrapped before matching.

## Install

Requirements: DSH `>=0.2.0-rc.1 <0.3.0-0 || >=0.2.2-0 <0.3.0-0`, Node `^22.19.0 || >=24.0.0`.

```bash
# from npm
dsh plugin --profile web add dsh-gemini-image

# from a GitHub repository
dsh plugin --profile web add github:<user>/<repo>

# from a local tarball produced by npm pack
dsh plugin --profile web add ./dsh-gemini-image-0.2.0.tgz
```

Use the profile you actually run (the examples use `web`). **Restart DSH after installing or updating**: the host half is loaded statically at boot, so a running process keeps the old code until it restarts.

## Configuration

Open Settings → **图片直显** (Inline Images), section id `gemini-image`, on the web platform.

- **Overview tiles**: active rules, custom rules, built-in rules still enabled, removed built-in rules.
- **Rule list**: custom rules first, built-in rules after; the row position is the match priority; removed built-in rules are grouped apart and can be restored.
- **Editor**: `id`, `when.host`, `when.hostSuffix`, `when.path` (a `/pattern/flags` literal or a bare regex source), and `protocol` (`gemini` | `openai` | `anthropic` | `custom`). `custom` also needs at least one `images[]` entry with `dataPath` (required), `mimePath` (optional) and `encoding` (`base64` | `dataUrl`, optional).
- **Test area**: paste a URL to see which rule would win, with a per-rule pass/fail reason computed locally with the same rule semantics as the host (`host` / `hostSuffix` / `path` / `protocol`). The test area does not emulate the host's local-proxy-prefix unwrapping or the other fetch-layer checks.
- **Save bar**: unsaved-change count, discard and save. Before writing, the page checks that `id` is present and unique, that at least one of `host` / `hostSuffix` / `path` is set, that `path` compiles, and that a `custom` rule has a `dataPath`.

Built-in rules, in match order:

| id | matches | protocol |
| --- | --- | --- |
| `gemini` | host `generativelanguage.googleapis.com`, path `/(?:stream)?generateContent$/i` | `gemini` |
| `vertex` | host suffix `-aiplatform.googleapis.com`, same path | `gemini` |
| `openai-chat` | path `/chat/completions$/i` | `openai` |
| `anthropic` | path `/v1/messages$/i` | `anthropic` |

All built-in `path` patterns carry the `/i` flag, so matching is case-insensitive.

Custom rules are placed before the built-ins; the first match wins and each request uses exactly one rule.

Rules are persisted through the profile's config editor (the cordis config layer), not inside the plugin directory. The settings page tells you that a plugin restart is required after saving.

## Known limitations

- **Restart required**: installing, updating, or changing rules needs a DSH restart (the host half is loaded statically).
- **Gemini-only synthetic frame**: the synthetic `finishReason` is added for Gemini-protocol streams only.
- **Protocol coverage in practice**: Gemini and Vertex AI are the endpoints that actually return images in a chat stream. The `openai` and `anthropic` extractors target compatible gateways whose responses do carry image fields. Both built-in rules have only a `path` and no `host`, so the same path on the official OpenAI / Anthropic endpoints matches too — those responses simply contain no image data, so nothing is written.
- **Image types**: only JPEG, PNG and WebP are written; other MIME types are skipped.
- **Archive location**: the session working directory (the folder DSH shows for the session), not a plugin-owned folder. A name declared by the model is used only if it looks like a strict image name; otherwise the plugin generates `gemini-<timestamp>-<index>.<ext>`. Existing files are never overwritten: two candidate names are tried, and if both are already taken that image is skipped.
- **No session working directory**: nothing is written. The plugin deliberately refuses to fall back to the process cwd.
- **No duplicate reference**: only the file names actually written are compared, and only against the last 8192 characters of the model's text. If the model already wrote the image file name there, the reference is not appended again.
- **Path-only built-ins**: `openai-chat` and `anthropic` match any host with that path (including the official endpoints, as noted above). If that is too broad for you, remove the built-in rule and add a host-scoped custom rule.
- **Diagnostics**: set `DSH_GEMINI_IMAGE_DEBUG=1` (or create a `.debug` file next to `index.js`) to log to `~/.dsh/logs/dsh-gemini-image.log`; the log rotates at 2 MB, only one previous file (`.1`) is kept (a failed rotation is silently skipped), and `key` / `token` / `api_key` query parameters are redacted.

## Documentation

- [docs/FIX-PLAN.md](docs/FIX-PLAN.md) — implementation and fix log, including the review findings (Chinese).
- [docs/LICENSE-DECISION.md](docs/LICENSE-DECISION.md) — why MIT was chosen (Chinese).

`docs/` is not shipped in the npm tarball (it is outside the `files` whitelist); read it in the repository.

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
