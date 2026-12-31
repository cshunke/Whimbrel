# AI focuses on AI Moments, not a general chat assistant

Users found the in-app AI low-value: it was spread across seven entry points, rarely present at the moments they actually got stuck, and its output was replaceable by pasting a diff into an external chat. We are validating AI as a differentiator by concentrating on two **AI Moment**s — resolving SVN text conflicts (whole-file merge from `.mine`/`.rOLD`/`.rNEW` plus the working file, diff preview, one-confirm apply and `svn resolve --accept working`) and an in-place **Guide** grounded in a curated feature index — keeping the other AI entry points but not investing in them, and demoting the chat panel.

**Considered Options**: broaden the general chat assistant and improve model quality (treats the problem as capability, not value); a standalone onboarding tutorial or encyclopedia Q&A; per-hunk conflict suggestions.

**Consequences**:
- All AI output shares a hard output contract: conclusion first, default at most 5 bullets or 150 characters, one sentence per item, cite `file:line`, no pleasantries or restating the question; detail is collapsed by the UI.
- Conflict AI is scoped to text content conflicts; tree, binary, and property conflicts stay manual.
- The curated feature index must be updated alongside user-facing features or **Guide** answers go stale.
- Value is validated by two weeks of dogfooding on a real SVN **Workspace**; if neither a conflict merge is adopted in one confirmation nor a **Guide** answer unblocks a task, AI is demoted to an optional extra.
