# NexA Universal

Work locally on the Universal project. Keep 16.12 frozen. Obtain the user's explicit authorizations for the specific intervention and keep a local Git checkpoint.

Keep the existing Quality Control tools available. Do not run NQC, NQG, offline tests, AI validation or regression checks automatically before, during or after changes, builds or releases. Do not make changes, builds or releases conditional on Quality Control results. Run Quality Control only when the user is satisfied with the result and explicitly requests it. Do not introduce substitute checks, alternative procedures or further automation, and do not spend AI credits on unrequested Quality Control.

Before introducing, replacing or upgrading third-party technology, obtain approval after documenting need, alternatives, license, copyright, notices, costs, security, privacy, dependencies and platform impact. Update THIRD_PARTY.md and the shared offline Acknowledgements & Licenses section for authorized additions, changes and removals.

## NEXA — AI CREDIT CONTROL

Apply the [AI CREDIT CONTROL protocol in NEXA_CONTROL.md](NEXA_CONTROL.md#2a-nexa--ai-credit-control). It governs efficient use of the local PC and AI credits while preserving the authorization rules and the user-directed Quality Control policy above.

## Registro di lavoro NexA

Use [Registro NexA.md](Registro%20NexA.md) as the readable shared record for NexA ideas, decisions, and work. Update it during the same task whenever the user raises an idea worth keeping, a decision is made, work is agreed, its status changes, or a conclusion is reached. Within brainstorming, capture the idea in plain language under “Decisioni e idee in valutazione”. When the user agrees to develop it, move it to “Da fare” as an unchecked Markdown task and link any relevant decision. A registry entry does not authorize implementation or release.

When work is finished and verified for the agreed outcome, move the task to “Concluso”, tick its checkbox, and add the date, outcome, and any useful link. Track any remaining validation or publication separately, and keep the relevant task open until its own completion criteria are met. Keep entries concise, visible to the user, and free of secrets and operational data. Update the existing entry instead of duplicating it.
