---
title: "Post-quantum on our coding agents' server"
slug: post-quantum-on-our-coding-agents-server
date: 2026-12-04
author: "Nicolas Rouanne"
cover: "cover.jpg"
excerpt: "How to tell whether a connection is already post-quantum, what already was on our coding agents' server, and what we changed."
---

**TL;DR**

- To tell whether a connection is post-quantum: `openssl s_client` (OpenSSL 3.5), `ssh -v`, or `getEphemeralKeyInfo()` in Node.
- Claude Code, `gh`, the server's SSH and our sites already were.
- Our Debian 12 image (OpenSSL 3.0) wasn't: we moved it to Debian 13.
- git moves to SSH (merged, not enabled yet), and Tailscale 1.106 adds ML-KEM to the tunnel.
- GitHub's API, Slack, Qonto and OVH's API stay classical.

On Thursday, December 3, [Matthew Prince](https://x.com/eastdakota), Cloudflare's CEO, posted this:

[![Matthew Prince: do not ignore this, do not underestimate it, it is urgent to move encrypted systems to post-quantum standards, quoting the joint statement from Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, Oracle and SpaceX](tweet-eastdakota.jpg)](https://x.com/eastdakota/status/2128329678633287903)

Two days earlier, the NSA had published ["Immediate Actions: Push Toward PQC"](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF), asking to move "immediately" to post-quantum cryptography, and [Octave Klaba](https://x.com/olesovhcom), OVHcloud's founder, turned it into [a guide on the OVHcloud blog](https://blog.ovhcloud.com/en/posts/rsa-ecc-switch-paic-encryption/). From Thursday morning to Friday noon, we looked at what it meant for [orca-host](https://github.com/qrafttech/orca-host), the server our coding agents run on, which carries our clients' code and our tokens.

## Key exchange first

A quantum computer would break two things: the key exchange that encrypts a connection, and signatures. The key exchange is the urgent one, because of "harvest now, decrypt later": traffic recorded today becomes readable the day a quantum computer exists.

The fix already exists, a hybrid exchange that combines X25519 and ML-KEM-768. In TLS 1.3 it's the `X25519MLKEM768` group, in SSH the `mlkem768x25519-sha256` algorithm (OpenSSH 9.9 and later). Both client and server have to offer it, otherwise the connection falls back to X25519 without a word.

For signatures, the ecosystem isn't ready, as [Jim Manico](https://x.com/manicode), an application security trainer, pointed out:

[![Jim Manico replies to Matthew Prince: following the NSA advice isn't practical right away, post-quantum signed JWTs don't fit in a cookie and certificate authorities don't sign with post-quantum algorithms yet](tweet-manicode.jpg)](https://x.com/manicode/status/2128404406911782984)

## Checking a connection

With OpenSSL 3.5 or later (a `debian:13-slim` container will do), `openssl s_client` shows the group the server picked:

```bash
$ openssl s_client -connect api.anthropic.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Negotiated TLS1.3 group: X25519MLKEM768

$ openssl s_client -connect github.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Peer Temp Key: X25519, 253 bits
```

Anthropic, OpenAI, Google, Notion or Cloudflare pick the hybrid group, github.com, Slack or Qonto stay on X25519.

On the client side, in Node, `getEphemeralKeyInfo()` gives the negotiated group:

```bash
$ node -e 'const s=require("tls").connect(443,"api.notion.com",{servername:"api.notion.com"},
    ()=>{console.log(s.getEphemeralKeyInfo());s.end()})'
{ type: 'ECDH', name: 'X25519', size: 253 }            # node 18, Debian 12 package
{ type: 'TLSGroup', name: 'X25519MLKEM768' }           # node 26, official build
```

A tool you can't instrument (curl, git, a Go CLI), you point at a local `openssl s_server -trace` and read the groups it offers in its ClientHello. In SSH, `ssh -v` is enough:

```bash
$ ssh -v git@github.com 2>&1 | grep 'kex: algorithm'
debug1: kex: algorithm: mlkem768x25519-sha256
```

## What was already fine

Claude Code (which ships BoringSSL), `gh` and the Go CLIs, the server's own SSH on Debian 13, and our sites behind Vercel or Cloudflare already negotiated the hybrid exchange.

## The Debian 12 image

The rest of the image ran on Debian 12, so on OpenSSL 3.0, which doesn't know ML-KEM. curl, Python, Ruby and Debian's Node all went out with X25519. We saw the same thing at a client, whose front end is hybrid thanks to its CDN, but whose calls to OpenAI and Anthropic go out classical because of the base image.

[PR #110](https://github.com/qrafttech/orca-host/pull/110) moves the image to `debian:13-slim`, with the official Node 26 build:

| | Debian 12 | Debian 13 |
|---|---|---|
| node | 18.20.4, OpenSSL 3.0: X25519 | 26.14.0, OpenSSL 3.5: **X25519MLKEM768** |
| curl, Python, Ruby | OpenSSL 3.0: X25519 | OpenSSL 3.5: **X25519MLKEM768** |
| git over HTTPS | GnuTLS 3.7.9: classical | GnuTLS 3.8.9: classical |

## git over SSH

git stays classical over HTTPS, because Debian's git goes through a GnuTLS built without ML-KEM, and github.com only accepts X25519. GitHub's SSH, on the other hand, negotiates `mlkem768x25519-sha256`. [PR #111](https://github.com/qrafttech/orca-host/pull/111) moves git to SSH, with a config that only allows post-quantum exchanges. It's merged, but not enabled on our side yet, the server's key is still to be created.

```ssh-config
Host github.com
    User git
    IdentityFile ~/.ssh/github
    IdentitiesOnly yes
    UserKnownHostsFile /etc/ssh/github_known_hosts
    StrictHostKeyChecking yes
    KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512
```

`gh` stays classical, GitHub's API only exists over HTTPS. [Matteo Collina](https://x.com/matteocollina), from the Node.js technical steering committee, came to the same conclusion on his own machine:

[![Matteo Collina: I tried to fully migrate my dev workflow to post-quantum crypto, encryption is mostly there, but GitHub and GnuPG still leave my SSH auth and signing identity in the classical era](tweet-matteocollina.jpg)](https://x.com/matteocollina/status/2128537306441171161)

On a Mac, Apple's SSH policy puts `ecdh-sha2-nistp256` first. One line at the top of `~/.ssh/config` fixes it:

```ssh-config
KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512,curve25519-sha256,ecdh-sha2-nistp256
```

## The tailnet

We connect to the server over Tailscale, so over WireGuard, whose key exchange is classical. Tailscale [1.106.3](https://tailscale.com/changelog), released on December 2, adds ML-KEM-768 to the handshake, by default, when both devices run 1.106 or later. The server's image is up to date, the laptop and the phone are next. Since 1.106.4, you can check it:

```bash
$ tailscale status --verbose    # a hybrid-pq label on each post-quantum peer
$ tailscale status --json       # "Protocol": "wg-v1-ts-pqh-v1"
```

## What stays classical

GitHub's API, Slack, Qonto and OVH's API stay on X25519, and that's not up to us. We'll send them the questions the NSA advisory suggests asking vendors.
