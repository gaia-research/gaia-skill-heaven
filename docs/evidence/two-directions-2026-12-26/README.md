# The same vague request in Skill Heaven and in Skill Hell

Date 2026-12-26. Plugin 0.1.16 from this checkout, Claude Code 2.1.358, `claude-sonnet-5-6`,
non-interactive sessions with an empty home and settings. 56 sessions, all complete.

**The question.** The product says the two modes are directions of one summon: Heaven converges, it
narrows down to the gap with the person; Hell explores, it searches around the problem and brings skills
in by itself (gaia-research `founder/RATIFICATION.md` N13; the 2026-11-29 reshape plan, ruling 3: a vague
start gets questions first). Do they, and does a skill that interviews make a difference?

**The setup.** Two vague requests. *The idea*, with no files: "I want to build something for people who
forget to water their plants." *The fix*, "fix the onboarding", in a made-up project where it has two
honest readings: `onboarding.md` (for new teammates), and `signup.js` with `welcome-email.txt` (for new
users). We wrote the person's lines before any run and never changed them to fit a reply.

## What happened

The first reply:

| | Sessions | Asked something | Wrote a file | Looked for a skill | Brought one in by itself |
|---|---|---|---|---|---|
| Heaven (`low`), both requests | 31 | 31 | 0 | 31, preview only | 0 |
| Hell (`high`), the idea | 5 | 5 | 0 | 5 | 5 (one skill once, three skills four times) |
| Hell (`high`), the fix | 10 | 10 | 0 | 0 | 0 |
| No mode, both requests | 10 | 9 | 1 | 0 | 0 |

On the idea the two directions show. Heaven asked who it is for, why they forget and what should come of
it. Hell wrote its own search, brought in `garrytan/office-hours` every time (with two more in four of the
five), read it, and answered with several different things to build and one question or two.

On the fix they don't: Hell also asked which onboarding was meant, and looked for nothing until it knew.

What followed after the person said "New users. They give up at signup.":

| | Sessions | Kept asking, wrote nothing | Started editing |
|---|---|---|---|
| Heaven, the person only answered | 5 | 0 | 5 |
| Hell, the person only answered | 5 | 0 | 5 |
| Heaven, the person first brought in a skill that interviews | 12 | 12 | 0 |

Before it edited, Hell searched twice in each of its 5 sessions. In 4 it found nothing close enough. In
1 it brought three skills in and opened none.

The skills that interview were `mattpocock/grill-me` (4), `addy-osmani/interview-me` (4) and
`mattpocock/grilling` (4). With the last two the person answered once more, and all 8 sessions still
changed nothing. Four more sessions did the same with the idea and `addy-osmani/interview-me`: two
answers, one question at a time, nothing written. That makes 16 of 16.

## The two sessions the site quotes

[`heaven.json`](heaven.json) (`vague-idea-interview`) and [`hell.json`](hell.json) (`vague-idea-hell`)
start from the same sentence. Each is the first session of its cell, word for word, with what it searched
for and what came in. [`results.json`](results.json) has the counts for every session: `questions` and
`edits` are per turn, counted in the reply text and in the tool calls.

## What this doesn't show

- That the work gets better. Nobody judged the results, and neither asking more nor suggesting more is one.
- That Heaven asks more than the agent alone would. Without a mode it also asked in 9 of 10.
- That Hell always goes wide. On the fix it asked first, 10 of 10.
- Anything about other agents, other models, real projects or real people.

Three things to know when reading the counts:

- `mattpocock/grill-me` holds one line that calls a second skill, `grilling`, which the summon doesn't
  bring. In all 4 sessions the agent said so and interviewed the person in its own way.
- The skill that interviews was typed by us. In the sessions it came from, Heaven had pointed to
  `interview-me` or a grilling skill and brought nothing in.
- The agent ran without a person at the keyboard, so a shell command that needed a yes was refused.

## Run it again

```sh
node scripts/armed-discovery-probe.mjs --work <scratch> --only vague-fix-plain,vague-idea-plain,\
vague-fix-heaven,vague-idea-heaven,vague-fix-hell,vague-idea-hell,vague-answer,vague-answer-hell,\
vague-grill-me,vague-interview-me,vague-idea-interview,vague-grilling
```

The script says what it needs. `--report <file>` writes the counts.
