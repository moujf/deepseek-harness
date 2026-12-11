---
description: "Register the capability plaza pages backed by the server-side capability API."
kind: "package-reference"
---

# @nanxiaoning/dsh-client-ui-capability-plaza

## Summary

Registers two portal pages — 能力广场 (`capabilities`) and 我的能力 (`mycaps`) — that read and write the server-side capability plaza API. The plaza shows the public business capabilities the signed-in principal's roles are authorised for, plus the approved shared-skill catalog. "My capabilities" shows only what the principal subscribed to.

## Use this package

Insert the Client row through the portal bundle patch:

```yaml
- id: client-capability-plaza
  name: '@nanxiaoning/dsh-client-ui-capability-plaza'
```

The plugin injects `locale`, `portalNav`, and `portalAuth`. It reads the signed-in principal at call time and sends it as `X-User-Id` / `X-User-Roles`, which is the identity channel the server accepts until a real session exists (PRD OP-02).

The server base URL defaults to the integration environment (`http://10.100.136.215:30372`). It is exported as `DEFAULT_CAPABILITY_BASE_URL`; a Host-synced config key replaces it when the portal gains one.

## Understand the implementation

<details>
<summary>Maintainer details — click to expand</summary>

`src/client/api.ts` owns the transport: every endpoint is `POST` and answers the LEAF `AjaxResponse` envelope `{ appcode, code, data, map, msg }`. `appcode === '0'` unwraps to `data`; anything else raises `CapabilityApiError` with `kind` set to `business` (server said no, message is the server's own text), `unauthorized` (401 or no principal), `forbidden` (403), or `transport` (network or malformed body). The pages branch on `kind` so a refused action shows the server's reason instead of a generic failure.

`src/client/CapabilitiesPage.tsx` renders the plaza: a tab strip (全部能力 / 公共业务 / 共享技能) over two server-backed zones. Business cards show 服务端 and 岗位授权 badges plus 订阅/取消订阅 and 使用. A capability whose `status` is `DISABLED` still renders, marked 已停用, because the server returns it and only refuses the use call — the prototype behaves the same way.

`src/client/MyCapabilitiesPage.tsx` renders the subscribed list. The server returns subscribed capabilities even after they are disabled, so the page keeps offering 取消订阅; hiding them would strand the subscription record with no way to cancel it.

`apply` registers the dictionaries and both pages in separate `ctx.effect` calls, matching the other portal packages, so teardown removes each registration independently.

</details>

## Model Experience

### Portal pages

#### What the model sees

Nothing. The plugin renders two browser pages and calls the capability API over HTTP; it registers no tool, contributes no prompt section, and writes no Session event. The capability names and descriptions it displays come from the server's `data` payload and never enter a model request.

#### Token effect

No model request is added, shortened, or altered. The two pages issue only the HTTP calls their user actions trigger.

#### KV Cache effect

No prompt prefix, message, or marker changes, so no cache is reused or invalidated by this package. Nothing here participates in a Session's cached context.

## Known Limitations and Deferred Work

- **The server base URL is a compile-time constant.** There is no Host-synced config key yet, so pointing the portal at another environment needs a rebuild. Add a `Config` field when a second deployment appears.
- **Identity is browser-asserted.** `X-User-Id` / `X-User-Roles` come from the portal principal and are sent as plain headers. The server's CORS policy allows them, so anyone with a browser can claim any role. This is acceptable only in the integration environment; production requires a gateway that strips external headers and injects trusted values (PRD OP-02).
- **Personal skills are absent by design.** The prototype's three zones include 个人技能 · 本地; those live in `nanxiaoning-client-ui-personal-workspace`, and the server never sees them.
- **No page for the governance side.** Approving shared skills, disabling capabilities, and setting the batch limit are admin-plane endpoints with no portal UI yet.
