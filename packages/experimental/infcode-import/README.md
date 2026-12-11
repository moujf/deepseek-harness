---
description: "Import infcode (VSCode extension) conversation databases as stored DSH Sessions — for users who want their infcode history inside the harness."
kind: "package-reference"
---

# @deepseek-ai/dsh-infcode-import

English | [中文](README.zh.md)

## Summary

`dsh-infcode-import` reads the local SQLite database of the infcode VSCode extension (`~/.infcode/infcode-vscode.db`) and converts every session into a stored DSH Session under `~/.dsh/sessions`, ready for `dsh tui --resume <id>`. Sessions keep their titles, working directories, reasoning, tool calls, and tool results. Re-running the import is idempotent: each infcode session maps to the deterministic Session id `infcode-<sha256>`, and what was already written is skipped.

## Use this package

The `dsh import infcode` CLI command drives this package:

```
dsh import infcode [--db <path>] [--dry-run]
```

`--db` defaults to `~/.infcode/infcode-vscode.db`; `--dry-run` converts and validates every session without writing any log. The original database is opened read-only and never modified.

## Understand the implementation

- `src/db.ts` opens the database with `node:sqlite` and streams sessions, messages, and parts in order.
- `src/conversation.ts` is a pure conversion: user messages open turns, each assistant message becomes one step, tool parts become `tool/call` + `tool/result` pairs, and the last assistant message's `finish` names the turn end (`stop` → completed, otherwise interrupted).
- `src/importer.ts` validates each converted log with the live seed checks and writes it through the session persistence, skipping sessions that already exist.

## Known Limitations and Deferred Work

- Synthetic user parts (injected editor context such as skill lists and environment details) are dropped, not imported.
- `file` parts are attachments whose bytes the database does not keep; they are skipped with no synthetic card.
- Workspace metadata, checkpoints, and todos of the extension are not imported.
