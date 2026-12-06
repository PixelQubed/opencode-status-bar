# Roadmap

| Milestone | Outcome | Exit evidence |
| --- | --- | --- |
| M1 Candidate | Bar, widgets, detail views, settings and passive capture working in an isolated Desktop | `bun run check` passes; rendered checks recorded in [qualification.md](qualification.md) |
| M2 Live telemetry | Header and frame parsers confirmed against real OpenAI, Claude and Antigravity traffic, with the owner's credentials, in the owner's session | Captured header names and values (redacted) per provider; parser fixtures updated from them |
| M3 Packaging | `pack` and `verify-pack` scripts on the Extension Manager pattern; tarball installs standalone with its peers | Packed contents listed; standalone load reported active in an isolated profile |
| M4 Polish | Localisation catalogue beyond English; screen-reader and keyboard review; high-contrast and zoom checks | Accessibility notes and screenshots at 100 % and 200 % zoom |
| M5 Release | Version, changelog, licence notices, publication on the owner's instruction | Owner approval; published package verified by a clean install |

Out of scope unless the owner asks: authenticated usage polling, private provider endpoints, reading credentials.
