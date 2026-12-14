# How the learned model works

Code: `server/src/services/learningModel.js`. Tests: `server/tests/learning.test.js`.

## What it learns

The model learns one fact per alert signature (`service::alertname`): **do humans keep closing this as noise?** It does not learn how to fix anything. When the answer is a clear yes, it takes that alert type off the on-call queue. Everything else stays with humans.

## How it learns

Every human resolve records an outcome for each signature in the incident:

| How the human resolved | Outcome |
|---|---|
| "Resolve: noise" (`{ "reason": "noise" }`) | `noise` |
| "Resolve: fixed", or no reason given | `fixed` |

A resolve without a reason counts as `fixed`. Clicking "resolve" without thinking can never teach automation.

The model's own resolves record nothing, so the model cannot train itself.

Each policy keeps its last 10 outcomes. Its status is:

- **active** when the last 3 outcomes are all `noise` **and** at least 80% of the last 10 are `noise`;
- **learning** otherwise.

So one `fixed` outcome demotes an active policy at once. The policy must earn 3 `noise` outcomes in a row to become active again.

Why these numbers: 3 in a row means one careless click cannot automate anything. 80% stops an alert type that is real half of the time from being automated by a lucky streak. They are judgement calls, not tuned on real data. They are constants (`MIN_NOISE`, `MIN_NOISE_SHARE`, `RECENT_WINDOW`) at the top of the file.

## How it acts

The model runs every time an alert joins an incident. It acknowledges the incident only if all of these hold:

1. No human has acked or resolved it, and the model was never overridden on it.
2. The incident is not `critical`.
3. **Every** signature in the incident has an active policy.

When it acts, it stores a one-line reason (for example "Auto-acknowledged: node-7::NodeHighCPU was closed as noise 3 of the last 3 times"). The incident page shows that reason. When all of the incident's alerts resolve, the model resolves the incident.

If a `critical` alert, or an alert type without an active policy, joins an incident the model is handling, the model **hands it back**. The incident goes back to `open` and manual, with no ack time. The model does not touch it again.

The model never takes over an incident a human is already working on, even if its policy becomes active later.

## How a human corrects it

- **Resolve: fixed** on any incident with that alert type demotes the policy. That includes an incident the model is handling.
- **Forget** on the Learned model page deletes the policy. The model starts learning that alert type from zero.

## Decision code is pure

`evaluatePolicyStatus` and `decideForIncident` do not touch the database. They hold all the rules, so the rules can be tested and read on their own. The database functions (`recordOutcome`, `applyModel`, `onAlertResolved`) only load data, call them, and write the result. Every write has a status filter, so a human clicking at the same moment always wins.

## Known limits

- Signatures must match exactly. A renamed alert or a new `service` label starts from zero.
- The model trusts the human's "noise" label. A careless operator can still teach it, but never for `critical`, and one "fixed" undoes it.
- Demoting or forgetting a policy does not hand back incidents the model is already handling. The next alert that joins one does, or a human can resolve it as "fixed".
- MTTA and MTTR on the Overview leave out incidents the model acknowledged, so they measure human response only.
- No grace period before auto-resolve. If the alert fires again after the incident resolves, the model judges a new incident.
