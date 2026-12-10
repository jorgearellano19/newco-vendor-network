# Loom script (6-8 min, English)
**0:00-2:00 Client handoff** (speak to the client, not the reviewer)
- Problem solved: messy packet -> reviewed, trustworthy vendor record.
- What staff do now: paste, review AI draft with source quotes + flags, verify credentials, approve.
- What is guaranteed: AI can't approve; vendor can't see others; expired/unverified credentials block approval; prices are never invented.
- What is NOT done (honest gaps) and next 3 priorities.
**2:00-3:30 Happy path** VN-001: intake as vendor A -> staff review -> verify license+insurance -> approve -> approved list (pricing lines intact).
**3:30-4:45 Product agent** Show LIVE vs SIMULATED label, the trace (model chose check_expiry, then submit), flags on VN-003 (conflict), prompt-injection packet ignored.
**4:45-5:30 Model failure fallback** FORCE_EXTRACTOR_FAILURE=true -> manual form -> save -> approve path still works.
**5:30-6:30 Correction + before/after** VN-003 v1 mistake -> reviewer correction row (original, corrected, source, reason, actor, time) -> v2 rerun. State what remains unproven.
**6:30-7:30 Tests** run `npm test` live, name the 3 outcomes. 
**7:30-8:00 Key tradeoff** e.g. derived credential status + staff-only editing (simplicity/safety) vs vendor self-service editing.
Checklist: no secrets on screen, no real data, keep under 8:00.
