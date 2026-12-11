---
description: "把 infcode（VSCode 插件）的本地会话库转换为持久化的 DSH Session —— 适合想把 infcode 历史搬进 harness 的用户。"
kind: "package-reference"
---

# @deepseek-ai/dsh-infcode-import

[English](README.md) | 中文

## 概述

`dsh-infcode-import` 读取 infcode VSCode 插件的本地 SQLite 数据库（`~/.infcode/infcode-vscode.db`），把每个会话转换为一条持久化 DSH Session，落在 `~/.dsh/sessions`，随后可 `dsh tui --resume <id>` 续接。会话保留标题、工作目录、思考过程、工具调用与工具结果。重复导入是幂等的：每个 infcode 会话映射到确定性 Session id `infcode-<sha256>`，已写入的部分会被跳过。

## 使用本包

`dsh import infcode` CLI 命令驱动本包：

```
dsh import infcode [--db <path>] [--dry-run]
```

`--db` 默认 `~/.infcode/infcode-vscode.db`；`--dry-run` 只转换并校验每个会话，不写任何日志。原数据库以只读方式打开，永不修改。

## 实现说明

- `src/db.ts` 用 `node:sqlite` 打开数据库，按顺序流出会话、消息与分片。
- `src/conversation.ts` 是纯转换：user 消息开启 turn，每条 assistant 消息成为一个 step，tool 分片转为 `tool/call` + `tool/result` 成对事件，turn 的结束原因取最后一条 assistant 消息的 `finish`（`stop` → completed，其余 → interrupted）。
- `src/importer.ts` 用实时 seed 校验每个转换结果，经会话持久化写入，已存在的会话直接跳过。

## 已知限制与后续工作

- user 消息的 synthetic 分片（注入的编辑器上下文，如技能列表与环境详情）被丢弃，不导入。
- `file` 分片是数据库不留字节的附件；跳过且不生成合成卡片。
- 插件的 Workspace 元数据、检查点与待办不导入。
