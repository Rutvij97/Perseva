# How Perseva compares

Always-on agents arrived in a rush in 2026: Grok Bot in August, Meta Muse and ChatGPT dots in September, Claude Duet
in October, Gemini Spark from Google I/O, and open-source projects alongside them. This page says plainly where
Perseva sits among them, capability by capability, including where the others are ahead.

Everything about the other products comes from their makers' own pages and press coverage, linked under
[Sources](#sources), as read on 28 and 29 November 2026. These products change quickly; check the maker's own page
before you rely on a price or a limit. Where a source did not say, the table says "not stated" and does not guess.

## Why people choose Perseva

1. **Your agents run on your machine, not a vendor's.** Your computer or a server you rent. Conversations, memory and
   files are ordinary files in a folder you can open. No tracking.
2. **Any AI, and more than one at once.** Claude Code, Codex, Grok, Gemini, local models and more. Two bots in the same
   team can run on different engines, on the plans you already pay for. The vendor agents each run on their maker's
   model only.
3. **A team with roles, not one assistant.** Each bot has its own name, role, memory, tools and standing instructions,
   sits in a department, and hands work to teammates with a stated result.
4. **Work is held to a finish.** A goal is a task list a bot works through and closes with evidence. A bot that ends on
   "I'll get back to you" with nothing arranged is caught and told to carry on.
5. **It is a finished app, and you can read all of it.** A desktop app for macOS, Windows and Ubuntu, the same app in a
   browser, and an Android app, under Apache-2.0, with about 2,500 test files beside the code.
6. **Its behaviour is measured.** The harness is run through 59 scenarios on a real engine before changes are kept.

## Against the always-on agents from the AI vendors

| | **Perseva** | Grok Bot | ChatGPT dots | Claude Duet | Meta Muse | Gemini Spark |
|---|---|---|---|---|---|---|
| **Control** | | | | | | |
| Where the agent runs | **your computer or your own server** | a cloud PC the vendor runs | a cloud computer the vendor runs | a cloud VM the vendor runs | a cloud VM the vendor runs | a Google Cloud VM |
| Source code | **open, Apache-2.0** | closed | closed | closed | closed | closed |
| Where your conversations live | **files on your disk** | vendor's cloud | vendor's cloud | vendor's cloud | vendor's cloud | vendor's cloud |
| What it sends out is documented | **yes, every address** | not stated | not stated | not stated | not stated | not stated |
| **AI** | | | | | | |
| Which AI does the work | **the engines you choose** | Grok | GPT-6 Astra | Claude Opus 5.5 | Meta's own | Gemini |
| Different AIs in one team | **yes** | its maker's model only | its maker's model only | its maker's model only | its maker's model only | its maker's model only |
| Local models | **yes**, Ollama, LM Studio, any OpenAI-compatible server | not stated | not stated | not stated | not stated | not stated |
| What it costs | **free software**; you pay only for the AI plan or key you already have | paid plans (one report: $120 a month) | with ChatGPT Pro and Business Premium; a $500 tier reported | part of Claude Pro and Max | free tier, $20 and $100 a month | Google AI Ultra, from $100 a month |
| Who can get it | **anyone** | beta, selected plans | selected subscribers, some regions | US waitlist, research preview | US adults | US Ultra subscribers; some other countries |
| **Work** | | | | | | |
| A team of agents with roles | **yes**: departments, group chats, hand-offs with a stated result | yes, "a team of always-on agents" | one dot with the plan | not stated | not stated | not stated |
| Goals worked to a checked finish | **yes**, a task list closed with evidence | not stated | not stated | not stated | not stated | not stated |
| Memory you can open and edit | **yes**, plain files | not stated | not stated | not stated | not stated | not stated |
| Learns from your corrections | **yes**, as skills you can undo | not stated | not stated | not stated | not stated | not stated |
| Scheduled automations | **yes**, each run says how it ended | not stated | not stated | not stated | not stated | not stated |
| Asks before risky actions | **yes**, an approval level per bot | not stated | yes, rules and approvals you set | yes, before messages and payments | not stated | yes, before major actions |
| **Reach** | | | | | | |
| Desktop app | **macOS, Windows, Ubuntu** | macOS | ChatGPT apps | not stated | not stated | not stated |
| Phone | Android app that pairs with your server; iPhone in progress | **iOS** | **ChatGPT apps** | **iOS and Android** | **iOS, Android, WhatsApp** | **Android and iPhone** |
| Keeps working with your laptop closed | on a server you run | **yes, out of the box** | **yes, out of the box** | **yes, out of the box** | **yes, out of the box** | **yes, out of the box** |
| Connected apps | hundreds, through a Composio project of your own | not stated | **more than 4,000 reported** | not stated | not stated | not stated |
| Rooms you share with a client | **yes**, with what the bot may do set per room | not stated | not stated | not stated | not stated | not stated |
| API, MCP server and command line | **all three** | not stated | not stated | not stated | not stated | not stated |

## Against other open-source projects

| | **Perseva** | OpenClaw | Hermes Agent | Paperclip | Munder Difflin | CompanyOS | nanobot |
|---|---|---|---|---|---|---|---|
| What it is | a team of agents in a desktop and web app | an agent you reach from chat apps | an agent you reach from chat apps | an app to manage agents at work | a desktop app that shows a team of agents as an office | an operating system for an AI-native company | a lightweight personal agent |
| License | Apache-2.0 | MIT | MIT | MIT | MIT | not stated | MIT |
| How you use it | **desktop app, browser, Android app** | chat apps (WhatsApp, Telegram, Slack, Discord) | chat apps (WhatsApp, Telegram, Slack, Discord) | a server with a web page | desktop app | web, desktop and mobile apps, Slack, Teams, email | command line, gateway, web page |
| Runs on your own machine | **yes** | yes | yes | yes | yes | yes, or the maker's cloud | yes |
| A paid or hosted tier beside it | **none** | not stated | not stated | a cloud waitlist | yes | yes | not stated |
| Which AI | Claude Code, Codex, Grok, Gemini, Cursor, OpenCode and other agent tools; hosted APIs; local models | your choice | your choice | Claude Code, Codex, Cursor, Gemini CLI, OpenCode, Hermes, OpenClaw and others | Claude, ChatGPT, Grok, Gemini, Codex and others | pi, ChatGPT, Claude, any model | cloud APIs, some subscriptions, local servers |
| A team with roles | **yes** | sub-agents | sub-agents | yes | yes | yes | not stated |
| Goals or tasks tracked | **yes, closed with evidence** | not stated | not stated | yes | yes | yes | yes |
| Memory that lasts | **yes, in files you can read** | not stated | not stated | yes | yes | yes | yes |
| Scheduled automations | **yes** | not stated | not stated | yes | yes | yes | yes |
| Approvals | **yes, a level per bot** | yes | yes | yes | yes | yes | not stated |
| Rooms shared with a client | **yes** | not stated | not stated | not stated | not stated | not stated | not stated |
| A computer of its own for each bot | **yes**, a private Linux desktop in a rootless container on a server | not stated | not stated | not stated | not stated | not stated | not stated |
| Community (GitHub stars, as reported) | new | about 389,000 | about 245,000 | 118,000 | 10,100 | 20,800 | 50,400 |

## Where Perseva is strong

**It runs where you put it.** The app and its server run on your own computer, or on a server you rent. After a clean
start the only addresses it contacts are the AI engines you signed in to and, unless you switch them off, error
reports that hold the kind of error and where in the code, never a conversation.

**It does not tie you to one AI.** If you already pay for Claude or ChatGPT, that plan is what your bots use. A bot
that needs a cheaper or a local model can have one, in the same team.

**It is a team, not one assistant.** Departments, group chats and hand-offs, with each hand-off answered as done,
nothing new, or failed, and what shows it.

**Work is held to a finish.** You see the task list on a card and can pause, resume or stop it.

**It learns the way you correct it.** When you correct how a bot worked, it can write that down as a skill, and the
app checks that the words the skill rests on really are in the conversation. You choose whether that happens by itself
(with Undo), only when you allow it, or never.

**You can give a client a room.** One conversation, on a page of their own, with what the bot may do there decided per
room. Nothing of the bot's memory reaches that room.

**Each bot can have a computer of its own.** On a server, a bot browses, downloads and installs software on a private
Linux desktop, apart from the server and from the other bots.

## Where the others are ahead

This is the honest half.

- **Nothing to set up.** Grok Bot, dots, Duet, Muse and Spark work minutes after you subscribe. Perseva has no
  published installer yet: today you build it from source.
- **Always on without your hardware.** The vendor agents run on the vendor's cloud. Perseva is always on only if the
  machine it runs on is. A small server does that, and you run it.
- **Phones.** The vendor agents have phone apps in the stores, and OpenClaw and Hermes answer in WhatsApp, Telegram,
  Slack and Discord. Perseva's phone app is Android only so far, is built from source, and does not alert you while it
  is closed.
- **App connections out of the box.** dots reports more than 4,000 connected apps. Perseva connects apps through a
  Composio project of your own, which you set up once.
- **Community.** OpenClaw, Hermes Agent and Paperclip have very large communities and years of plugins. Perseva is new.
- **Polish and support.** The vendor products have support teams and a service promise. Perseva is a young project
  maintained in the open.

## Which one fits

- You want an assistant in minutes and are happy for it to live in a vendor's cloud: take the one from the vendor
  whose model you already pay for.
- You want an open-source agent you mostly talk to from a chat app: look at OpenClaw or Hermes Agent.
- You want an app for managing agents at work, run as a server with a web page: look at Paperclip.
- You want **a team of agents in a proper app, on a machine you control, on the AI plan you already have, with your
  data in files you can read**: that is what Perseva is for.

## Sources

Grok Bot
- [Introducing Grok Bot](https://x.ai/news/introducing-grok-bot) (xAI)
- [SpaceXAI's Grok Bot turns agents into persistent digital coworkers](https://venturebeat.com/ai/spacexais-grok-bot-turns-agents-into-persistent-digital-coworkers-that-can-operate-your-apps-for-120-per-month/) (VentureBeat)
- [Grok Bot brings always-on AI agents to macOS and iOS](https://macrumors.com/2026/08/11/grok-bot-macos-ios) (MacRumors)

ChatGPT dots
- [OpenAI launches dots, always-on AI agents with their own cloud computers](https://thenextweb.com/news/openai-dots-always-on-ai-agents-cloud-computers-devday) (The Next Web)
- [OpenAI's dots are always-on AI agents for work](https://pcworld.com/article/3246780/openais-dots-are-always-on-ai-agents-for-work.html) (PCWorld)
- [How OpenAI turned its coding tools into dots](https://techcrunch.com/2026/10/26/how-openai-turned-its-coding-tools-into-dots-an-always-on-personal-assistant/) (TechCrunch)

Claude Duet
- [Anthropic takes on ChatGPT dots and Meta Muse with Claude Duet](https://9to5mac.com/2026/10/21/anthropic-takes-on-chatgpt-dots-and-meta-muse-with-claude-duet/) (9to5Mac)
- [What is Claude Duet](https://hackernoon.com/what-is-claude-duet-inside-anthropics-always-on-ai-assistant) (HackerNoon)
- [Proactive AI agent Claude Duet](https://betanews.com/article/proactive-ai-agent-claude-duet/) (BetaNews)

Meta Muse
- [Introducing Muse](https://about.fb.com/news/2026/09/introducing-muse) (Meta)
- [Meta debuts Muse, its long-planned personal AI agent](https://axios.com/2026/09/08/meta-debuts-muse-personal-ai-agent) (Axios)
- [Meta debuts its Muse AI agent](https://techcrunch.com/2026/09/08/meta-debuts-its-muse-ai-agent-will-consumers-trust-it/) (TechCrunch)

Gemini Spark
- [Gemini Spark](https://gemini.google/ca/overview/agent/spark/) (Google)
- [Google's new Spark AI agent will run your digital life for $100 a month](https://www.pcworld.com/article/3143445/googles-new-spark-ai-agent-will-run-your-digital-life-for-100-month.html) (PCWorld)

OpenClaw and Hermes Agent
- [Hermes vs OpenClaw: how do they compare?](https://www.ionos.com/digitalguide/server/know-how/hermes-agent-vs-openclaw/) (IONOS)
- [Persistent AI agents compared](https://thenewstack.io/persistent-ai-agents-compared/?p=22818937) (The New Stack)
- [OpenClaw vs Hermes Agent](https://composio.dev/content/openclaw-vs-hermes-agent) (Composio)
- [Best personal AI agents in 2026](https://resources.rework.com/tools/ai-agents/best-personal-ai-agents-2026) (Rework)

Paperclip, Munder Difflin, CompanyOS and nanobot (each project's own repository page, read 29 November 2026)
- [paperclipai/paperclip](https://github.com/paperclipai/paperclip)
- [HarnessMD/munder-difflin](https://github.com/HarnessMD/munder-difflin)
- [kortix-ai/CompanyOS](https://github.com/kortix-ai/CompanyOS)
- [HKUDS/nanobot](https://github.com/HKUDS/nanobot)

Perseva is an independent project. It is not affiliated with, endorsed by or associated with any company named on this
page; their product names are trademarks of their owners.
