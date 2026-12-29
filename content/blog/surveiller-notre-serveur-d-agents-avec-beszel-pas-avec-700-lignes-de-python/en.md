---
title: "Monitoring our agent server with Beszel, not 700 lines of Python"
slug: monitoring-our-agent-server-with-beszel-not-700-lines-of-python
date: 2027-01-11
author: "Nicolas Rouanne"
cover: "cover.jpg"
social: "social.jpg"
excerpt: "Our agent server felt slow. An agent wrote 700 lines of Python to tell us why, while Beszel was already in the repo, never deployed. What it shows, how to read it, and what it misses."
---

Our coding agents run on a remote machine, [orca-host](https://github.com/qrafttech/orca-host): an OVH VPS with 8 vCPUs, a boot disk, and a data disk that holds `/home/orca`. [Orca](https://github.com/stablyai/orca) runs one Claude Code session per task, all of them in a single container, `orca-host`, and each worktree can start its own Docker dev stack (a database, a server…). In December the host felt slow, so I asked an agent to find out what was slowing it down and to tell me in plain words.

## 700 lines of Python

The agent came back with a "doctor", about 700 lines of Python ([PR #131](https://github.com/qrafttech/orca-host/pull/131)). It reads the kernel's pressure counters ([PSI](https://docs.kernel.org/accounting/psi.html)), the latency of each disk, the containers' cgroups, each process's I/O and the OOM kills, then gives a verdict in one sentence, followed by the detail:

```
BAD  Slow because of the disk of /home/orca (sdb): tasks waited
     on disk I/O 24% of the time (last 10 seconds), and sdb takes
     55.3 ms on average since boot (the boot disk, sda: 0.7 ms).
     The agents (orca-host) spend 24% of their time waiting on disk.
```

It found real things. The data disk answered in 55 ms per operation on average, against 0.7 ms for the boot disk: we knew that disk was slow, [we had measured it](/en/blog/one-docker-stack-per-agent-worktree) while giving each worktree its own Docker stack. At the worst moment, tasks were waiting on the disk 84 % of the time, and the agents 91 % of theirs. And the kernel had killed 62 processes for lack of memory since boot.

The first version was one more web service, with its page, its port and its JSON. That's not really how the project works, so it became a command. Then I stopped there: I didn't want to merge 700 lines of a script without knowing whether we would use it.

## What we already had

[Beszel](https://beszel.dev), an open-source monitoring tool (MIT, a hub and an agent), was already merged into orca-host ([PR #130](https://github.com/qrafttech/orca-host/pull/130)). It had never been deployed on this host, for want of a `make rebuild`. I thought everything came with our Docker image, but only the image reaches the host on its own: the `compose.yaml`, where Beszel lives, only gets there with a rebuild.

One rebuild later (an OVH reinstall that keeps the data disk), Beszel answers at `http://<host>`, logs you in automatically, and can only be reached through the tailnet.

## Reading the memory

Beszel shows memory in GB, not as a percentage, and its total is misleading. At 11:07 pm, the tooltip shows 3.14 GB used, 8.40 GB of cache and buffers, and a "Total" of 11.54 GB. The cache is memory Linux gives back as soon as a process asks for it: what's actually used is 3.14 GB out of 23, about 14 %. The percentage is on the home page, in the All Systems table, and it only counts what's used.

![Beszel's memory chart: at 11:07 pm, Cache / Buffers 8.40 GB, Used 3.14 GB, Total 11.54 GB](memoire-used-cache.png "The cache counts in the total, but Linux gives it back as soon as it's needed")

## Each container

To check that it sees each container, I started a dev stack of [Twenty](https://twenty.com), the open-source CRM: an all-in-one image with Postgres, Redis, ClickHouse, the server and a background job worker. On first start (creating the database, running the migrations, installing the app), it went up to 28 % of the host's CPU and 6.4 GB of RAM, and the worker alone took 3 GB and 1.3 cores. Once installed, it falls back under 1 % of the CPU and to 2.3 GB.

![Beszel's Docker charts over one hour: CPU and memory of each container, with the Twenty stack's peak around 11:45 pm](cpu-par-container.jpg "At 11:45 pm, the Twenty stack takes 25 % of the host's CPU. In memory it's the yellow curve: the colors change from one chart to the other")

## What it doesn't show

Beszel doesn't show the kernel's pressure, the doctor's first signal. When I need it, `cat /proc/pressure/io` gives it, [as last time](/en/blog/how-many-claude-code-sessions-a-vm-holds-and-at-what-price).

It has no view per agent or per worktree either: all the agents share one container, so Beszel stops at "orca-host: 3 GB". When I want to know which agent is eating the machine, I ask an agent, and it runs `ps`, with no extra code.

No HTTPS, and that's fine: the tailnet (WireGuard) already encrypts everything, and the port isn't open to the Internet. Tailscale's certificates would also have published the host's name in the Certificate Transparency logs.

## The doctor stays in its PR

Beszel is enough for now, and the doctor isn't merged. In a review, my first question is "what can we remove?". This time the answer was the whole PR, and next time I'll look at what the tool we already have shows before asking an agent for a new one.
