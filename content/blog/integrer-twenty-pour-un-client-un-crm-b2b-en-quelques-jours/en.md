---
title: "Integrating Twenty for a client: a B2B CRM in a few days"
slug: integrating-twenty-for-a-client-a-b2b-crm-in-a-few-days
date: 2027-01-07
author: "Nicolas Rouanne"
cover: "cover-en.jpg"
excerpt: "A B2B client wanted to know whether Twenty could hold its sales process. We built the prototype as a Twenty app, in code, deployed on every merge: what it does, and where Twenty still makes you click."
---

A B2B client leaving Salesforce wanted to know whether [Twenty](https://twenty.com) could hold its sales process. That process isn't the one Twenty ships with: a deal is sold directly or through a reseller, sometimes a reseller and a distributor, and each deal carries several priced offers. Account managers keep a status note on every deal, which their managers read each week. And a deal sold through a partner is only safe if that partner has a contract in force when the deal closes.

We're Twenty partners, and we built the prototype in a few days of work, as a **Twenty app**: the data model, the rules, the automations and a bit of interface, all declared in a TypeScript repo and installed on the client's Twenty Cloud workspace at every merge. The client hosts nothing, and the code is theirs.

## Why Twenty

Twenty is an open source CRM. It runs on Twenty's cloud or on your own servers, and the data stays the client's: a GraphQL and REST API on every object, including the ones you add. The interface is modern and fast, which matters for a tool account managers open twenty times a day.

What changed recently is how you extend it. Twenty used to be customized by clicking in Settings, or by forking it. It now has [apps](https://docs.twenty.com/developers/extend/apps/getting-started/quick-start): a repo built with `twenty-sdk`, where every piece of the CRM is a file. An object, a field, a relation, a validation rule, a view, a function triggered by a record event or a cron, a React component shown on a record page. The `twenty` CLI syncs the repo to a workspace while you develop, and publishes it as a versioned app.

For a client, it means the CRM's configuration lives in Git, gets reviewed in pull requests and is tested like any other code. For us, it means an agent can work on it.

## The data model

Twenty already has Company and Opportunity. The app extends them rather than duplicating them, and adds two objects of its own: the Offer, and the Status History.

![The app's data model: Twenty's Company and Opportunity extended, plus Offer and Status History](model-en.png "Grey: Twenty's standard objects. Blue: what the app adds")

A deal has a **Channel** (Direct, Reseller or Distributor) and up to three companies: its customer in Twenty's own Company field, its Reseller and its Distributor. Partners are companies too, so they're managed like any other account. Each Offer copies its deal's three companies, so the Offers list can be filtered by partner.

The rules of the process are **validation rules**: a Reseller deal needs its Reseller, a Distributor deal its Distributor, every deal a Company and a Channel. Each one is a file:

```typescript
export default defineValidationRule({
  universalIdentifier: RESELLER_REQUIRED_RULE_UNIVERSAL_IDENTIFIER,
  objectUniversalIdentifier: STANDARD_OBJECT.opportunity.universalIdentifier,
  name: 'Reseller is required for Reseller and Distributor deals',
  expression: 'not (channel in ["RESELLER", "DISTRIBUTOR"]) or isDefined(reseller)',
  message: "Reseller and Distributor deals need a Reseller: the company that sells to the deal's Company.",
  errorFieldUniversalIdentifier: OPPORTUNITY_RESELLER_FIELD_UNIVERSAL_IDENTIFIER,
});
```

Twenty checks them on every save, in the interface, through the API and in imports, and shows the message under the field. That's what a rule in a form can't do: an import from the old CRM goes through the same checks as a click.

## What runs on its own

The rest is **logic functions**, TypeScript functions that Twenty runs on its own servers.

**References.** A new deal gets `OPP-0042`, its offers `OPP-0042-01`, `OPP-0042-02`. The function is triggered on creation, in batches (an import creates hundreds of deals at once), and numbers them after the highest reference already given. The Reference field is unique: when two runs read the same highest number at the same moment, the second write is refused, and the run takes the next number instead of giving the same one twice.

**The status note.** On a deal's page, a Status tab is a React component made with `twenty-ui`, Twenty's own components, so it looks like the rest of the CRM. *Publish note* saves the note to the Status History with a summary of what changed since the previous one; *No change* only records that the deal was reviewed. The summary is written by the workspace's AI, called from the function without an API key to manage:

```typescript
const result = await ai.generate({
  instructions: INSTRUCTIONS,
  input: `Previous status note:\n${previous}\n\nNew status note:\n${current}`,
  responseFormat: RESPONSE_FORMAT, // { summary, hasSubstantiveChange }
});
```

If the AI doesn't answer, the note is published without its summary: publishing never fails because of it.

**Partner contracts.** A partner's contract status and end date are two fields on its Company: Twenty has no contract object, and the prototype needed no history of past contracts. Every Monday morning, a function goes through the open Reseller and Distributor deals and gives each deal at risk a task for its owner: no contract signed, or a contract that ends before the deal closes. The trigger is a cron in the function's definition:

```typescript
cronTriggerSettings: { pattern: '0 6 * * 1', spreadMs: 60 * 60 * 1000 },
```

The same check runs when a deal or a partner's contract changes. A deal has at most one open task, rewritten when the risk changes and completed when it's gone.

**Roles.** An Account Manager edits their deals but not the Reference, the review date, a partner's contract or a company's approval: those stay with Admins. In Twenty, each field of each object can be open or closed to a role.

The app also suggests companies: a customer typed in as free text is looked up on the web and proposed as a Pending company, for an Admin to approve.

## How we worked

Each change went through a pull request, and each merge to `main` publishes and installs the new version on the client's workspace:

```yaml
- name: Publish
  run: twenty app publish --private

- name: Install
  run: twenty app install
```

To make that safe, the tests run against a real Twenty. The CI starts Twenty's dev image in Docker, with its database cached between runs, installs the app, and runs integration tests that create deals, break the rules, publish notes and sign in as an Account Manager. On our side, every git worktree gets its own Twenty instance, with its own port and data: several agents work on different features at the same time without stepping on each other's data.

The demo data is loaded by a GitHub Action, and the demo video is recorded by Playwright from another one: when a feature changes, we record it again rather than re-shoot it by hand.

## Where Twenty still makes you click

**Roles for people.** An app declares the role of its own functions, not the roles of the people using the CRM. API keys can't manage roles either, so the deploy can't. The Account Manager role is created by hand in Settings, from a checklist in the README, and an integration test checks it does what the checklist says. Twenty's Admin role can't be edited.

**Validation rules need a paid plan.** Twenty enforces them only on its Organization plan, or with an Enterprise key. In dev and in CI we use Twenty's public dev key; to unit test the rules without a server, we run their expressions through Twenty's own evaluator, copied into the repo.

**Functions act as the user.** A function triggered by a member runs with their rights by default. When an Account Manager publishes a note, the function writes the review date and the Status History, which they can't edit themselves: those writes go through a client that runs as the app (`runAs: 'application'`).

**Twenty moves fast.** We started on 2.65 and finished on 2.72, two weeks later. Between the two, `twenty-ui`'s class names changed, and our buttons showed up as plain text: the components now ship the stylesheet of the version they were built with. The CLI was sometimes a release behind the SDK, and `publish` refuses a version that isn't strictly higher than the one installed, so the deploy bumps the patch version first. None of it was hard to fix, but it means an app gets upgraded the way a dependency does, often.

The result is a CRM the client can click through with their own data model and rules, whose whole configuration is a repo they own. If they go further, the next step is importing their real data, and the rules are already there to check it.
