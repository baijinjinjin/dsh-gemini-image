# dsh-gemini-image

**English** | [中文](README.zh.md)

Render images returned by model APIs directly in the DeepSeek Harness chat — they are saved as workspace files and shown inline in the assistant turn. Since 0.3.0 the plugin also ships a right-sidebar image-composer session: pick a model from the DSH model directory, attach images, and iterate in a small self-contained chat.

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

Requirements: DSH `^0.3.0-0` — the entire DSH 0.3.0 line (`0.3.0-alpha.1`, `0.3.0-rc.1` through `-rc.4`, and `0.3.x` stable releases; DSH declares its own Node requirement, e.g. 0.3.0-rc.4 needs Node `^24.22.3 || >=26.13.1`); the plugin manifest's Node range is `^22.19.0 || >=24.0.0`.

```bash
# from npm
dsh plugin --profile web add dsh-gemini-image@0.3.1

# from a GitHub repository
dsh plugin --profile web add github:baijinjinjin/dsh-gemini-image

# from a local tarball produced by npm pack
dsh plugin --profile web add ./dsh-gemini-image-0.3.1.tgz
```

Use the profile you actually run (the examples use `web`). **Restart DSH after installing or updating**: the host half is loaded statically at boot, so a running process keeps the old code until it restarts.

`0.3.1` is the compatibility release for the DSH 0.3.0 line (`^0.3.0-0`, including its alpha/rc prereleases) and drops the DSH 0.2.x hosts supported by 0.3.0. Upgrading from 0.3.0 is an in-place reinstall with the same command (after upgrading DSH) followed by a restart; settings and stored generation records do not need migration. If you remain on DSH 0.2.x, stay on `dsh-gemini-image@0.3.0`.

## Image composer (right sidebar, v0.3.0)

The **生图 / Image** pill in the composer dock opens a right-sidebar tab (tab kind `dsh-gemini-image`). The tab is a small self-contained chat for image work; it never inserts anything into the main conversation. If the `sidebarRight` / `sidebarRightTabs` services are absent the pill and tab are skipped silently and the rest of the plugin keeps working.

