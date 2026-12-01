Use auto-ship for engineering delivery. Read `.agents/skills/auto-ship/SKILL.md` before editing.
Run one `node .agents/skills/auto-ship/runtime/core/bin/auto-ship.mjs startup --cwd . --request "<request>"` call.
Use checkpoint with CAS revision, head + digest binding and displayBanner. Never load historical tasks for new work.
Follow light/standard reviewPolicy; reuse verified receipts, never rerun passed full suites in review.
Block only real P1/P2 defects; style is non-blocking P3. Record reviewerRequests and show final displayBanner.
This bridge is L1-cli-enforced: rules cannot intercept tools or guarantee host completion.
