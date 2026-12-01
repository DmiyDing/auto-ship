# <Goal>

- **Checkout:** `<absolute-checkout-path>`
- **Candidate:** `head=<sha>` `dirty=<true|false>` `digest=<sha256>`
- **Delivery Gate:** `<local-candidate|patch|pr|merge>`
- **Owner / Phase:** `<host:session-id>` / `<phase>`

## Task Brief
- **Scope:** `<allowed modules/files>`
- **Acceptance:** `<verifiable criteria>`
- **Prohibitions:** `<non-goals / forbidden actions>`
- **Stop Points:** `<explicit stop conditions>`

## Verified Evidence, Budget & Effects
- **Passed checks / reviews:** `<receipt pointers>`
- **Cumulative budget:** `requests=<n>/<max>`, `steps=<n>/<max>`, `autoHops=<n>/<max>`, `reviewAttempts=<n>/<max>`
- **External effects:** `<none | id: status>`

## Next Action
1. `<first concrete, safe action>`
2. `<remaining verification/delivery step>`
