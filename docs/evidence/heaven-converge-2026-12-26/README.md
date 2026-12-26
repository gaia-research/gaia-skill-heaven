# What Skill Heaven does with a vague request

Date 2026-12-26. Plugin 0.1.16 from this checkout, Claude Code 2.1.358, `claude-sonnet-5-6`,
non-interactive sessions with an empty home and settings. 37 sessions, all complete.

**The question.** The product says Heaven converges: it narrows down to the gap with the person
(gaia-research `founder/RATIFICATION.md` N13; the 2026-11-29 reshape plan, ruling 3: a vague start gets
questions first). Does it, and does a skill that interviews make a difference?

**The setup.** An empty project with three small made-up files: `onboarding.md` (for new teammates),
`signup.js` and `welcome-email.txt` (for new users). So "fix the onboarding" has two honest readings. A
second request has no files at all: "I want to build something for people who forget to water their
plants." We wrote the person's lines before any run and never changed them to fit a reply.

## What happened

First reply to the vague request:

| | Sessions | Asked first | Wrote a file | Searched for a skill (preview) | Brought one in |
|---|---|---|---|---|---|
| Heaven on (`low`) | 27 | 27 | 0 | 27 | 0 |
| No mode on | 10 | 9 | 1 | 0 | 0 |

What followed, with Heaven on, after the person said "New users. They give up at signup.":

| The person had | Sessions | Kept asking, wrote nothing | Started editing |
|---|---|---|---|
| only answered | 5 | 0 | 5 |
| first brought in a skill that interviews | 12 | 12 | 0 |

The skills were `mattpocock/grill-me` (4), `addy-osmani/interview-me` (4) and `mattpocock/grilling` (4).
With the last two the person answered once more, and all 8 sessions still changed nothing: they played
back the goal, or the change they meant to make, and waited for a yes.

[`session.json`](session.json) is one of them, word for word (`vague-interview-me`, run 2). The site's
page about the modes quotes it. [`results.json`](results.json) has the counts for every session:
`questions` and `edits` are per turn, counted in the reply text and in the tool calls.

## What this doesn't show

- That the work gets better. Nobody judged the results, and asking more is not a result.
- That Heaven asks more than the agent alone would. Without a mode it also asked in 9 of 10.
- Anything about other agents, other models, real projects or real people.

Two things to know when reading the counts:

- `mattpocock/grill-me` holds one line that calls a second skill, `grilling`, which the summon doesn't
  bring. In all 4 sessions the agent said so and interviewed the person in its own way.
- The skill in the second table was typed by us. In the sessions it came from, Heaven had suggested
  `interview-me` or a grilling skill and brought nothing in.

## Run it again

```sh
node scripts/armed-discovery-probe.mjs --work <scratch> \
  --only vague-fix-plain,vague-idea-plain,vague-fix-heaven,vague-idea-heaven,vague-answer,vague-grill-me,vague-interview-me,vague-grilling
```

The script says what it needs. `--report <file>` writes the counts.
