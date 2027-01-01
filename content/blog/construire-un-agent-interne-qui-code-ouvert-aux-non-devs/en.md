---
title: "Building an internal coding agent, open to non-developers"
slug: building-an-internal-coding-agent-open-to-non-developers
date: 2027-01-07
author: "Nicolas Rouanne"
cover: "cover-en.jpg"
excerpt: "CSMs, sales and support ask the tech team questions that only the code can answer. How to give them an agent that has the code, in Slack or in a web chat, without handing it the keys to production."
---

Take a B2B SaaS company with a small dev team and many CSMs and salespeople. Every day, the non-developers bring the tech team three kinds of requests:

- "Is this normal?": a product behavior that is misunderstood or poorly documented.
- Bugs that aren't bugs: a wrong setting, a wrong use of the product.
- Real bugs, badly reported: information is missing, and it takes three back-and-forths to get it.

A team Claude connected to the data through an MCP server answers questions about the data, not about how the product behaves, because it doesn't have the code. A developer with the code open in a worktree answers almost all of them. And they don't need a knowledge base for it: the code, the git history, the PRs and the issues already are the knowledge. "It's on purpose, a PR changed it on March 12" is the typical answer, and an agent can find it as well as a dev.

So the idea is to give the non-developers an agent that has the code.

![Three kinds of questions, one agent with the code, and a dev who reviews what comes out.](schema-questions-en.png "Three kinds of questions, one agent with the code, and a dev who reviews what comes out.")

## Start without the code

The first step needs no code access at all: a bug-report skill. Claude qualifies the request, looks for an existing answer (the docs, Slack), asks for what's missing, rewrites the request and creates the issue. The bug form asks "what did Claude tell you?", so that asking it first becomes a habit. What you expect from it: fewer tickets, better filled in, and fewer duplicates.

The second step is the agent with the code, in a sandbox. It receives the question and investigates alone: the code, the history, a test copy of the app running locally. It answers with a diagnosis. If it's a real bug, it reports it, and it can prepare a draft PR. The person who asked can follow the whole exchange.

That second step has three risks worth naming. Confirmation bias: asked "is this a bug?", the agent ends up validating a bug that isn't one. The load moving to the CSMs, who now have to read the agent's investigations. And losing sight of the exchange, when a question is settled between a person and an agent and nobody on the team sees it. The answer is the same for all three: go step by step, have a human review, and measure two things, the quality of the tickets and the time spent reviewing.

We already run part of this ourselves. An agent [goes from a Sentry alert to a fix PR](/en/blog/from-sentry-alert-to-fix-pr-a-cloudflare-worker-a-claude-routine-and-a-github-workflow) without anyone launching anything, and our coding agents [run in worktrees on a dedicated host](/en/blog/ship-my-laptop-getting-claude-code-off-my-computer). What's missing is the door for the people who will never open a terminal. There are two ways to build it.

## In Slack: a bot on the Agent SDK

The shortest path to give Claude Code to people who'll never open a terminal, on a Chromebook or at a contractor's, is a Slack bot.

![A Slack bot: a bridge on the Agent SDK, one session per user and channel, skills that call scripts.](schema-slack-en.png "A Slack bot: a bridge on the Agent SDK, one session per user and channel, skills that call scripts.")

