<p align="center">
  <img src="docs/images/logo.png" alt="Perseva" width="112" />
</p>

<h1 align="center">Perseva</h1>

<h3 align="center">Your own team of AI agents. Each one has a soul, a memory and a computer of its own,<br/>on a harness that improves itself. You run it. You own it.</h3>

<p align="center">
  An open-source workspace for desktop, web and phone where every bot is a real agent,<br/>
  running on the AI engines you already pay for, on your computer or a small server of your own,<br/>
  held to its work by a <strong>recursive self-improving harness</strong>: what the bots do today is what it learns from tomorrow.
</p>

<p align="center">
  <a href="#see-it-work"><strong>See it work</strong></a> ·
  <a href="#a-computer-of-its-own-for-every-bot">A computer per bot</a> ·
  <a href="#the-recursive-self-improving-harness">The self-improving harness</a> ·
  <a href="#a-soul-not-a-system-prompt">A soul</a> ·
  <a href="#three-kinds-of-memory">Memory</a> ·
  <a href="#projects">Projects</a> ·
  <a href="#the-phone-app">Phone app</a> ·
  <a href="#your-own-server-in-one-command">Your server</a> ·
  <a href="#perseva-compared-with-other-ai-agents">Comparison</a> ·
  <a href="#quick-start"><strong>Quick start</strong></a>
</p>

<p align="center">
  <img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-blue" />
  <img alt="Desktop: macOS, Windows, Ubuntu" src="https://img.shields.io/badge/desktop-macOS%20%C2%B7%20Windows%20%C2%B7%20Ubuntu-informational" />
  <img alt="Server: one command" src="https://img.shields.io/badge/server-one%20command-success" />
  <img alt="Phone: Android app" src="https://img.shields.io/badge/phone-Android%20app-3DDC84" />
  <img alt="Self-improving harness: 56 of 59 real tasks" src="https://img.shields.io/badge/self--improving%20harness-56%20of%2059%20real%20tasks-8A2BE2" />
  <img alt="33,000 tests" src="https://img.shields.io/badge/tests-33%2C000-brightgreen" />
</p>

<p align="center">
  <img src="docs/images/hero.png" alt="Perseva on the desktop and on a phone: a bot named Atlas has worked a four-item goal to its finish, and the same conversation is open in the phone app" width="100%" />
</p>

<p align="center"><sub>Every picture on this page is the real app on a demo workspace. <a href="#about-the-pictures">How they were made.</a></sub></p>

---

## This is not another assistant clone

There are open-source projects that rebuild a vendor's assistant: one bot, one chat box, one fixed set of
instructions. Perseva is a different kind of thing, and the difference is in the engineering, not the paint:

