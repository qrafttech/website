---
title: "Post-quantum on our coding agents' server"
slug: post-quantum-on-our-coding-agents-server
date: 2026-12-04
author: "Nicolas Rouanne"
cover: "cover.jpg"
excerpt: "After the NSA advisory of December 1: how to tell whether a connection is already post-quantum, what was fine by default on orca-host, and what we changed (Debian 13, git over SSH, Tailscale)."
---

On Thursday, December 3, [Matthew Prince](https://x.com/eastdakota), Cloudflare's CEO, posted this:

[![Matthew Prince: do not ignore this, do not underestimate it, it is urgent to move encrypted systems to post-quantum standards, quoting the joint statement from Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, Oracle and SpaceX](tweet-eastdakota.jpg)](https://x.com/eastdakota/status/2128329678633287903)

Two days earlier, the NSA had published ["Immediate Actions: Push Toward PQC"](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF), an advisory asking to move "immediately" to post-quantum cryptography. It only binds US defense systems, but its press release mentions recent discoveries that would weaken systems in use, and for two days my X feed talked about nothing else. [Octave Klaba](https://x.com/olesovhcom), OVHcloud's founder, turned it into [a full guide on the OVHcloud blog](https://blog.ovhcloud.com/en/posts/rsa-ecc-switch-paic-encryption/), server by server. At Qraft, from Thursday morning to Friday noon, we looked at what it meant for us, starting with [orca-host](https://github.com/qrafttech/orca-host), the server our coding agents run on.

It's the right place to start: everything goes through it. Our clients' code, the GitHub, Google, Notion and Slack tokens, and the agents' terminals I follow from my laptop or my phone. Exactly what an attacker would want to record today and decrypt in a few years.

## What can be done today, and what will wait

A quantum computer would break RSA and elliptic curves, so two things: the key exchange that encrypts a connection, and signatures. They don't have the same urgency.

The key exchange is now, because of "harvest now, decrypt later": traffic recorded today becomes readable the day the machine exists. The fix already exists, as a hybrid exchange, the classical X25519 curve combined with ML-KEM-768. In TLS 1.3, it's the `X25519MLKEM768` group; in SSH, the `mlkem768x25519-sha256` algorithm (OpenSSH 9.9 and later). Both client and server must offer it, otherwise the connection falls back to X25519 alone, with no error or warning.

Signatures are another project. A signature that has already been verified can't be forged after the fact, but the algorithm will have to change before today's keys become forgeable, and the ecosystem isn't ready. [Jim Manico](https://x.com/manicode), an application security trainer, said so bluntly in reply to another post by Matthew Prince:

[![Jim Manico replies to Matthew Prince: following the NSA advice isn't practical right away, post-quantum signed JWTs don't fit in a cookie and certificate authorities don't sign with post-quantum algorithms yet](tweet-manicode.jpg)](https://x.com/manicode/status/2128404406911782984)

He's right about signatures. For the key exchange, though, almost everything already exists: that's what we worked on.

## Telling whether a connection is already post-quantum

On the server side, the simplest way is to ask a recent client what it negotiated. It needs OpenSSL 3.5 or later, otherwise the client doesn't even offer the hybrid group and you learn nothing. A `debian:13-slim` container does the job:

```bash
$ openssl s_client -connect api.anthropic.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Negotiated TLS1.3 group: X25519MLKEM768

$ openssl s_client -connect github.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Peer Temp Key: X25519, 253 bits
```

Anthropic, OpenAI, Google, 1Password, Notion, Cloudflare and Tailscale pick the hybrid group. github.com, Slack, Qonto and OVH's API stay on X25519, whatever the client.

On the client side, you have to ask the tool itself. In Node, `getEphemeralKeyInfo()` gives the negotiated group:

```bash
$ node -e 'const s=require("tls").connect(443,"api.notion.com",{servername:"api.notion.com"},
    ()=>{console.log(s.getEphemeralKeyInfo());s.end()})'
{ type: 'ECDH', name: 'X25519', size: 253 }            # node 18, Debian 12 package
{ type: 'TLSGroup', name: 'X25519MLKEM768' }           # node 26, official build
```

For tools you can't instrument (curl, git, a Go CLI), point them at a fake local server, `openssl s_server -trace` with a self-signed certificate, and read the groups offered in their ClientHello. The connection fails on the certificate, so nothing useful is sent.

In SSH, `ssh -v` prints the negotiated algorithm:

```bash
$ ssh -v git@github.com 2>&1 | grep 'kex: algorithm'
debug1: kex: algorithm: mlkem768x25519-sha256
```

## What was already fine

More than I expected. Claude Code ships BoringSSL and negotiates `X25519MLKEM768` with Anthropic's API. `gh` and the Go CLIs (1Password, Google) have offered the hybrid group since Go 1.24. The server's own SSH, on Debian 13, negotiates `mlkem768x25519-sha256` by default. And our websites, behind Vercel or Cloudflare, are hybrid without us doing anything.

## What wasn't: the Debian 12 image

The rest of the image ran on `debian:12-slim`, so on OpenSSL 3.0. Debian freezes its package versions when a stable release comes out, and OpenSSL only added ML-KEM in 3.5, in April 2025. Debian 12 isn't less secure, its libraries are simply too old for the hybrid exchange. As a result, curl, Python, Ruby and Debian's Node package (18.20.4, linked to the system OpenSSL) all went out with X25519: the Notion and Slite MCP servers, the scripts that call Google, Cloudflare or Langfuse.

We saw the same thing at a client, more strikingly. Their front end, behind a recent load balancer and CDN, already negotiates `X25519MLKEM768` for free. But their API calls OpenAI and Anthropic from a Debian 12 image: those outgoing calls, with the API keys and everything sent to the model, use a classical key exchange. The server on the other end can do it, the client just doesn't offer it. Moving the image to Debian 13 (OpenSSL 3.5) is enough.

That's what we did on orca-host in [PR #110](https://github.com/qrafttech/orca-host/pull/110): `debian:13-slim` everywhere, and the official build of Node's latest LTS (26.14.0) instead of the Debian package. For Node, it isn't about TLS, Debian 13's Node 20 would link OpenSSL 3.5 too, but it has been out of support since April. On the package side, only the `t64` names changed (`libasound2t64`, `libcups2t64`…). The image now runs on our server. Measured by reading each tool's ClientHello:

| | Debian 12 | Debian 13 |
|---|---|---|
| node | 18.20.4, OpenSSL 3.0: X25519 | 26.14.0, OpenSSL 3.5: **X25519MLKEM768** |
| curl, Python, Ruby | OpenSSL 3.0: X25519 | OpenSSL 3.5: **X25519MLKEM768** |
| git over HTTPS | GnuTLS 3.7.9: classical | GnuTLS 3.8.9: classical |

## git: going through SSH

git stayed classical despite Debian 13. Debian's git goes through `libcurl-gnutls`, and Debian 13's GnuTLS is built without ML-KEM. And even with a hybrid client, github.com only accepts X25519 over HTTPS. The code we clone and push, and the token that authorizes it, went under a classical key exchange.

GitHub's SSH, on the other hand, negotiates `mlkem768x25519-sha256`. [PR #111](https://github.com/qrafttech/orca-host/pull/111) adds OpenSSH 10 to the image and moves git to SSH, as an option: a key dedicated to the server, registered on GitHub, and a rewrite of `https://github.com/` URLs to `git@github.com:` in the agents' environment. It's merged, but not turned on yet on our side: the server's key is still to be created. The SSH config allows only the two post-quantum exchanges, with GitHub's host keys pinned:

```ssh-config
Host github.com
    User git
    IdentityFile ~/.ssh/github
    IdentitiesOnly yes
    UserKnownHostsFile /etc/ssh/github_known_hosts
    StrictHostKeyChecking yes
    KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512
```

`gh` stays on HTTPS: GitHub's API only exists over HTTPS, and GitHub picks X25519 there although `gh` offers ML-KEM. PRs, issues, CI logs and the token still go classical, and there's nothing to do on our side: `gh` will move to the hybrid group the day GitHub turns it on. [Matteo Collina](https://x.com/matteocollina), of the Node.js technical steering committee, reached the same conclusion migrating his own machine:

[![Matteo Collina: I tried to fully migrate my dev workflow to post-quantum crypto, encryption is mostly there, but GitHub and GnuPG still leave my SSH auth and signing identity in the classical era](tweet-matteocollina.jpg)](https://x.com/matteocollina/status/2128537306441171161)

A detail if you're on a Mac: Apple's SSH policy puts `ecdh-sha2-nistp256` first, so a Mac negotiates a classical curve even with a server that does the hybrid exchange. One line at the top of `~/.ssh/config` fixes it:

```ssh-config
KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512,curve25519-sha256,ecdh-sha2-nistp256
```

Same thing with the SSH libraries embedded in languages: `net-ssh`, in Ruby, has no hybrid exchange at all. When an application opens an SSH or SFTP connection itself, its library decides, not the system's OpenSSH.

## The tailnet

This was the most exposed part. I connect to the server through Tailscale, and everything goes through it: the terminals, the agents' sessions, what they print. Tailscale's tunnel is WireGuard, whose key exchange relies on Curve25519, so classical, and there was nothing we could do about it on our side.

On December 2, Tailscale released [v1.106.3](https://tailscale.com/changelog), which adds ML-KEM-768 to the WireGuard handshake between two devices. It's on by default, with no configuration, but only when both devices run 1.106 or later: otherwise the connection falls back to the classical handshake. Renovate bumped orca-host's Tailscale image the next day. What's left is the other end, the laptop and the phone. Since 1.106.4, you can check it:

```bash
$ tailscale status --verbose    # a hybrid-pq label on each post-quantum peer
$ tailscale status --json       # "Protocol": "wg-v1-ts-pqh-v1"
```

According to [Tailscale's docs](https://tailscale.com/docs/concepts/post-quantum-cryptography), the connection to the coordination server is still X25519 for now, and Tailnet Lock still signs with Ed25519.

## What stays classical

What's left no longer depends on us: GitHub's API, Slack, Qonto, OVH's API. For vendors that haven't announced anything, the advisory recommends a questionnaire, "Post-quantum questions to ask your vendors": that's our next step. And signatures (GPG keys, JWTs, certificates) are a separate project: what we can do right away is give an expiry date to keys that have none, and make a JWT's algorithm something you change in config rather than in code.
