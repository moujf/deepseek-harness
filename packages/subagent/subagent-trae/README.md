---
description: "The one-shot Trae subagent provider for users delegating tasks to the locally installed Trae desktop application over a loopback bridge, without the Trae enterprise CLI."
kind: "package-bundle"
---

# @deepseek-ai/dsh-subagent-trae

English | [中文](README.zh.md)

## Summary

Install `@deepseek-ai/dsh-subagent-trae` into a Profile when delegated work should run in the locally installed Trae desktop application. Each delegation dispatches one self-contained text task to Trae's AI chat through a loopback bridge extension and returns the delegated agent's final answer or a safe failure diagnostic. Trae's runtime registers no arbitrary-prompt command, so the bridge delivers the prompt through the operating system keyboard into the AI input; the Trae window must be able to receive keystrokes. Trae keeps its own login, model, and approval settings; the enterprise Trae CLI is not required.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Enable **Trae subagent** in the Web or Desktop Plugins page when a task should run in the local Trae window. Trae must stay installed, logged in, and running (the provider launches it when it is not serving the bridge yet).

### Installing the Bundle

The layer registers the provider and adds `subagent_trae` to every Agent as a global tool; it starts no Trae process until delegation. With `autoInstallBridge` enabled (the default), the first delegation copies the bridge extension into Trae's user extensions directory and launches Trae on the delegating workspace when needed. A first Trae start can require a manual login or one window reload before the bridge serves; the delegation fails loud with that guidance until then.

### Configuration

| Field | Default | Meaning |
|---|---|---|
| `providerName` | `trae` | Non-empty registry name on `ctx.subagents`; each mounted instance needs a unique value |
| `traeExecutable` | auto-discovery | Full path of the Trae desktop executable; an explicit value must exist or the plugin fails at load |
| `traeDataFolder` | `.trae-cn` | Trae data folder name under the user home directory holding the extensions and bridge directories (`.trae` for international Trae) |
| `autoInstallBridge` | `true` | Whether a missing bridge is installed into Trae's user extensions directory automatically |
| `runTimeoutMs` | `900000` | Total wall bound of one dispatched run; the bridge enforces the same bound |
| `launchTimeoutMs` | `120000` | Wait budget for Trae to start serving the bridge after a launch |
| `env` | `{}` | Explicit environment entries layered onto the launched Trae application |

The bridge side carries two Trae settings (`dshTraeBridge.enabled`, `dshTraeBridge.dataFolder`) plus `dshTraeBridge.focusKeys` — the SendKeys chord that focuses the AI input (default `^u` for Ctrl+U); adjust it when a Trae version or a custom keymap moves that shortcut.

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-subagent-trae) is the exhaustive source for every accepted field and its JSDoc.

<a id="exposing-the-tool"></a>
### Exposing the tool

The bundle inserts `tool-subagent-trae` as a Host row, so `subagent_trae` is a global tool visible to every preset, including minimal. Later user patches can configure or disable that row by id. A preset that registers its own tool with the same name shadows the global tool for its Agents. To mount the provider and tool without selecting the bundle layer, insert the same rows in `cordis.patch.yml`:

```yaml
- insert:
    - id: subagent-trae
      name: '@deepseek-ai/dsh-subagent-trae'
    - id: tool-subagent-trae
      name: '@deepseek-ai/dsh-tool-subagent'
      config:
        provider: trae
        toolName: subagent_trae
        maxDepth: provider-managed
```

The tool returns the child's name after accepting the task and sends its result to the parent Agent on completion. Each external activation executes once and accepts no follow-up input or resume.

### What you get

The completion notice contains the delegated agent's final answer as collected from the handoff file, or the stop reason and a safe diagnostic. The parent Session also retains the external task identity and complete terminal result independently of the notice; no local child Session is created. Trae's internal reasoning, tool activity, and chat history stay inside Trae.

### Failure and recovery