- **Models**: read from the DSH model directory for the current session (`modelDirectories.directoryFor(sessionId)`), including reasoning effort when the model declares it. The composer keeps its own selection state (browser `localStorage`; it never changes the session's current model, and is restored after a reload). The directory carries no output-modality flag; the host's `/generate-config` reports per-provider `imageCapable` (`api === 'google-generative-ai'` with a declared `apiKeyEnv`) and `hasKey` (a credential can be resolved), returning only `id`, `displayName`, `models` and these two flags — no endpoint or key. The dropdown still marks each entry "image-capable / image-capable (no key) / not image-capable", but these are provider-level hints, not proof of the real capability of a model. A saved selection (localStorage) unconditionally takes priority and is restored — even if it is marked not image-capable or lacks capability data or credentials — so a manual choice is not switched back after a reload. Only when no selection is saved does the default recommendation follow "image-capable with a key → image-capable → current session model → first entry" (image candidates whose ids/names contain image, nano-banana, banana or imagen rank first). The client no longer pre-blocks sending on `imageCapable` / `hasKey`: any model in the directory can be selected and submitted (including "not image-capable", missing capability data and `hasKey=false`), with a real `POST /generations` whose result or error comes from the server and upstream. The send button is still disabled only for an empty prompt or no selected target, and the existing generation validation remains. The server is unchanged: it still accepts only providers whose `api` is `google-generative-ai` (a custom `baseURL` is honoured) and answers `400 unsupported_provider` for other protocols, or `missing_credential` when the credential is missing. "Open" therefore means attempts are allowed, not that other labelled models are guaranteed to produce images. (Unpublished follow-up working-tree change; not part of npm 0.3.1.)
- **Image limits**: the client imposes no artificial count or byte limit (see `docs/PLAN-0.3.0.md` §2/§3.2); only the server-side **64MB request-body cap** on `POST /generations` remains (protocol boundary; exceeding it returns `413 body_too_large`). Base64 inflates images by about 4/3, so size the batch accordingly.
- **Reusing results**: every generated image has a "Use as input" action that adds it to the next turn's inputs (picking the same result twice keeps one entry); on send the client reads its bytes back through `GET /result-image` and inlines them.
- **Errors**: the UI shows localized text for known error codes (zh/en) and keeps the server `error` string only as a hover `title` for diagnosis.
- **Endpoints / credentials**: never stored by the plugin. The host reads the `llm-pi-ai` entry from the loader (`loader.entries()`, falling back to `loader.store['llm-pi-ai']`) and resolves `apiKeyEnv` with `ctx.credentials.resolve(...)`; the key is sent as `x-goog-api-key`, is never returned to the page and is redacted from logs.
- **Session images (full history)**: the "Session images N" button opens the candidate panel. It merges user image attachments from the current chat window and from the full session log — the host `GET /session-images` reads `session.v4.jsonl.zstd` / `session.jsonl.zstd` (frame-by-frame zstd), takes the image-block attachment references from `user/message` events, and de-duplicates by `attachmentId`; it returns references only, never image bytes (an absent or unreadable log yields an empty list). Click a candidate to add/remove it for the turn; local files can be added via file picker, drag & drop and paste (JPEG/PNG/WebP only). The selected images and the prompt are sent as one user turn. Earlier turns are not replayed (Gemini image models require each historical `thoughtSignature` verbatim, which the record does not keep); the transcript is kept for display in the record.
- **Hover preview and no file names**: picked-image chips and session-image candidates no longer show the image file name — with a preview they show only a thumbnail, without one they fall back to the generic text "Image" (`sideImage`). Hovering (or keyboard-focusing) a candidate thumbnail pops a large preview above the panel (max 240px tall, `object-fit: contain`; it disappears on leave/blur).
- **Native-style UI**: the sidebar is rebuilt on DSH's design tokens (`--dsw-alias-*` / `--dsw-specific-*`), following the native light/dark themes, type scale, radii and focus styles.
- **Output**: generated images are landed through the same `land` path as before (`gen-<timestamp>-<index>.<ext>`, no overwrite, workdir only) and shown in the tab. The record stores references only.
- **Records**: `$DSH_HOME/plugin-data/dsh-gemini-image/generations/<sha256(sessionId)>.json`, atomic write, at most 50 records per session, prompt/text clipped to 4000 chars.
- **Cancel**: while generating, the send button becomes **Cancel**; it calls `DELETE /generations/{id}?sessionId=…`, the host aborts the upstream request and records a `cancelled` entry (prompt and picked images stay).
- **Reopen after refresh**: if the composer tab was active before a page refresh, the plugin re-selects it automatically; if it was closed, open it with the **生图 / Image** pill in the composer dock.
- **Routes** (prefix `/plugins/dsh-gemini-image`; every request passes authentication, the same-origin fence and the JSON requirement): image-composer routes `POST /generations`, `GET /generations?sessionId=…`, `GET /generations/{id}?sessionId=…`, `DELETE /generations/{id}?sessionId=…` (aborts an in-flight generation, otherwise deletes the record), `GET /session-images?sessionId=…` (returns the user-image attachment references found in the session log only), `GET/HEAD /result-image?sessionId=…&file=…` (only files referenced by a record, inside the session working directory, extension matched to MIME), `GET /generate-config`; the settings page keeps using `GET/POST /providers`.
- **Security boundary**: host credentials never touch disk — the plugin stores no keys; the host reads `apiKeyEnv` from the `llm-pi-ai` config, resolves it in memory via `ctx.credentials.resolve(...)`, and sends it upstream as `x-goog-api-key` only; it is never returned to the page and is redacted from logs. Every route is registered with the host WebRoute `auth: 'required'`, so unauthenticated requests are rejected by the host route layer before the handler runs; the plugin then applies the same-origin fence (`Sec-Fetch-Site` only `same-origin`/`none`; `Origin` must equal `Host`); non-GET/HEAD requests must be `content-type: application/json` (415). Body caps: `providers` 1MB, `generations` 64MB (`413 body_too_large`). Upstream: 180 s timeout, 96MB response cap, redirects refused (`redirect_blocked`). Generation records store file references and clipped text (4000 chars) only — no image bytes or credentials; `result-image` realpath-checks that the file is inside the session working directory and matches its MIME to the extension; `session-images` returns attachment references only.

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
- **Image composer is stateless across turns**: each send includes only the current turn's images and prompt; earlier turns stay in the transcript but are not replayed (Gemini image models reject history without the original `thoughtSignature`).
- **Full session-image history depends on the session log**: it reads `session.v4.jsonl.zstd` / `session.jsonl.zstd` (frame-wise zstd); if the log is missing, in another format or fails to decompress, the panel only contains the images available in the current chat window.
- **Preview degradation**: without `uiConversation.imageUrl` or when loading a preview fails, candidates and picked chips show the generic "Image" placeholder (still selectable/removable) and never a file name.
- **No output-modality filter**: the model directory does not say which models can actually produce images; the dropdown labels "image-capable / image-capable (no key) / not image-capable" are provider-level hints only, not proof of real model capability. The client does not block on these labels and lets you try any model in the directory (unpublished follow-up working-tree change); the host still accepts only the `google-generative-ai` protocol, and other providers get a real `400 unsupported_provider` response from the server, or `missing_credential` when the credential is missing. What is relaxed is the client-side attempt: non-Gemini protocols remain unsupported, and other labelled models are not guaranteed to output images.
- **Local patch: `gemini-desktop` dynamic relay branch**: `buildGenerateConfig` and `runGeneration` additionally recognize the `gemini-desktop` adapter registered via `ctx.llm.registerAdapter` (no `apiKeyEnv` required), forward prompts and reference images (`{ type: 'image', mimeType, data }`) through `ctx.llm.stream()`, and store the returned text record as-is (`images: []`) instead of failing with `400 unknown_provider`.
- **Record retention**: at most 50 records per session (oldest dropped), prompt/text capped at 4000 characters; generated image files in the workspace are not deleted when a record is removed.
- **Record writes are single-process**: generations in the same session are serialized in-process; the record file is last-write-wins if two processes write it.
- **Diagnostics**: set `DSH_GEMINI_IMAGE_DEBUG=1` (or create a `.debug` file next to `index.js`) to log to `~/.dsh/logs/dsh-gemini-image.log`; the log rotates at 2 MB, only one previous file (`.1`) is kept (a failed rotation is silently skipped), and `key` / `token` / `api_key` query parameters are redacted.

## Documentation

- [docs/RELEASE-0.3.1.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/RELEASE-0.3.1.md) — 0.3.1 release notes: DSH 0.3.0 line compatibility, breaking changes, fixes, security boundary, validation and limits (Chinese).
- [docs/HANDOVER.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/HANDOVER.md) — developer handover: architecture, configuration, routes and security, development, release process and troubleshooting (Chinese).
- [docs/UPGRADE-0.3.0.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/UPGRADE-0.3.0.md) — DSH 0.3.0-rc.4 adaptation audit and migration checklist (Chinese; pre-implementation read-only audit).
- [docs/RELEASE-CHECKLIST.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/RELEASE-CHECKLIST.md) — 0.3.1 pre-release checklist and open items (Chinese).
- [docs/RELEASE-0.3.0.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/RELEASE-0.3.0.md) — 0.3.0 historical release notes: right-sidebar image composer, fixes, compatibility and security boundary (Chinese).
- [docs/PLAN-0.3.0.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/PLAN-0.3.0.md) — v0.3.0 plan and implementation record (Chinese).
- [docs/UI-SPEC-v0.3.1.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/UI-SPEC-v0.3.1.md) — sidebar UI spec and native-alignment diff table (spec revision v0.3.1, implemented in 0.3.0; Chinese).
- [docs/FIX-0.2.2-ref-undefined.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/FIX-0.2.2-ref-undefined.md) — 0.2.2 fix write-up: settings card blank after "New rule" (Chinese).
- [docs/LICENSE-DECISION.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/LICENSE-DECISION.md) — why MIT was chosen (Chinese).

`docs/` is not shipped in the npm tarball (it is outside the `files` whitelist); the links above open the files in the repository.

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
