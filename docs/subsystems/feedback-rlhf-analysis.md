# Feedback and RLHF Analysis

This report summarizes how DeepSeek Harness handles feedback today, whether that feedback is related to reinforcement learning, and where the feedback system could be improved.

## Summary

DeepSeek Harness currently treats feedback as runtime control, review input, or message-level evaluation. It does not include a reinforcement-learning training pipeline. The existing feedback mechanisms can produce useful preference signals, but the repository does not currently convert them into reward-model data, RLHF samples, DPO pairs, PPO rewards, or model-parameter updates.

The closest RL-adjacent signal is editable message feedback: a human can mark an assistant message as positive or negative and optionally add a note. Even that signal is stored as a local sidecar record rather than as training data. Tool and plan feedback affect the current agent loop, but they are operational corrections rather than learning signals.

## Current Feedback Surfaces

| Feedback source | Current role | RL relationship | Owning documentation |
|---|---|---|---|
| Message feedback | Stores positive or negative judgement plus an optional note for one assistant message | Potential preference signal, not currently a training input | [feedback.md](feedback.md) |
| Tool `block` feedback | Converts post-tool corrective feedback into a failed tool result visible to the next model step | Runtime correction, not reinforcement learning | [tools.md](tools.md) |
| Tool `deny` / `ask` | Prevents or gates execution before a tool call runs | Policy control, not reinforcement learning | [tools.md](tools.md) |
| Plan review feedback | Lets the user approve a plan or keep planning with feedback | Task-level review signal, not training feedback | [plan.md](plan.md) |
| Follow-up / steering input | Sends new user guidance into the agent inbox | Conversational control, not training feedback | [core.md](core.md) |
| Session events | Persist model-visible facts and lifecycle state | Audit and replay substrate, not a reward stream | [session.md](session.md) |

## How Runtime Feedback Flows

```mermaid
flowchart LR
  A[User, policy, or tool feedback] --> B[Agent inbox or tool result]
  B --> C[Session events and durable state]
  C --> D[Next pre-step]
  D --> E[Model request rebuilt from current history]
  E --> F[Model continues the task]
```

Runtime feedback is therefore consumed by the same agent loop. It changes the next prompt context or tool result history, but it does not update the model itself.

## How RLHF Would Differ

```mermaid
flowchart LR
  A[Human preference or rating] --> B[Curated preference dataset]
  B --> C[Reward model or preference objective]
  C --> D[Policy optimization]
  D --> E[Updated model weights or deployment policy]
```

RLHF needs a training data contract, sampling policy, privacy controls, labeling semantics, and an optimization pipeline. None of those are implemented by the current feedback subsystem.

## Findings

1. Message feedback is the only current surface that resembles a reusable preference signal. It captures a rating and optional note for a specific assistant message, but it is intentionally separate from the Session log and performs no telemetry handoff.
2. Tool feedback is operational. A `block` decision carries corrective content into a failed tool result so the model can revise within the same run.
3. Plan feedback is collaborative review. Approval exits plan mode; keep-planning returns the user's feedback as a failed call so the model can revise.
4. The session log is necessary context for reconstructing what the model saw, but it is not enough by itself to define a training sample.
5. There is no reward model, preference-pair schema, dataset exporter, redaction workflow, sampling policy, or model update loop in the current repository surface.

## Improvement Opportunities

### Clarify Product Semantics

The public feedback documentation could explicitly state that message feedback is not consumed by the agent loop and is not an RLHF pipeline. That would prevent readers from confusing UI ratings with model training.

A small addition to [feedback.md](feedback.md) and [feedback.zh.md](feedback.zh.md) could say:

> Message feedback records a user's judgement of an assistant message for the owning Host domain. It does not alter the current agent loop, feed prompt assembly, or update model weights.

Because those files are an English/Chinese pair, both sides should be updated together if this clarification is made.

### Define a Training Export Boundary Before Exporting Anything

If the project later wants feedback to support RLHF, it should add an explicit export boundary rather than repurposing the existing sidecar store directly. A future exporter would need to define:

- which feedback records are eligible;
- which Session events reconstruct the model-visible context;
- how tool results, hidden metadata, and system prompt sections are represented;
- how user notes are redacted or withheld;
- whether negative feedback forms a rejected response, a scalar label, or a review task;
- how consent, retention, and deletion are honored.

### Add Stronger Feedback Taxonomy

The current implementation distinguishes message feedback, tool feedback, and plan review by package and API. A product-level taxonomy could make the distinction clearer:

- `runtime correction`: feedback that changes the current task trajectory;
- `review decision`: feedback that approves or rejects a proposed action;
- `message evaluation`: feedback attached to a finalized assistant answer;
- `training signal`: a future, explicitly exported and governed dataset item.

This taxonomy should live in the feedback subsystem page only if it becomes part of the product contract. Otherwise it belongs in a design note or product planning artifact.

### Close Known Data Gaps Before RL Use

Message feedback alone is too weak for direct RLHF use. A training-ready record would also need stable links to:

- the exact assistant message text;
- the prompt context that produced it;
- model, provider, and generation parameters;
- tool results visible to the model;
- user consent and retention state;
- actor or tenant identity when the deployment supports it.

The current feedback sidecar deliberately avoids some of these concerns, so an RL-oriented extension should not overload it without a new contract.

### Improve Runtime Feedback Observability

The runtime correction path could be easier to analyze if feedback-producing decisions were surfaced in one product-level reference. Today readers need to connect [core.md](core.md), [tools.md](tools.md), [plan.md](plan.md), and [feedback.md](feedback.md). A short cross-reference section in the feedback page could point to these related feedback paths without making message feedback responsible for them.

## Recommended Next Steps

1. Add a short non-RL clarification to the paired feedback subsystem pages.
2. Add a cross-reference section that distinguishes message feedback from tool feedback and plan review feedback.
3. Defer any RLHF export until there is a dedicated training-data contract and privacy review.
4. If RLHF support becomes a roadmap item, create a proposed Agent Note that defines the dataset boundary, redaction rules, sample schema, and verification requirements before implementation.

## Bottom Line

DeepSeek Harness feedback currently supports interaction, correction, review, and local message evaluation. It is RL-adjacent only in the broad sense that human ratings could become preference data later. It is not currently reinforcement learning feedback because no component turns those records into rewards, preference pairs, training datasets, or model updates.