A run fails loud at the stage that produced it: `install` (bridge copy blocked), `launch` (Trae missing or not serving after the launch budget), `handshake` (incompatible bridge protocol — reload or restart Trae), `inject` (no chat command accepted the prompt), or `capture` (timeout, including the case where the Trae agent is waiting for a tool approval). A cancelled run settles as `aborted`. The `bridge.json` discovery file and the `commands.json` command dump in the bridge directory are the first diagnostics for every failure.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the provider drives the local Trae application and where the observable behavior comes from; the full contract lives in [Use this package](#use-this-package).

### Design concept

- **One dispatched task per run, through the bridge.** Every run ensures the bridge endpoint is serving, dispatches one prompt, and collects the answer from the handoff file; there is no continuation, resume, or pooling.
- **The handoff file is the capture contract.** Trae's conversation store is encrypted at rest, so the dispatched prompt instructs the delegated agent to write its final answer into `.dsh-trae/run-<id>.md` in the workspace, terminated by an exact done marker. The bridge watches that file and returns its content minus the marker.
- **The prompt travels through the keyboard.** The bridge opens a fresh chat session by command, copies the prompt to the clipboard, activates the workspace window, focuses the AI input with a configurable key chord (default Ctrl+U), and pastes plus Enter. Trae's registered commands cover session lifecycle but no arbitrary-prompt send.
- **The Trae window is shared state.** The desktop application outlives every run; the provider launches it detached when no bridge serves and never tears it down.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: config schema, provider registration |
| [`src/provider.ts`](src/provider.ts) | The `SubagentProvider` implementation |
| [`src/run.ts`](src/run.ts) | The run lifecycle: install, launch, dispatch, settlement |
| [`src/bridge-client.ts`](src/bridge-client.ts) | Discovery file, health probe, dispatch, and cancellation over loopback HTTP |
| [`src/install-bridge.ts`](src/install-bridge.ts) | Copies the shipped bridge extension into Trae's user extensions directory |
| [`src/protocol.ts`](src/protocol.ts) | The wire contract shared with the bridge (`protocolVersion` guards drift) |
| [`bridge/extension/`](bridge/extension/) | The bridge extension loaded inside Trae (plain CommonJS) |
| [`cordis.patch.yml`](cordis.patch.yml) | The Profile layer that registers the provider and the global tool |

### Security surface

The bridge binds `127.0.0.1` on a random port and requires a bearer token that is generated per serving window and published only in `~/.trae-cn/dsh-bridge/bridge.json` under the user profile. It serves four routes (`/health`, `POST /run`, `GET /run/<id>` for outcome pickup, `POST /cancel`), accepts one run at a time (the accepted run is reserved synchronously), caps request bodies, and keeps a terminal outcome for pickup for two minutes, so a disconnected client never loses it. The bridge extension is plain source copied into Trae's user extensions directory; removing that directory (or disabling `dshTraeBridge.enabled` in Trae settings) uninstalls it.

### Run flow

A start accepts only a non-empty sequence of text blocks and uses the child cwd selected by the subagent service. The provider reads the bridge discovery file; when no healthy bridge answers, it installs the shipped extension through Trae's own CLI (`--install-extension` of a packaged `.vsix`, with a plain folder copy as the fallback), launches the Trae executable on the workspace, and waits for the bridge within `launchTimeoutMs`. The dispatched prompt is the task text plus the handoff instructions, logged once as the start prompt. The bridge accepts the run synchronously, delivers the prompt through the keyboard path described above, and polls the handoff file until the done marker appears, the run is cancelled, or the deadline passes; the provider collects the outcome by polling and settles through the shared never-reject path.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package-level contract is not enough. They move from this provider to the seam it plugs into and the sibling product providers.

- [Subagent subsystem](../../../docs/subsystems/subagent.md) — the service contract, provider contract, and terminal result semantics.
- [dsh-subagent seam](../subagent/README.md) — the registry and start API this provider registers on.
- [Codex subagent provider](../subagent-codex/README.md) — the sibling product backend over the official app-server protocol.

-----

<a id="model-experience"></a>
## Model Experience

### Child request

#### What the model sees

The Trae chat receives the standalone task text plus the handoff instructions as one user message in the workspace Trae has open. Trae's own login, selected model and mode, and approval configuration govern everything else about the run.

#### Token effect

Trae's tokens never enter the parent's context. The parent sees only the start acknowledgement and the completion notice.

#### KV Cache effect

Independent of the parent request cache; reuse depends only on Trae's own conversation state.

### Parent scheduling and results, indirectly

#### What the model sees

Through `dsh-tool-subagent`, the parent model first receives the child's name, then the handoff answer or a failure notice with its stop reason and safe diagnostic. Diagnostics contain only fixed stage and category facts plus the actionable guidance for that stage.

#### Token effect

Parent input grows by the start acknowledgement and completion notice, including the collected answer or failure detail. This provider adds no parent tool schema by itself.

#### KV Cache effect

Start acknowledgements and completion notices append after the reusable parent request prefix. A notice may wake another turn without rewriting the existing prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when this provider is a poor fit or needs special operational care. They are current package constraints, not a general Trae comparison or a task backlog.

- **Capture depends on the handoff contract** — the delegated agent must follow the write-the-answer-file instruction; a run that never writes the file times out. Trae's conversation store is encrypted at rest, so there is no direct read path.
- **One window serves one run at a time** — a second delegation while one is active fails with a `busy` diagnostic instead of queueing.
- **Unattended completion depends on Trae's approval settings** — when the Trae agent pauses for a tool approval, the run times out with that guidance; keep Trae's auto-approve configuration current for unattended use.
- **Prompt delivery is keyboard-based and focus-sensitive** — the target window must be able to receive keystrokes when the injection runs; another window holding the focus (or a modal splash) loses the prompt and the run times out. The session-lifecycle step still goes through Trae's registered commands; a Trae update that renames them fails at `inject`, and the bridge's `commands.json` dump is the diagnostic.
- **The Trae window must stay open** — closing the window stops the bridge; the next delegation relaunches Trae.
- **No optional shared capabilities** — `agentPreset`, `agentOptions`, output schemas, and harness depth enforcement are rejected by the shared service for this provider.
- **No wall-clock timeout or side-effect rollback** — the caller cancels long work, and files or external systems changed before cancellation are not restored.
- **First start can need one manual step** — a freshly installed bridge serves after Trae's next window load; a login or one window reload may be required once.

### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

This Dev Note is working context for maintainers: open questions and undecided directions. It is explicitly non-authoritative — shipped behavior and limits live in the sections above and in the package code.

- **Version-sensitive delivery surface** — the session commands (`workbench.action.icube.aiChatSidebar.createNewSession`, `icube.chat.getCurrentSessionId`, `icube.chat.stopSession`) and the AI-input focus chord were confirmed against Trae CN 3.4.18 / VS Code base 1.107.1 by static bundle inspection plus a live round trip. Upgrading Trae requires re-verifying both; the bridge's `commands.json` dump is the comparison baseline.
- **Direct session reads are deferred, not ruled out** — reading the chat state through `executeCommand` return values (`icube.chat.getCurrentSessionId` is a confirmed returning command) could remove the handoff-file contract; it needs runtime command probing that the first version ships without.

</details>
