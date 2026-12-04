---
title: "Post-quantum on our coding agents' server"
slug: post-quantum-on-our-coding-agents-server
date: 2026-12-04
author: "Nicolas Rouanne"
cover: "cover.jpg"
excerpt: "How to tell whether a connection is already post-quantum, what already was on our coding agents' server, and what we changed."
---

On Thursday, December 3, [Matthew Prince](https://x.com/eastdakota), Cloudflare's CEO, posted this:

[![Matthew Prince: do not ignore this, do not underestimate it, it is urgent to move encrypted systems to post-quantum standards, quoting the joint statement from Amazon, Anthropic, Apple, Cloudflare, Google, Microsoft, OpenAI, Oracle and SpaceX](tweet-eastdakota.jpg)](https://x.com/eastdakota/status/2128329678633287903)

The NSA had just published [an advisory](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF) along the same lines, and [Octave Klaba](https://x.com/olesovhcom) [a guide](https://blog.ovhcloud.com/en/posts/rsa-ecc-switch-paic-encryption/) on OVHcloud's blog. We looked at what it meant for [orca-host](https://github.com/qrafttech/orca-host), the server our coding agents run on.

## What matters

The key exchange, because of "harvest now, decrypt later": traffic recorded today becomes readable the day a quantum computer exists. The fix is a hybrid exchange, X25519 + ML-KEM-768, which both client and server have to offer.

## Checking a connection

```bash
$ openssl s_client -connect api.anthropic.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Negotiated TLS1.3 group: X25519MLKEM768      # hybrid

$ openssl s_client -connect github.com:443 </dev/null 2>/dev/null | grep -E 'group|Temp Key'
Peer Temp Key: X25519, 253 bits              # classical

$ ssh -v git@github.com 2>&1 | grep 'kex: algorithm'
debug1: kex: algorithm: mlkem768x25519-sha256
```

You need OpenSSL 3.5 or later: a `debian:13-slim` container will do.

## What we changed

Claude Code, `gh` and our sites were already hybrid. The rest of the image ran on Debian 12, so on OpenSSL 3.0, without ML-KEM: curl, Python, Ruby and Node went out classical. We saw the same thing at a client, whose calls to OpenAI and Anthropic go out classical because of the base image. [PR #110](https://github.com/qrafttech/orca-host/pull/110) moves the image to Debian 13:

| | Debian 12 | Debian 13 |
|---|---|---|
| node, curl, Python, Ruby | OpenSSL 3.0: X25519 | OpenSSL 3.5: **X25519MLKEM768** |
| git over HTTPS | GnuTLS: classical | GnuTLS: classical |

git stays classical over HTTPS, but GitHub's SSH is hybrid. [PR #111](https://github.com/qrafttech/orca-host/pull/111) moves git to SSH, with only post-quantum exchanges allowed. It's merged, not enabled yet: the server's key is still to be created.

```ssh-config
Host github.com
    KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512
```

On the tailnet, Tailscale [1.106.3](https://tailscale.com/changelog) adds ML-KEM-768 to the tunnel when both devices are up to date. The server's image is, the laptop and the phone are next.

## What stays classical

GitHub's API, Slack, Qonto and OVH's API. That's not up to us, and [Matteo Collina](https://x.com/matteocollina), from the Node.js technical steering committee, came to the same conclusion:

[![Matteo Collina: I tried to fully migrate my dev workflow to post-quantum crypto, encryption is mostly there, but GitHub and GnuPG still leave my SSH auth and signing identity in the classical era](tweet-matteocollina.jpg)](https://x.com/matteocollina/status/2128537306441171161)
