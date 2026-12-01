# Adapter Capabilities Schema

Every host adapter under `adapters/<host>/` MUST provide a `capabilities.json` matching this contract so `core/` and operators know the exact assurance boundary without guesswork.

```json
{
  "schemaVersion": 1,
  "adapter": "codex",
  "sessionIdPrefix": "codex",
  "degradationLevel": "L2-telemetry-and-handoff",
  "capabilities": {
    "sessionIdentity": "native-env",
    "telemetry": "rollout-jsonl",
    "autoHandoff": "native-spawn-or-manual",
    "approvalInterception": "native-approval",
    "structuredQuestionUI": "markdown-options",
    "toolHooks": false
  },
  "assuranceLayers": {
    "skillInstructions": true,
    "stateCliGate": true,
    "hostInterception": "partial-native-approval"
  },
  "notes": "Reads CODEX_THREAD_ID / CODEX_SESSION_ID and rollout JSONL; falls back to L1 manual continuation when telemetry or native spawn is unavailable."
}
```
