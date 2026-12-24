## Summary

Describe the change and which development phase it belongs to (e.g., Phase 1 — Desktop Foundation).

## Checklist

- [ ] Matches the approved Phase 0 architecture and does not introduce unapproved changes.
- [ ] Database schema changes include a versioned, transaction-safe SQLite migration.
- [ ] No secrets, API keys, `.pfx` certificates, or real `.db` files are committed.
- [ ] Arabic RTL and English LTR layouts verified.
- [ ] Light and dark themes verified.
- [ ] TypeScript type check (`npm run lint`) and build (`npm run build`) pass.
- [ ] Security and organization-isolation impact reviewed.

## Verification Notes

Paste actual command output or note any tests that could not be executed in the current environment.
