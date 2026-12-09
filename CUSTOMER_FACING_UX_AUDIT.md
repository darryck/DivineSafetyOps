# Divine SafetyOps — Customer Workflow UX Audit

## Scope
This audit reflects the current customer-facing build after the workflow-first and verified-training revisions. The backend architecture remains Cloudflare Workers + D1 + Workers KV; this document evaluates only what a customer should see and how a safety job moves through the product.

## Normal information architecture
Normal signed-in navigation is intentionally small:

1. **Home** — only the work that needs attention and the next actions that matter.
2. **Safety Work** — the single operational queue for reports, inspections, incidents, corrective actions, compliance work, permits, JSA/JHA, drills, and exceptional follow-up.
3. **People & Training** — team access, required training, completion evidence, verification, qualifications, and renewals.
4. **Programs** — secondary setup and record libraries for policies/SOPs, inspection configuration, equipment, chemicals/SDS, emergency readiness, high-risk work, compliance, incident/OSHA records, contractors, environmental/DOT, and trends.

A compact **Settings** destination exists for the small set of customer-owned settings. Implementation, readiness, acceptance, deployment, onboarding, integration internals, security internals, and audit tooling are not part of normal customer navigation.

## Core daily workflow
The primary safety lifecycle is:

**Something happens → Review → Act → Verify → Close**

Safety Work is the operational center. A user should not need to decide whether a hazard belongs in a task module, corrective-action module, incident module, inspection module, or compliance module before they can act. Source records retain their specialized data, but the next action is surfaced in the same queue.

Examples:
- Employee reports a hazard → supervisor/safety manager reviews risk → corrective action is assigned when needed → evidence is attached → independent verification closes the work.
- Inspection becomes due → inspector completes the checklist → a finding creates controlled corrective work → evidence and verification close it.
- Incident is recorded → investigation/recordability work is completed → corrective work is linked → OSHA records remain available when applicable.
- JSA/JHA, permits, emergency drills, and compliance obligations appear in Safety Work while active rather than requiring users to monitor separate dashboards.

## Organization settings
The **organization identifier is backend-owned**. Customers can change the display name of their organization, but the internal identifier/routing key is not displayed or editable in customer UI. This prevents customers from accidentally changing a value used for links, routing, or integration identity.

## Training — documented, completed, and verified
Training is treated as a controlled safety record, not a generic form.

The workflow is:

**Document → Assign → Complete → Verify**

A course can have actual source material attached (training document, procedure, slide deck, quiz, instructor guide, roster template, or other approved material). An employee completes the assignment and supplies the required acknowledgment, score, and/or completion evidence. An authorized verifier then verifies the training.

Verification is enforced in the backend: an assignment cannot be moved to **Verified** unless actual course documentation exists. The UI shows the training material and the verification path so a manager is not approving an empty shell record.

## Safety Assistant
Safety Assistant is no longer a navigation destination. It is a persistent lower-right floating assistant control using a recognizable **robot wearing a yellow safety hard hat**. Opening it overlays assistance without taking the user away from the safety workflow.

## Reducing “basic form” screens
Configuration forms are secondary to the job being performed.

- Program pages default to current state/history and next actions.
- Program configuration forms are placed behind deliberate **Change setup** controls.
- Equipment and chemical detail screens begin with an explicit **Next action** and place editing, inspection, maintenance, SDS, and review forms behind purposeful action drawers.
- Documents & SOPs defaults to acknowledgments, reviews requiring attention, and the controlled document register instead of zero-value metric cards and repeated CTAs.
- Corrective action, inspection, incident, emergency, and high-risk-work records remain available for specialized evidence/history, but active work is surfaced through Safety Work.
- Generic standalone tasks are de-emphasized; source-linked work remains attached to the record that caused it.

## Browser navigation
Customer page navigation uses URL-backed browser history. Normal navigation writes `history.pushState`, and `popstate` restores the requested page without creating a new history entry. The automated usability check exercises the sequence Home → Safety Work → Programs → Back → Safety Work → Back → Home → Forward → Safety Work.

## Role behavior
Navigation and actions remain permission-aware. Employees do not receive manager/admin actions they cannot perform. Managers and owners can reach program configuration when needed without having those controls dominate the daily workflow.

## Customer-facing acceptance criteria for this revision
- Four normal destinations plus compact Settings.
- No customer-editable organization identifier.
- No implementation/deployment/acceptance/onboarding tooling in customer navigation.
- Safety Work is the single operational queue.
- Training verification requires actual documented training material.
- Safety Assistant is a floating robot-with-hard-hat control, not a text navigation item.
- Program and record configuration is secondary to next-action workflow.
- Browser Back/Forward works across customer pages.
- Empty states tell users what to do next.
- No Cloudflare/D1/KV/internal release language appears in normal customer UI.
