# Learning plan

Ian, Dec 29, 2026: keep perfecting the learning environment, "ways users are engaging with the exercises, exams etc", add "a good amount of questions and having them show an example so users can understand the situation of the questions and keep improving that whole learning idea".

This plan is finite. It says what good looks like, what was measured on Dec 29, what was built that day, and what is left with a date for each part. The daily runs work through it (days 19 to 31 of `docs/DEVICE-ROTATION.md`) and sign off each part in `docs/PERFECTED.json`.

## The loop every learner goes through

1. **Understand.** See a real situation: a short story, a picture of the network, the facts.
2. **Watch one.** A similar problem solved step by step. Offered, never forced.
3. **Try.** Answer the question, or do the exercise.
4. **Find out why.** Why the right answer is right, and why the one you picked is not.
5. **Do it.** Open the same network in the builder and change something.
6. **Come back.** What went wrong returns until it goes right.

## What was measured on Dec 29, 2026

| Finding | Number | State |
|---|---|---|
| Questions that start from a network the learner can see | 0 of 320 | 79 added, on 20 networks |
| Questions with a worked example | 0 | all 399 (one example per topic, 37 topics) |
| Questions that say why each wrong answer is wrong | 0 | all new ones; 302 old ones left |
| Wrong answers remembered for later practice | no | done, per track |
| A topic drill always gave the same first 12 questions | yes | fixed: situations and unseen questions first |
| An exercise ends without checking what was learned | yes | fixed: "Check yourself", up to five questions |
| The right answer is the longest choice (chance is about 25%) | 230 of 281 | open, exam days |
| Banks short of 120 questions at blueprint weight | 4 of 5 tracks | open, exam days |
| Cisco starts CCNA v2.0 on February 3, 2027 | no track yet | open, day 31 |

## What is left, and when

| When | Work | Done when |
|---|---|---|
| Jan 5 to 9 (days 19 to 23) | One exam track a day: fix giveaway answers, add reasons for wrong answers, fill the domains that are short | `scripts/rotation.ts` shows 0 short, 40% or less, 0 reasons missing, and the blind check agrees on every question |
| Jan 10 (day 24) | Exam Center: study, timed, review, practise again, phone, keyboard | its seven checks pass |
| Jan 11 to 15 (days 25 to 29) | The 67 exercises, 13 or 14 a day | each passes the seven exercise checks |
| Jan 16 (day 30) | Day one, build guides, Protocol Lab, Academy, drills, Memory Arcade | each passes the five lesson checks |
| Jan 17 (day 31) | CCNA v2.0 as its own track `ccna-200-301-v2`; the v1.1 track stays for paused exams and history, and says that it is the older version | live before February 3, 2027 |

A day that does not finish leaves its open points in the ledger and the next cycle takes them up. The CCNA v2.0 track has a fixed date: if day 31 does not finish it, the following runs do it first.

**CCNA v2.0** ([Cisco's topic list](https://learningnetwork.cisco.com/s/ccna-v2-exam-topics)) has five domains and asks mostly for troubleshooting from real output, so most of its questions should be situations. New next to v1.1: OSPFv3, reading HSRP and VRRP status, DNS record types, AAA with TACACS+ and RADIUS, SFTP and SCP, storm control, RA guard, Ansible, and agentic AI in operations. A copy of Cisco's PDF gives the weights 25, 25, 20, 20 and 10 percent; confirm them on Cisco's own site when the track is built.

**Arista** now certifies by learning track with the levels Associate, Specialist, Professional and Expert ([overview](https://www.training.arista.com/hubfs/Guides/Arista%20Academy%20Enhanced%20Certification%20%26%20Recertification%20Overview.pdf)); its older level exams ended on December 31, 2025. The two Arista tracks say so. On days 22 and 23, check whether Arista publishes topic lists for the new exams and match the domains to them. If it does not, say that the domains are ours.

## Checks

**Exercise** (`exercise:<id>`)
- `story`: the first screen says who has which problem and what will work at the end, in words a beginner knows.
- `truth`: commands, output and claims match the vendor's documentation, and the lab does what the text says.
- `works`: every task can be finished by hand and with the model answer; a wrong attempt gets a message that names what is wrong.
- `help`: the hint points to the next thing to look at without giving the answer; the model answer explains why.
- `check-yourself`: the questions at the end (three to five) are about this exercise and at its level. Some exercises have only one or two today; write the missing ones.
- `keyboard-phone`: usable by keyboard and at 390 px.
- `proof`: unit test, Chromium at both sizes, checker GO.

**Lessons** (`lessons:<part>`): `truth`, `works` and `keyboard-phone` as above; `next-step`: every end screen offers one clear next step, and leaving half-way loses nothing.

**Exam tracks**: `docs/DEVICE-ROTATION.md`, "Exam days", plus the two below.

## Writing a question

1. **Start from a situation** in `src/learn/situationBoards.ts` (add one if none fits; at most five questions each). It is built on the simulator from real commands. The story says who has which problem in two to four plain sentences. The facts give what is needed and nothing that answers a question.
2. **Exhibits are real output.** Set `shows` to the device and command; `tests/situations.test.ts` runs it and compares. If the simulator prints something a real device would not, fix the simulator or choose another command.
3. **Prove the answer on the board.** If the answer says "this repairs it" or "this happens then", do it in the test. On Dec 29 this found six places where the simulator was wrong.
4. **Every wrong choice is a mistake people really make,** about as long and as specific as the right one, and `whyNot` says in one or two sentences why it is wrong.
5. **Tips teach the method.** They never contain the answer.
6. **One idea per question, plain words,** short sentences. Explain a term at its first use, or put it in the facts.
7. **A new topic needs a worked example** in `src/learn/workedExamples.ts`, with other numbers than any question.
8. Original work only; ids are permanent (rules 4 and 5 of the exam days).
