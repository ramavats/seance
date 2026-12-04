# Submission checklist. Deadline: Fri Dec 4, 2:00 PM Pacific. No late entries.

## Now
- [ ] Save a Devpost draft ("Enter a Submission"), category **Resurrection**
- [ ] Request Kiro credits if you haven't (see the Resources tab)
- [ ] Create a public GitHub repo, push, and check that the GPL-3.0 licence shows in the About section
- [ ] Check that `.kiro/` is in the repo and NOT in .gitignore

## Build (until 9:00 AM PT, then stop)
- [ ] seance-mcp tasks 1–4
- [ ] differential-testing tasks 1–4
- [ ] playground tasks 1–3, then deploy (task 5)
  - Deployed and live at <https://ramavats.github.io/seance/>; the workflow republishes on every push to `master`. Outstanding by hand: paste the URL into the Devpost draft ("Try it out").
- [x] Rehearse: Kiro rebuilds pumpkin pricing while consulting the capsule (seance-mcp task 6)
  - Done: `src/replacements/pumpkin-pricing/index.ts` agrees on 14,000 inputs across five seeds. Call log in `docs/BUILD-LOG.md` ("Rehearsal tool-call log").

## 9:00–12:00 PT
- [ ] Playground visual pass (playground task 4)
- [ ] Demo video under 3:00, public on YouTube, no copyrighted music
  - 0:00 "Agents create orphaned code faster than people ever did."
  - 0:20 The dead pumpkin spreadsheet; the capsule
  - 0:50 Naive rewrite: unit tests pass, the séance fails (damageCredit -41 vs -40, order 14 at seed 42)
  - 1:30 Ruling card: the negative total, reproduce or fix?
  - 2:00 Kiro rebuilds while calling ask_the_dead; the hook stays green
  - 2:40 How Kiro was used, and the playground URL
- [ ] Description and "How Kiro was used" write-up (from docs/BUILD-LOG.md)

## 12:00–13:30 PT
- [ ] Blog post, publicly published, saying it's written for Kiroween 2026
- [ ] Social post starting with #KiroweenHackathon26
- [ ] Add both URLs to Devpost
- [ ] Submit by 13:30, not 13:59
