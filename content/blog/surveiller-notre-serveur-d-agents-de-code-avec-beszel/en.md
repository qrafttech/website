---
title: "Monitoring our coding agent server with Beszel"
slug: monitoring-our-coding-agent-server-with-beszel
date: 2027-01-14
author: "Nicolas Rouanne"
cover: "cover.jpg"
social: "social.jpg"
excerpt: "Beszel was already in our agent server's repo, but never deployed. How it is set up, what it shows of each container, and what it misses."
---

Our coding agents run on a remote machine, [orca-host](https://github.com/qrafttech/orca-host): an OVH VPS where [Orca](https://github.com/stablyai/orca) runs one Claude Code session per task, all of them in a single container, `orca-host`. Each worktree can also start its own Docker dev stack (a database, a server…). In December the host felt slow, and I wanted to see what was eating it.

## Already in the repo

[Beszel](https://beszel.dev), an open-source monitoring tool (MIT, a hub and an agent), was already merged into orca-host ([PR #130](https://github.com/qrafttech/orca-host/pull/130)), but had never been deployed on this host. I thought everything came with our Docker image, but the `compose.yaml`, where Beszel lives, only gets there with a `make rebuild`.

In that `compose.yaml`, the hub and the agent run side by side:

```yaml
beszel:
  image: henrygd/beszel:0.21.2
  network_mode: host
  command: [serve, --http=0.0.0.0:80]
  environment:
    USER_EMAIL: ${GIT_AUTHOR_EMAIL:?}
    AUTO_LOGIN: ${GIT_AUTHOR_EMAIL:?}
  volumes:
    - ${ORCA_DATA:-./data}/beszel/hub:/beszel_data
    - beszel-socket:/beszel_socket

beszel-agent:
  image: henrygd/beszel-agent:0.21.2
  network_mode: host
  environment:
    LISTEN: /beszel_socket/beszel.sock
    KEY_FILE: /hub.pub
  volumes:
    - beszel-socket:/beszel_socket
    - ${ORCA_DATA:-./data}/beszel/hub/id_ed25519.pub:/hub.pub:ro
    - /var/run/docker.sock:/var/run/docker.sock:ro
```

The hub and the agent talk over a Unix socket, so the agent opens no port, and the agent reads the Docker socket to see each container. `AUTO_LOGIN` logs every visitor in: the hub can only be reached through the tailnet, so the tailnet is the gate. After the rebuild, Beszel answers at `http://<host>`.

## Memory

Beszel's memory chart stacks the memory used by processes, at the bottom, and Linux's cache, on top. The tooltip adds both into a "Total", and that total is misleading, because Linux gives its cache back as soon as a process asks for memory. What counts is the bottom layer, a little over 3 GB out of 23 that evening. The percentage on the home page only counts that layer.

![Beszel's memory chart at 11:07 pm: cache and buffers stacked on top of the used memory, and a total that adds both](memoire-used-cache.png "The cache counts in the total, but Linux gives it back as soon as it's needed")

## Each container

To check that it sees each container, I started a dev stack of [Twenty](https://twenty.com), the open-source CRM, in an all-in-one image with Postgres, Redis, ClickHouse, the server and a worker. On first start, while it created the database and ran the migrations, it took a quarter of the host's CPU and more than 6 GB of RAM. Once installed, it barely uses any CPU, and a little over 2 GB of RAM.

![Beszel's Docker charts over one hour: CPU and memory of each container, with the Twenty stack's peak around 11:45 pm](cpu-par-container.jpg "The Twenty stack's peak on first start. The colors change from one chart to the other: in memory, it's the yellow one")

## What it doesn't show

For now Beszel is enough, with two gaps. It doesn't show the kernel's pressure ([PSI](https://docs.kernel.org/accounting/psi.html)), the share of time tasks wait for a CPU, memory or a disk. When I need it, `cat /proc/pressure/io` gives it, [as last time](/en/blog/how-many-claude-code-sessions-a-vm-holds-and-at-what-price).

And it has no view per agent: all the agents share one container, so Beszel stops at that container. When I want to know which agent is eating the machine, I ask an agent, and it runs `ps`.

There's no HTTPS either, and that's fine: the tailnet (WireGuard) already encrypts everything, and the port isn't open to the Internet. Tailscale's certificates would also have published the host's name in the Certificate Transparency logs.