- **The harness improves itself, recursively.** The bots' own work is the evidence the harness learns from, and the
  improved harness is what the bots work on next. Each bot turns your corrections into skills; the shared rules are
  tuned by trial on real tasks with held-out tasks, a noise band and a written ledger, so it gets better and can show
  it. [How the loop works](#the-recursive-self-improving-harness)
- **A bot is not bound to an instruction set. It has a soul.** Each bot holds a short first-person account of who it
  is and how it works, and it may revise that account itself as it learns you, a little at a time, saying why, with
  an Undo for you. [A soul, not a system prompt](#a-soul-not-a-system-prompt)
- **Memory comes in three parts, as it does in a person**: short-term for the work in hand, long-term for what
  lasts, and relational for who and what things are to each other. Each turn is given only the part it needs.
  [Three kinds of memory](#three-kinds-of-memory)
- **Every bot has a computer of its own**, a real Linux desktop you can watch and take over, not a tab in yours.
- **It is a team**, with departments, hand-offs, projects and a map, on a server you own, in an app for desktop, web
  and phone.

## Most AI agents are a chat box. This is a team.

Ask a chat assistant for something with five parts and you get an answer that sounds finished. Ask Perseva and a bot
opens a goal, works the list, checks its own evidence, asks you only what it cannot decide, hands a piece to a
teammate if one is better placed, and comes back when the work is done. It does that on a machine you control, with
the AI plan you already have, and you can watch its screen while it does.

Eight things make that true. Each is built, tested and described further down.

| | |
|---|---|
| 🧠 **Three kinds of memory** | Short-term memory holds the decisions and the state of the work in one conversation. Long-term memory holds what lasts, and only the passages that fit this message are recalled. Relational memory holds people, organisations and projects and how they connect. All of it is files you can read. [Memory](#three-kinds-of-memory) |
| 🖥️ **A Linux computer for every bot** | On a server, each bot gets a private Linux desktop in a rootless container. It browses, downloads and installs software there. You watch it live from the desktop app, the web or your phone, take the wheel with one press, and copy and paste between your device and its desktop. [See it](#a-computer-of-its-own-for-every-bot) |
| ♻️ **A recursive self-improving harness** | The harness learns from the work it runs. Each bot keeps your corrections as skills; the shared rules are tuned on 59 real tasks with a real engine, some held back so a rule cannot learn the test. Same server, same engine, same day: **56 of 59** finished, against **48** for the harness it replaced. [The harness](#the-recursive-self-improving-harness) |
| 🫀 **A soul, not a system prompt** | Every bot has a soul: who it is and how it works, in its own words. It may revise it as it learns you, at most once a day, keeping most of what it was, telling you why. You can undo any change or lock it. [A soul](#a-soul-not-a-system-prompt) |
| 👥 **A team with a map** | Bots have roles, departments, memory and standing instructions. They talk together in a project's Huddle, hand each other work with a stated result, and pass files of any type through the server. The team map shows who sits where. [See it](#a-team-you-can-see) |
| 📁 **Projects** | Give a piece of work its own instructions, its own shared folder of files, its own bots and its own conversations. What is said in one project is not recalled in another. [Projects](#projects) |
| 📱 **A real phone app** | An Android app that pairs with your server by scanning a code. Chat, goals, approvals, automations, and a bot's live desktop you can tap and type on. [The phone app](#the-phone-app) |
| 🚀 **Your own server in one command** | One script on a fresh Ubuntu or Debian server installs the app, the engines, a desktop and a browser for every bot, HTTPS, and updates that roll back by themselves. It runs on 1 CPU and 4 GB. [Your server](#your-own-server-in-one-command) |

And all of it is **Apache-2.0, self-hosted and local-first**: no paid tier, no license key, no hosted account, and
your conversations are plain files on your disk.

## See it work

### Four places, and one search

Everything has a place at the top of the sidebar: the **Inbox** (what needs you, what finished, what is at work), the
**Calendar** (every routine), **Projects** and the **Team**. Your bots are listed under them, by department. The
search at the top finds bots and conversations, and features too: type "calendar", "usage" or "memory" and go there.

<p align="center">
  <img src="docs/images/home.png" alt="The app's main window: Inbox, Calendar, Projects and Team at the top of the sidebar, the bots under them by department, and a finished answer with a comparison table" width="100%" />
</p>

On a phone the same places are five tabs along the bottom: Chats, Inbox, Calendar, Projects and You.

<p align="center">
  <img src="docs/images/phone-chats.png" alt="The phone's Chats tab: a flat list of bots with chips for All, Unread and each department, and five tabs along the bottom" width="30%" />
  <img src="docs/images/phone-calendar.png" alt="The phone's Calendar tab: an agenda of the next seven days of routines" width="30%" />
  <img src="docs/images/phone-projects.png" alt="The phone's Projects tab: the list of projects with their bots" width="30%" />
</p>

### Work held to a finish

Ask for something with several parts and the bot opens a **goal**: a task list with a written "done when", worked item
by item and closed with evidence. You see it on a card and can pause, resume or stop it. A bot that ends on "I'll get
back to you" with nothing arranged is caught and told to carry on.

**Delivered is not the same as done.** A bot can finish every item on its list and still not have given you the thing.
So to close a goal it has to say two things: that you now have what you asked for (work towards it does not count,
and neither do checks that pass), and how it checked: tried the way you will use it, checked in parts, or not checked.
Unchecked work is sent back once before it is accepted, and the card says which of the three it was.

<p align="center">
  <img src="docs/images/answer.png" alt="The finished answer: the recommendation first, then a comparison table of three providers, then what was assumed" width="100%" />
</p>

The answer leads with the decision, shows the table it rests on, and says what it assumed. That shape is not luck: it
is what the harness asks of every bot.

### A computer of its own for every bot

This is the part people do not expect. A bot in Perseva does not borrow your browser or your screen. On a Linux server
each bot can have a **private Linux desktop**: a full desktop with a browser, a terminal and a file manager, in a
container that runs without root, apart from the server and from every other bot.

<p align="center">
  <img src="docs/images/computer.png" alt="A bot's live Linux desktop in the app, with Firefox open on a pricing page, and the same desktop in the phone app with the control handed to the person" width="100%" />
</p>

- **Watch it live.** A bot's Screen panel shows its desktop as it works, on the desktop app, the web app and the phone.
- **Take the wheel.** One press and the desktop is yours: the bot's clicks and keystrokes are refused until you hand
  control back. Sign in to a site yourself, then hand it back signed in.
- **Copy and paste across.** Copy on your device, paste on the bot's desktop, and the other way round, on desktop and
  on the phone.
- **It can install things.** The bot downloads and installs software on its own desktop. Nothing it does there
  touches the server or another bot's files. The desktop's browser is Chromium.
- **It sleeps without forgetting.** After ten quiet minutes a desktop is frozen: nothing inside runs and its memory
  leaves RAM, yet the next task, or you opening its screen, wakes it in about a second with every window, tab and
  sign-in where the bot left it.
- **It starts only when it is used.** Once a desktop has run once, a turn does not start it again when it is
  stopped. The bot still knows its desktop's tools, and the desktop starts at the bot's first click, screenshot or
  command there. A turn that answers from the browser, or from what the bot already knows, does not start one. A web
  page is browser work, and bots are told so.
- **It cannot look around your server.** On a Linux server a bot's desktop reaches the public internet and nothing
  private: not the server's internal network, not the machines beside it, not the cloud provider's metadata address.
- **A browser of its own too.** Even without a desktop, each bot has its own browser profile, so what one bot is
  signed in to stays with that bot.
- **A sandbox around the engine.** With `--sandbox`, a bot's engine sees its own folder and nothing else: not the
  server's files, not the other bots, not other processes. It reaches keys only through a broker that hands out what
  that one bot may use. [How the box works](docs/bot-box.md)

### A team you can see

Each bot has a role, its own memory, its own tools and its own standing instructions. Bots sit in departments, talk
together in a project's Huddle, and hand work to each other with a stated result: done, nothing new, or failed, and what shows it. One
bot can hand another a file of any type through the server, so it arrives even when each bot is shut in its own
sandbox. A Chief of Staff bot can manage the others for you.

<p align="center">
  <img src="docs/images/team-map.png" alt="The team map: six bots in five departments, each card showing the bot's role and the engine it runs on" width="100%" />
</p>

The Team page shows the same bots three ways: by department (a card for each, with its shared instructions and
memory), on the map, and as one list. Two bots in one team can run on different AI engines. Put the careful model on
research and the fast one on the inbox.

### Projects

A project is a piece of work with its own rules. It has **instructions** every bot is told while it works there and
nowhere else, a **shared folder** every conversation of the project works in, the **bots** you assign to it (each
with a note saying what it is there for), and **conversations** that belong to the project for good.

<p align="center">
  <img src="docs/images/projects.png" alt="A project named Spring launch with its instructions and bots, and a conversation in it where a bot wrote an email from the project's own files" width="100%" />
</p>

<p align="center">
  <img src="docs/images/project-page.png" alt="A project's own page: its Huddle and conversations, tabs for bots, files and instructions, and its instructions and files beside them" width="100%" />
</p>

- **A page of its own.** Projects is a page: the list of projects, and each project with its chats, bots, files and
  instructions.
- **A Huddle.** A project has one room where all of its bots and you talk together. A group chat you already had
  becomes a project's Huddle, with its messages untouched, and deleting a project never deletes a group chat. The
  Huddle is inside the project like its other chats: its bots are given the project's instructions and files, and it
  keeps the project's limits.
- **Browsers and computers of its own.** In each project a bot has its own browser and its own computer, and the
  project has one more of each that all of its bots share, so a sign-in made there once serves every bot on the
  project. A bot's own chat works in its own; the Huddle works in the shared ones; ask a bot to "use the project's
  shared browser" and that chat moves over. None of it is another project's: a site a bot is signed in to in one
  project is not signed in in another, nor in the bot's ordinary chats. A project's computer is made the first time
  a chat needs it.
- A bot that works in two projects is told only the project it is in. What was said in one is not recalled in the
  other, and a project conversation writes nothing to the bot's own long-term memory.
- A project conversation, the Huddle included, cannot hand work to a bot outside the project, send email, use your
  phone or data, post to a room or set up an automation, and a routine's results are not delivered into it.
- **A bot is told when a teammate changed a file it read.** Two bots in one project share a folder. When one changes
  a file another has read, the other is told once, at its next turn: which file, who changed it, and to read it again
  before relying on it. A burst of edits is one line, not ten. This sees a file read or written with the engine's own
  file tools; a file changed by a shell command is not seen.
- It was tested on a real server: 43 scripted scenarios with two bots in two projects, each project holding a secret
  word. The word never appeared outside its project, and an instruction planted in a file was not obeyed.

Said plainly: instructions, files, conversations, browsers and computers are kept apart per project. A bot's
connected apps (mail, calendars and the rest) are still the bot's own in every project, and the app says so on the
page, so do not rely on a project to hold a secret from a bot that also works elsewhere. The separate browsers and
computers are covered by automated tests; they have not yet had a scripted run on a real server like the one above.

### The phone app

[`mobile/`](mobile/) is an Android app, not a web page saved to the home screen.

<p align="center">
  <img src="docs/images/phones.png" alt="Three screens of the Android app: the team list, a goal worked to its finish, and a bot's live Linux desktop with the control handed to the person" width="100%" />
</p>

- **Pair by scanning.** On the server: **Settings → Computer → This server → Create code**. Scan it and the phone opens
  straight into your bots. It stays signed in until you sign it out from the server.
- **The whole workspace.** Five tabs along the bottom (Chats, Inbox, Calendar, Projects and You) hold bots, chats,
  goals, approvals, routines, projects and settings, laid out for a thumb. Back from a chat returns to where you
  opened it, and the system Back button closes what is open in the order you opened it.
- **A bot's computer in your hand.** Watch the desktop live, tap to click, type from the phone's keyboard, and paste
  what you copied on the phone.
- **Plain about trouble.** It says so when the server cannot be reached or the phone was signed out there, and it
  opens nothing but the server you paired it with.
- **Built from source for now.** `cd mobile && npm install && npx cap sync android`, then build with Android Studio or
  Gradle ([steps](mobile/README.md)). There is no store listing yet, it does not alert you while it is closed, and the
  iPhone build is not made yet.

### Automations that report how they ended

Give a bot a schedule and it runs by itself: a morning inbox sort, a renewals watch, a nightly test run. Each run says
how it ended (nothing new, a result, a failure, or a question for you), and a run with nothing to say stays quiet.
Routines live on the **Calendar**: by day, by week or as a list, with today's runs beside the week and a date field to
jump to any day. Drag a bot from the sidebar onto a time to schedule it, or ask in any chat: "every Friday at 4".

<p align="center">
  <img src="docs/images/calendar.png" alt="The Calendar for a week, with routines for several bots and today's next run listed beside it" width="100%" />
</p>

## The recursive self-improving harness

An AI engine answers one message. The harness is everything around that answer which turns it into finished work: it
opens a goal and keeps the bot on it until every item is closed with evidence, decides what the bot is given to
remember on each turn, decides when the bot asks you and when it decides alone, carries hand-offs between bots, and
catches a bot that stops early. It is Perseva's own code ([`core/`](core/)), written against small ports with no I/O
of its own, so every rule in it can be tested and measured.

**Recursive** means the loop closes on itself: the harness runs the work, the work shows where the harness fell
short, the harness changes, and the changed harness runs the next work. There are two loops, one inside the other.

```mermaid
flowchart LR
  work["Bots do real work<br/>on the harness"] --> signals["What went wrong is seen:<br/>your corrections · failed tools ·<br/>turns that stopped early"]
  signals --> bot["INNER LOOP, per bot:<br/>a correction becomes a skill,<br/>the bot revises its own soul"]
  signals --> trial["OUTER LOOP, the harness itself:<br/>a change to its rules is tried<br/>on 59 real tasks, some held back"]
  signals --> reports["Failures of the app are<br/>reported by themselves"]
  trial -->|"helps by more than the noise"| kept["Kept, and written in the ledger"]
  trial -->|"does not"| dropped["Dropped, and written in the ledger"]
  kept --> work
  bot --> work
  reports --> fixes["Fixed in the next release;<br/>the chat that reported it is told"] --> work
```

- **The inner loop: each bot improves itself.** After a conversation a bot reviews its own finished work. If you
  corrected how it worked, or a method only worked after others failed, it keeps that as a skill, quoted from the
  conversation it came from, one change at a time. A skill that goes unused for 30 days is retired. You choose how
  much rope it gets: by itself with Undo, only with your yes, or never.
- **Two kinds of lesson, kept apart.** How a bot works for you whatever the subject (lead with the answer, check a
  figure against its source) is one kind; know-how for one kind of work (the steps and pitfalls of your weekly
  report) is another. The first kind lives in one short skill that is in front of the bot on every task. The second
  lives in the skill for that work and is read when that work comes up. A lesson filed in the wrong place is refused.
- **The outer loop: the harness improves itself.** A change to the harness's own rules is tried on a fixed set of 59
  real tasks with a real engine. This is where self-improving systems usually fool themselves: tuned again and again
  on one set of tasks, they learn the tasks. So the loop is regularized, following the published work on recursive
  self-improvement of agent harnesses: some tasks are **held back** and never tuned on, a gain inside the measured
  **run-to-run noise** does not count, a **critic** throws out a rule written for one task, and every trial, kept
  or dropped, is written down. This loop is how the maintainers change the shared rules between releases: an install
  gets its result with an update and does not rewrite those rules by itself.
- **What that bought.** On the same server, the same engine and the same day (Claude Sonnet 5, 29 November 2026), this
  harness finished **56 of the 59 tasks**; the harness it replaced finished **48**.
- **Failures report themselves.** When one of the app's own tools fails a bot, the kind of failure is recorded and
  sent without anyone asking, and a bot that cannot do what you asked because the app let it down files a bug report
  by itself and tells you it did. You can also type `@devs` and a few words in any chat. A report that was fixed is
  told to the chat that sent it once the server runs the fix. One switch in Settings stops everything sent without you
  asking; a report you type yourself with `@devs` is still sent.

It improves itself, and it does not run away with itself. A bot's own learning is one change at a time with an Undo,
and a change to the shared rules is kept only on measured evidence that a person has read. That restraint is the
point: a loop that cannot be fooled by its own scores is the only kind worth trusting with real work.

### A soul, not a system prompt

Most agents are a fixed instruction set: someone wrote a prompt, and the agent is that prompt for ever. A Perseva bot
has a **soul**: a short account, in the first person, of who it is and how it works. It starts from the bot's name
and role, and it ends with the line *"This file is mine to evolve. When I change it, I tell you."*

- **The bot may revise its own soul.** When it learns something lasting about how to work with you, it can change the
  text itself, and the change shows in the conversation with its reason and an Undo.
- **It grows, it is not replaced.** A bot changes its soul at most once a day, keeps most of the words it had, must
  say why in a sentence, and reflects between jobs, never in the middle of a goal.
- **A change is tried before it is kept.** A soul rides in every later task, so a change that reads well and works
  worse is expensive. The bot's last two real replies are said again by the old soul and by the changed one, facts
  held fixed, and a judge that is not told which is which picks the better of each pair. The change is written only
  if it is never the worse one, or the better one more often. The result is recorded beside the change. A change
  whose trial gives no verdict is tried again later and, after three such trials, not kept. Two exceptions, each
  recorded as "not tried": a bot with no finished replies yet, and a server with no helper model to run the trial.
- **Nothing from outside can rewrite who it is.** If the bot has just read a web page, a file or a teammate's
  message, a change to its soul is put to you first, because a soul rides in every later conversation.
- **A soul is character, not permission.** What a bot may do is decided in code and by its approval level, whatever
  its soul says. A bot cannot talk itself into more access.
- **Yours to shape.** Read it, edit it, or lock it so only you can change it.

### Three kinds of memory

Most agents have one memory: a pile of notes pasted into every message, growing until it crowds out the work.
Perseva's harness keeps three, built separately, because they do different jobs and should not be sent the same way.

| | What it holds | When a turn gets it |
|---|---|---|
| **Short-term** | The work in hand, per conversation: the last ten decisions, one note on the state of the work, and what is waiting on you | Every turn of that conversation, and nowhere else. It survives a restart, and what ages out goes to an archive, never to nothing |
| **Long-term** | What should last: facts, preferences, how you like things done, kept as topic files | Only the passages that fit. Each turn the harness ranks the bot's memory against your message, the open goal and its notes, and recalls the best with the file each came from. A terse "ok, go" recalls through the goal |
| **Relational** | People, organisations, projects and other named things: their other names, what each is, and how they connect | When a message or the goal names one, the turn is given its card and the cards one step away, so "who does the owner of that project report to?" can be answered |

- **Nothing is sent twice.** What the engine already holds from earlier in the conversation is not sent again, and
  the amount recalled starts small and grows only as the conversation does.
- **It is corrected, not just added to.** Tell a bot a fact changed and the new one answers from then on, with the old
  one kept as former. Tell it to forget something and it is removed from everything it keeps.
- **Two things are never merged by a guess.** A name that already belongs to something else is refused, and a name
  two things share recalls neither until you say which.
- **It is yours to read.** Every note and every card is a plain file on your disk that you can open, edit or undo.
- **It stays where it belongs.** A client's room is given none of a bot's memory, and a project's conversation writes
  nothing to the bot's long-term memory. [More on memory](docs/memory.md)

### It gets cheaper to run as well as better

A long conversation is where agents waste money: the same instructions and the same history are sent again on every
step. Perseva sends each part of a bot's instructions once and afterwards only the parts that changed, folds an old
conversation into a summary before it grows too large for the engine, and starts a fresh engine session when re-reading
the old one would cost more than it is worth. Before this, one long conversation on the test
server was re-reading about 387,000 tokens on every step.

- **A fold keeps what you said.** When an old conversation is folded, your own messages from the folded part are kept
  word for word and carried through every later fold; what is summarised is the bot's side and its tools' output. The
  summary is a working-state note: the goal, decisions, where things are, what is done, what is next.
- **The bot is told what it already did.** A session that starts again is given one line for each step already taken
  and whether it worked, never what the step printed.
- **A bot going in circles is told.** By default, the same command failing the same way five times in a row, or one
  tool failing the same way three times in a turn, gets the bot one short note: change approach, or stop and say what
  is in the way. For a tool the note gives its name and never what was passed to it; for a command it gives the
  command with secrets hidden. The counts can be changed, the note can be switched off, and a stop count can be set
  for commands. An engine that cannot be sent a note mid-turn gets none.
- **A chat loads its latest messages first.** The app starts on the last 50 of the open conversation, and older ones
  load as you scroll up. On a server installed from the package, larger pictures in a chat are sent as small copies
  when that saves enough, and the full picture when you open or download it; the desktop app and the container image
  still send full pictures.
- **A reason on every turn that ended oddly.** Each turn is filed under one reason from a short list: you stopped
  it, a usage limit, a sign-in, the provider refused, it ran out of room, it stalled, it failed, or unknown. A turn
  that was expected to answer and that the engine called finished with no reply and no work is "unknown", never
  "finished"; a routine with nothing new to say may end silently. Only the reason is recorded, never a word the engine
  or you wrote.
- **Idle bots give their memory back, and it is measured.** An idle bot's engine, its browser and its loaded
  conversation are each closed and rebuilt from disk when it is next used. The server now reads memory before each
  release and again after, so what came back is a number the owner can read (`/api/health/memory`), not a belief.
  Releases a few seconds apart are measured together, and the number is the change in the machine's free memory over
  those seconds: other work on the machine moves it too.
- **Said plainly:** a fold happens between turns, so one very long turn can still grow well past the limit while it
  runs. Starting a new conversation for a new piece of work is still the fastest thing you can do.

## How it is checked

What was done to check the work, and the numbers that came out. The task set, its results and the review notes are kept outside this repository.

| | |
|---|---|
| **33,000 tests** | About 2,450 test files in the main suite, a second suite of about 1,700 for the desktop shell, and window tests that drive the real pages in a real browser. A server change is not pushed until the whole suite passes. |
| **59 real tasks, both harnesses** | Same server, same engine, same day: this harness finished 56, the one it replaced 48. Every tuning trial was recorded, kept or dropped. |
| **Independent review before release** | Before a release the code is read by several independent AI reviewers from two model families, each working alone and from a different angle. What they found and what was done about it is written down, including what is still open. |
| **Checked on a real small server** | The server setup, a bot's desktop, the sandbox, updates with rollback and the project scenarios were run on a 1 CPU, 4 GB Ubuntu server, not only on a laptop. |
| **The phone app on a real Android** | The installed app is driven on an Android emulator through its own web view: taps, the keyboard, the Back button, a bot's desktop. |
| **A conversation is a log** | Every turn is written as events, so the app can be closed and reopened and a bot can pick a conversation up after a restart. |
| **Honest about what is not done** | [Project status](#project-status) lists it. So do the notes. |

## Your own server in one command

Put Perseva on a small server and your bots keep working when your laptop is closed.

```sh
# on a fresh Ubuntu or Debian server, as root
git clone <repository URL> perseva && cd perseva
sudo bash deploy/vps/setup.sh --sandbox --public
```

One command, 15 to 40 minutes, and it ends by printing how to open the app and a code to pair your first device. It
sets up:

| | |
|---|---|
| **The server** | built from the checkout, run by an unprivileged user as a service that starts at boot |
| **AI engines** | the Claude Code and Codex command-line tools; you sign in with your own account in the app |
| **A computer for every bot** | a Linux desktop of its own in a rootless container, watched from the app |
| **A sandbox for every bot's engine** | `--sandbox` hides the server's files, the other bots and other processes from each bot. Recommended on any server other people's content reaches |
| **HTTPS with no domain to buy** | `--public` serves it on the server's own address (or `--domain bots.example.com`), which is what the phone app pairs with. Without it the server listens only on itself and you reach it through an SSH tunnel |
| **Room for a small machine** | on a server with little memory a turn waits its turn for memory instead of the machine running out, and the chat says it is waiting |
| **Updates with a way back** | **Settings → Updates** or `sudo perseva update`; the version before is put back if the new one does not come up healthy. [Updating](docs/updating.md) |

Tested on a 1 CPU, 4 GB Ubuntu 24.04 server. The guide, every option and what was checked there are in
**[deploy/vps/README.md](deploy/vps/README.md)**. Other ways that use only this source (the server package by hand,
Docker, Podman compose) are in **[docs/self-hosting.md](docs/self-hosting.md)** and
**[docs/deploy-vps.md](docs/deploy-vps.md)**.

## Everything else a working day needs

| | |
|---|---|
| **Any engine** | Claude Code, Codex, Grok, Gemini, Cursor, OpenCode, Cline, GitHub Copilot, Kiro, Qwen, Kimi and DeepSeek agents; Mistral, Groq and Cerebras; local models through Ollama or LM Studio; any OpenAI-compatible endpoint; any agent that speaks ACP. [More](docs/custom-engines.md) |
| **Learning from your corrections** | When you correct how a bot worked, it can keep that as a skill. You choose: by itself with Undo, only when you allow it, or never. |
| **Approvals** | Each bot has an approval level, from asking about everything to full access. A change to a bot's own standing instructions is always put to you after it has read anything from outside. [More](docs/approval-levels.md) |
| **Connected apps** | Mail, calendars, documents and hundreds of other apps: through the connected-apps service a built app or server names, or a Composio project of your own. [More](docs/composio.md) |
| **Rooms for clients** | Share one conversation with a client on a page of their own, and decide per room what the bot may do there. |
| **Bugs that report themselves** | When the app lets a bot down, the bot files the report itself and tells you. When the fix ships, the chat that reported it is told. One switch in Settings. |
| **Open to your tools** | A Bot API, an MCP server to drive Perseva from other agents, and a command line for scripts. [Bot API](docs/bot-api.md) · [MCP](docs/mcp-server.md) · [CLI](docs/headless-cli.md) |
| **One app on every screen** | Desktop, web and phone are the same workspace. A phone paired by code has the same access as any device of yours, unless you pair it for chat and approvals only. |

<p align="center">
  <img src="docs/images/bot-panel-light.png" alt="A bot's panel: model, conversations, usage, activity and routines" width="100%" />
</p>

## Perseva compared with other AI agents

Always-on agents arrived in a rush in 2026. The short version, as of November 2026:

| | **Perseva** | Vendor agents: Grok Bot, ChatGPT dots, Claude Duet, Meta Muse, Gemini Spark | Open-source agents: OpenClaw, Hermes Agent |
|---|---|---|---|
| Where the agent runs | **your computer or your own server** | the vendor's cloud | your own machine or server |
| Source | **open, Apache-2.0** | closed | open, MIT |
| Which AI does the work | **the engines you choose**, mixed within one team | the vendor's own model | your choice |
| Cost | **free software**; you pay for the AI plan or key you already have | a subscription, from free tiers to $100 a month and more | free software plus your AI key |
| Where conversations live | **files on your disk** | the vendor's cloud | your disk |
| How you use it | **a full desktop and web app** | the vendor's apps | mostly through chat apps |
| A team of agents with roles | **yes**: departments, group chats, hand-offs | one assistant, or not stated | sub-agents |
| Work held to a finish | **yes**: goals closed with evidence | not stated | not stated |
| Learns from your corrections | **yes**, as skills you can undo | not stated | not stated |
| Rooms you share with a client | **yes** | not stated | not stated |
| Keeps working with your laptop closed | on a server you run | **yes, out of the box** | on a server you run |
| Setup | build from source today | **minutes** | install and configure |
| Phone | an Android app that pairs with your server (iPhone not made yet) | **phone apps** | **WhatsApp, Telegram, Slack, Discord** |

Perseva is the one to pick when you want a team of agents in a proper app, on a machine you control, on the AI plan
you already pay for. If you want an assistant in minutes and are happy for it to live in a vendor's cloud, the vendor
products are easier.

Capability by capability, product by product, against four more open-source projects (Paperclip, Munder Difflin,
CompanyOS, nanobot), with what the others do better and every source: **[docs/comparison.md](docs/comparison.md)**.

## Quick start

You need macOS, Windows or Ubuntu 24.04, **Node 24 or newer**, **pnpm**, and at least one AI engine installed and
signed in, for example [Claude Code](https://claude.com/claude-code) or [Codex](https://github.com/openai/codex).
Engines found on the computer appear in the model picker.

```sh
git clone <repository URL> perseva   # the URL is under the Code button on this page
cd perseva
pnpm install

pnpm dev:server    # the server, on 127.0.0.1:8799
pnpm dev           # the app, on http://127.0.0.1:5199
pnpm dev:desktop   # the desktop shell; keep the two commands above running
```

Build the desktop app:

```sh
pnpm package:mac      # macOS: DMG and ZIP; needs the Xcode command line tools
pnpm package:win      # Windows: installer and ZIP
pnpm package:linux    # Ubuntu x64: .deb and AppImage
```

There are no published downloads yet. A Mac build made without an Apple Developer ID is signed for that Mac only.

## Architecture

Two processes. The app sends typed commands over HTTP and folds one event stream into its state. The server owns every
agent process and turns each engine's own protocol into one stream of events, logged per conversation.

```mermaid
flowchart LR
  you([You])
  subgraph app["One app, three shells"]
    ui["Desktop app · web app · phone app:<br/>chat, goals, team map,<br/>automations, settings"]
  end
  subgraph server["Server (your computer or your own server)"]
    api["API and event stream"]
    harness["Harness:<br/>goals · memory · questions ·<br/>learning · hand-offs · approvals"]
    drivers["Drivers, one per engine"]
    store[("Files on your disk:<br/>conversations, memory, settings")]
    subgraph box["One box per bot (Linux server)"]
      engine["The bot's engine,<br/>seeing only its own folder"]
      desk["Its own browser<br/>and Linux desktop"]
    end
  end
  engines["AI engines you chose:<br/>Claude Code · Codex · Grok ·<br/>local models · others"]
  apps["Connected apps"]

  you --> ui
  ui <-->|"commands · events"| api
  api --> harness --> drivers --> engine
  engine --> engines
  engine --> desk
  harness <--> store
  harness --> apps
```

What happens when you send a message:

```mermaid
sequenceDiagram
  participant You
  participant App
  participant Harness
  participant Engine as AI engine
  You->>App: "Compare these three providers"
  App->>Harness: your message
  Harness->>Harness: adds what the bot remembers and its rules
  Harness->>Engine: one turn
  Engine-->>Harness: opens a goal with a task list
  loop until every item is done
    Harness->>Engine: next step
    Engine-->>Harness: work, tool calls, a question if one is needed
    Harness-->>App: progress on the goal card
  end
  Engine-->>Harness: finishes the goal with evidence
  Harness-->>App: the answer
  App-->>You: recommendation, table, what was assumed
```

| Layer | Where | What it does |
|---|---|---|
| Harness | [`core/`](core/), [`server/core-host/`](server/core-host/) | What a bot is held to and what it remembers: goals, memory, questions, background commands, learning, the prompt. |
| Drivers | [`server/drivers/`](server/drivers/) | One per engine. An engine that is missing shows as unavailable and never stops the others. |
| API | [`server/`](server/) | Bots, turns, approvals, models, connected apps, settings: HTTP and one event stream. |
| App | [`src/`](src/) | The chat app. One store fed by the server, no connections of its own. |
| Desktop | [`electron/`](electron/) | The macOS, Windows and Ubuntu shells, with the server inside. |
| Phone | [`mobile/`](mobile/) | The Android shell: it pairs with a server and shows the same app. |
| Bot box | [`server/bot-box/`](server/bot-box/) | The sandbox around each bot's engine on a Linux server, and the broker that hands a bot only its own keys. |
| Server setup | [`deploy/vps/`](deploy/vps/) | The one-command installer and updater for a server of your own. |

### Repository layout

```text
core/          the harness: goals, memory, questions, learning, delegation. Plain logic behind ports, no I/O of its own
server/        the server: HTTP API, event stream, conversation logs, approvals, automations
  drivers/     one driver per AI engine, all behind one interface
  host/        the server's features, one module each
  routes/      HTTP routes
shared/        types the server and the app both use (the wire format)
src/           the app (React): one store fed by the server's event stream
electron/      the desktop shell for macOS, Windows and Ubuntu
mobile/        the phone app: a shell that pairs with your server and opens it
deploy/        the server setup script, Docker and Podman files
skills/        skills bundled with the app
scripts/       build, packaging and test tooling
docs/          guides, and the recipes used to verify a change by hand
third_party/   licenses and notices of bundled components
```

### Reading the code

Five files explain most of it:

| File | What it tells you |
|---|---|
| [`server/contracts.ts`](server/contracts.ts) | The driver interface and the event types every engine is translated into. |
| [`server/drivers/builtIn.ts`](server/drivers/builtIn.ts) | The list of engines. Adding one is a driver file and a line here. |
| [`core/ports.ts`](core/ports.ts) | What the harness needs from the outside world. Everything in `core/` is written against these. |
| [`shared/wire.ts`](shared/wire.ts) | What travels between the server and the app. |
| [`src/state/store.tsx`](src/state/store.tsx) | The app's single store and how events fold into it. |

Files in `core/` are kept under 400 lines each, and a test stops any large file from growing.

## Privacy

- **No tracking.** No usage analytics, no hosted account, no announcements feed, no sponsor placements. The two
  services a built copy does contact are the next two points.
- **Connected apps, said plainly.** A packaged app or a built server registers once with the connected-apps service
  its build names, so you can connect an app without a key: the request is empty and the answer is a random id and a
  token. A Composio key of your own replaces it, `PSV_COMPOSIO_BROKER=off` switches it off, and a copy run from source
  contacts no such service.
- **Error reports, said plainly.** A packaged app or a built server reports what failed: the kind of error and where
  in the code, and which of the app's own tools failed a bot (its name and an error code), never conversations, files
  or keys. An error's own message has web addresses, file names, paths, numbers and anything in quotes taken out
  before it is sent; a plain word in it can remain. A bug report (you typing `@devs`, or a bot reporting that the app
  failed it) also carries the words written for it and the app's diagnostics, with secrets masked, and, when you type
  it yourself while signed in with an email address, that address so you can be answered. The first launch says so
  and lets you switch reports off, and nothing is sent before you have chosen or a day has passed on a server nobody
  opened; the switch stays in Settings. A copy run from source sends nothing.
- **Your data is files.** Conversations, memory and settings live in a folder on the machine that runs the server. You
  can open, back up or delete any of it.

## Testing and reliability

- **Tests.** About 2,450 test files and 33,000 tests in the main suite, a second suite of about 1,700 for the desktop
  shell, and window tests that drive the real pages in a real browser. More in
  [How it is checked](#how-it-is-checked).
- **A conversation is a log.** Every turn is written as events, so the app can be closed and reopened, and a bot can
  pick a conversation up after a restart.
- **Failures are typed.** When a tool or an app fails, the bot is told which kind it was (an outage, a limit, a missing
  sign-in) and what to do next, instead of a bare error.
- **Guards on what can go out.** Tests check that the app names no address it should not contact, and that nothing
  private reaches a client's room.
- **The harness on real work.** 59 real tasks run with a real engine, this harness beside the one it replaced: 56
  finished against 48. The tasks and their results are not published in this repository.
- **Independent reviewers.** Before a release, several models from two families each read the code alone for defects;
  what they found and what was done about it is written down.

## FAQ

**Is Perseva free?**
Yes. The software is free and open source under Apache-2.0. You pay only for the AI plan or API key you choose to use.

**Which AI models can it use?**
Any engine listed under [Everything else](#everything-else-a-working-day-needs): agent command-line tools such as Claude Code and Codex, hosted APIs,
and local models. Each bot picks its own.

**Can it run fully on local models?**
Yes. Point a bot at Ollama, LM Studio or another OpenAI-compatible server on your machine. How well a bot works then
depends on the model.

**Do I need an API key?**
No, if you already have a plan with an agent tool such as Claude Code or Codex: sign in to that tool and Perseva uses
it. API keys work too.

**Where is my data?**
In `~/.perseva/` on the machine that runs the server: conversations, memory and settings, as files you can open, back
up or delete.

**Can I use it from my phone?**
Yes. The Android app in [`mobile/`](mobile/) pairs with your server by scanning a code and opens straight into your
bots. It is built from source for now; there is no store listing, and the iPhone build is not made yet.

**What does a server for it cost?**
The software is free. It was tested on a 1 CPU, 4 GB server, which is among the cheapest a host sells; a team that
runs several bots at once is more comfortable with more memory.

**Is this a coding tool?**
It can run coding agents, but it is built for a whole team of bots: research, operations, writing, support. The app is
a chat workspace with departments, goals and automations, not an editor.

**How is it different from an agent framework?**
A framework is a library you build an agent with. Perseva is the finished app around agents that already exist: you
install it and talk to bots.

## Project status

Perseva is young (version 0.1). Said plainly:

- There is no published installer yet; you build it from source. Releases, and updating from one to the next, are
  built and described in [docs/updating.md](docs/updating.md), and start with the first published version.
- A Mac build is not notarised, so it runs on the Mac that built it.
- The phone app is Android only so far, built from source, and does not alert you while it is closed.
- A bot can drive an Android phone plugged in by USB to the computer the server runs on (read the screen, tap, swipe,
  type, open apps), on the Claude, Codex and Pi engines. It cannot yet drive your own phone through the phone app.
- Projects keep instructions, files, conversations, browsers and computers apart. A bot's connected apps are still
  shared across its projects.
- The container setups (Docker, Podman) are built from this source but have had less testing than the desktop app and
  the server package.

What changed for people using it is in each release's notes on GitHub.

### About the pictures

Every picture is the real app, not a drawing. The workspace in them is a demo: the real server with scripted replies
in place of an AI engine, staged by [`scripts/demo-world.ts`](scripts/demo-world.ts),
so nothing personal is on screen and anyone can remake them. The phone screens are the installed Android app on an
emulator. The Linux desktop is a frame captured from a real bot desktop container on a test server (the pricing page
in it is a made-up one, served inside that desktop) and shown through the app's own Screen panel. The window and phone
outlines and the backgrounds were added around the screenshots for this page. The pictures of the main window, the
Calendar, a project's page and the three phone tabs are plain screenshots of the same demo, the phone ones taken in a
browser at a phone's width, with nothing added around them.

## Contributing

```sh
pnpm typecheck
pnpm lint
pnpm exec vitest run     # the main suite
pnpm test:electron       # the desktop shell's own suite
```

Start with [`CONTRIBUTING.md`](CONTRIBUTING.md).

## License

[Apache License 2.0](LICENSE). Perseva is built on an Apache-2.0 open-source project; its copyright and attribution
notices are kept in [NOTICE](NOTICE), as [LICENSING.md](LICENSING.md) explains.

Bundled third-party components keep their own terms; their notices, license texts and source locations are in
[`third_party/`](third_party/) and ship with the app.

Perseva is an independent project. It is not affiliated with, endorsed by or associated with any company named on this
page; their product names are trademarks of their owners.