The Slack app runs in [Socket Mode](https://api.slack.com/apis/socket-mode): it opens an outgoing WebSocket, so there's no public URL to expose. Behind it, a small bridge written with the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview), which has the same options as the CLI (MCP servers, tools, permissions).

Each (user, channel) pair gets its own Claude session, with the last N messages of the channel as context. The other option is one session per thread: each topic gets its own context, but people have to reply in threads, which not everyone does in Slack. Per channel fits a team that chats, per thread fits a support channel where each request is a ticket.

A few details matter once people use it:

- **Progress**: the bot adds an emoji reaction for each tool it calls. You see the agent move, instead of waiting without knowing whether it crashed.
- **Personal access**: the person's mail and calendar are plugged in as MCP servers when their session starts, so an email goes out from their own address.
- **Skills that call scripts** rather than letting the model improvise: fewer tokens, and the same result every time.
- **Learning**: logs and an FAQ versioned next to the skills, and users can improve a procedure from the chat.

The limits come from where it runs. Everything happens on a host that has a shell, so forbidding tools to the model doesn't hold: a shell gets around any rule. The credentials that aren't personal are shared by everyone. And by default the SDK [reads the same settings as the CLI](https://code.claude.com/docs/en/agent-sdk/claude-code-features): the user's settings, their `CLAUDE.md`, their skills. On a shared host, set `settingSources` explicitly and give the bridge its own `HOME`, since some files, like `~/.claude.json`, are read whatever you set.

## In a web chat: one worktree per conversation

When the agent has to run the app and its tests, and propose code, Slack gets tight. A web chat gives each conversation its own copy of the repo.

![A web chat: SSO, a gateway on the Agent SDK, one worktree per conversation, draft PRs through a GitHub App. Production is out of reach.](schema-web-en.png "A web chat: SSO, a gateway on the Agent SDK, one worktree per conversation, draft PRs through a GitHub App. Production is out of reach.")

**Access.** A [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/), so no inbound port, and [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/) in front, with the company's Google Workspace as the identity provider, limited to its domain. The gateway still checks the Access JWT on every request: if someone reaches the origin another way, they get nothing.

**The gateway**, in Node/TypeScript on the Agent SDK, serves the chat front end, keeps the history, the budgets and the audit trail. It starts one session per conversation and streams its events to the browser over SSE: text, tool calls, and permission requests the user approves in the page.

**Isolation.** A conversation is a worktree and a branch. The app's stack runs there, isolated (Docker, a demo database), and only starts when the agent needs it: most questions are answered by reading the code.

**GitHub identity.** A dedicated GitHub App, with an [installation token](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app) that expires after an hour, one per session. The PR says "Requested by X via the agent".

**Anthropic key.** A company API key, not a subscription: the [Agent SDK docs](https://code.claude.com/docs/en/agent-sdk/overview) ask products built on it to authenticate with an API key (or through Bedrock or Vertex AI), not with a claude.ai login.

**Handing over to a dev.** A "hand over" button. The dev opens the worktree and runs `claude --resume <id>`: they pick up the conversation where the agent left it, with everything it read.

Why not an off-the-shelf assistant? The offer has moved. On Team and Enterprise plans, [Claude Tag](https://claude.com/docs/claude-tag/overview) lets anyone in a Slack channel hand work to Claude, which clones the repos into a cloud sandbox and pushes a branch or a PR. If that covers the need, start there. Building your own is worth it when you want to choose the machine and its network, run the app's own stack with its demo database exactly as the devs do, give each person their own identity and budget, and keep the audit trail in your own database.

## The guardrails

This is the part that matters most: the agent runs code on behalf of people who can't read what it writes.

![What the agent touches, and what it never touches.](schema-guardrails-en.png "What the agent touches, and what it never touches.")

**Draft PRs only, never a merge.** Branch protection with a required human review, and `gh pr merge` refused to the agent.

**No production credential on the agent's machine.** Questions about production data go through a read-only MCP server with personal data masked, not through the agent that codes.

**CI is a door to production.** If PR workflows run the branch's code with deployment secrets, a prompt injection can make them leak. So the GitHub App has no `workflows` permission, a hook refuses any write under `infra/` and `.github/`, and on the CI side deployments use OIDC and protected environments.

In the gateway, the session options carry most of these rules:

```typescript
const offLimits = async (input) => {
  const path = input.tool_input?.file_path ?? ''
  if (!/(^|\/)(infra|\.github)\//.test(path)) return {}

  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: 'infra/ and .github/ are reviewed by humans only',
    },
  }
}

const session = query({
  prompt,
  options: {
    cwd: worktreePath, // the conversation's worktree
    settingSources: ['project'], // the repo's CLAUDE.md, not the host's settings
    maxBudgetUsd: 3, // per turn
    includePartialMessages: true, // forwarded to the browser over SSE
    hooks: { PreToolUse: [{ matcher: 'Write|Edit', hooks: [offLimits] }] },
  },
})
```

That hook only sees the `Write` and `Edit` tools: a `sed -i` through Bash goes around it. It catches the agent's mistakes, not an injection. What actually protects `.github/` is the GitHub App without the `workflows` permission, which can't push a change to a workflow file; and what protects deployment is on the CI side.

**Don't count on instructions to the model.** A shell gets around everything. You isolate (a worktree, a dedicated VM), you don't forbid.

**A budget on three levels**: a ceiling per turn (`maxBudgetUsd`), a monthly ceiling per person checked before each turn, and the API workspace spend limit as a hard stop.

**Traceability**: who asked for what (the gateway's database, a `PostToolUse` hook), LLM traces for each turn, and the requester's name in the PR. Because [the human stays responsible for what they have the agent do](/en/blog/with-ai-humans-stay-responsible-for-what-they-produce), not the agent.

## What it costs

These are estimates, at today's prices, to be redone with yours.

- Around $1.50 per request on average with a top-tier model: a question costs a few tens of cents, an investigation $1 to $3, a fix with its PR $3 to $8.
- Tokens dominate the bill. Sending simple questions to a cheaper model roughly halves it.
- One machine runs about 3 app stacks in parallel. [How many sessions a VM holds](/en/blog/how-many-claude-code-sessions-a-vm-holds-and-at-what-price) and [what a host per dev costs](/en/blog/an-orca-host-for-every-developer-on-ovh-or-gcp-what-it-costs-and-what-changes) give the orders of magnitude on the machine side.
