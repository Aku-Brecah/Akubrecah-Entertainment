## Summary
- What changed and why:

## Security & Cross-Repo Impact
- [ ] Verified `main` branch protection & PR checks
- [ ] Confirmed zero secrets or `.env` files committed
- [ ] Verified KRA Partner API HMAC signing, replay protection, and activation gating

## Verification Evidence
- [ ] `npm run prisma:validate`
- [ ] `npm run lint -- --quiet`
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`

## Rollback Plan
- Revert branch merge or suspend partner link via `kra-admin.akubrecah.com` -> **Enterprise API Links**.
