# dsh-gemini-image

Render images returned by model APIs directly in the DeepSeek Harness chat — they are saved as workspace files and shown inline in the assistant turn.

## Why this exists

DSH's Gemini adapter (`@earendil-works/pi-ai`) maps only `part.text` and `part.functionCall`. Image payloads arrive as `candidates[].content.parts[].inlineData` and are **dropped during parsing**; DSH's `StreamChunk` vocabulary has no image block either. Image-capable Gemini models often return little or no text next to the picture, so the assistant turn looks empty. The stream may also end without a `finishReason`, which pi-ai reports as `Google stream ended without a finish reason` and DSH treats as a TRANSPORT error and retries.

This plugin works below the adapter, at the `fetch` layer, so the bytes reach the model provider unchanged while the images are rescued on the side.

## How it works

1. On `apply`, the plugin wraps `globalThis.fetch` once and restores it on unload.
2. Each request URL is matched against a rule table (built-in + user rules). No match means an untouched passthrough — the response body is never read.
3. For a matched `2xx` response, the body is parsed frame by frame (SSE) or as JSON **while the original bytes are forwarded to the SDK unchanged**.
4. Base64 inline images are decoded and written to the session working directory; only `image/jpeg`, `image/jpg`, `image/png` and `image/webp` are accepted.
5. When the `llm/stream` turn ends, the plugin appends `![生成图像](file)` text chunks so the front end's `resolveWorkspacePath(cwd, path)` can render them. If the model already referenced the same file in its own text, nothing is appended twice.
6. If a matched Gemini stream still has no `finishReason` at the end, a synthetic `finishReason: "STOP"` frame is appended so pi-ai closes cleanly instead of asking DSH to retry.
7. Any failure in steps 2–6 (bad URL, unreadable body, unwritable directory) degrades silently to passthrough; inference itself is not affected.

Boundaries: matched requests must have a parseable URL; non-`2xx` responses are returned untouched; bodies over 64 MB are left alone; a local proxy prefix such as `http://127.0.0.1:<port>/bili/<original URL>` (or `/__bili/`) is unwrapped before matching.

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
- **Test area**: paste a URL to see which rule would win, with a per-rule pass/fail reason computed locally by the same matcher the host uses.
- **Save bar**: unsaved-change count, discard and save. Before writing, the page checks that `id` is present and unique, that at least one of `host` / `hostSuffix` / `path` is set, that `path` compiles, and that a `custom` rule has a `dataPath`.

Built-in rules, in match order:

| id | matches | protocol |
| --- | --- | --- |
| `gemini` | host `generativelanguage.googleapis.com`, path `/(?:stream)?generateContent$` | `gemini` |
| `vertex` | host suffix `-aiplatform.googleapis.com`, same path | `gemini` |
| `openai-chat` | path `/chat/completions$` | `openai` |
| `anthropic` | path `/v1/messages$` | `anthropic` |

Custom rules are placed before the built-ins; the first match wins and each request uses exactly one rule.

Rules are persisted through the profile's config editor (the cordis config layer), not inside the plugin directory. The settings page tells you that a plugin restart is required after saving.

## Known limitations

- **Restart required**: installing, updating, or changing rules needs a DSH restart (the host half is loaded statically).
- **Gemini-only synthetic frame**: the synthetic `finishReason` is added for Gemini-protocol streams only. Image extraction works for all four protocols.
- **Image types**: only JPEG, PNG and WebP are written; other MIME types are skipped.
- **Archive location**: the session working directory (the folder DSH shows for the session), not a plugin-owned folder. A name declared by the model is used only if it looks like a strict image name; otherwise the plugin generates `gemini-<timestamp>-<index>.<ext>`. Existing files are never overwritten — a unique name is used instead.
- **No session working directory**: nothing is written. The plugin deliberately refuses to fall back to the process cwd.
- **No duplicate reference**: if the model already wrote the image file name in its own text, the reference is not appended again.
- **Path-only built-ins**: `openai-chat` and `anthropic` match any host with that path. If that is too broad for you, remove the built-in rule and add a host-scoped custom rule.
- **Diagnostics**: set `DSH_GEMINI_IMAGE_DEBUG=1` (or create a `.debug` file next to `index.js`) to log to `~/.dsh/logs/dsh-gemini-image.log`; the log rotates at 2 MB and redacts `key` / `token` / `api_key` query parameters.

## Documentation

- [docs/FIX-PLAN.md](docs/FIX-PLAN.md) — implementation and fix log, including the review findings (Chinese).
- [docs/LICENSE-DECISION.md](docs/LICENSE-DECISION.md) — why MIT was chosen (Chinese).

`docs/` is not shipped in the npm tarball (it is outside the `files` whitelist); read it in the repository.

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
