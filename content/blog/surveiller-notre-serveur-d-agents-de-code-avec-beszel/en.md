---
title: "Monitoring our coding agent server with Beszel"
slug: monitoring-our-coding-agent-server-with-beszel
date: 2027-01-11
author: "Nicolas Rouanne"
cover: "cover.jpg"
social: "social.jpg"
excerpt: "Beszel was already in our agent server's repo, but never deployed. How it is set up, how to read its memory chart, what it shows of each container, and what it misses."
---

Our coding agents run on a remote machine, [orca-host](https://github.com/qrafttech/orca-host): an OVH VPS with 8 vCPUs, a boot disk, and a data disk that holds `/home/orca`. [Orca](https://github.com/stablyai/orca) runs one Claude Code session per task, all of them in a single container, `orca-host`, and each worktree can start its own Docker dev stack (a database, a server…). In December the host felt slow, and I wanted to see what was eating it.

## Already in the repo

[Beszel](https://beszel.dev), an open-source monitoring tool (MIT, a hub and an agent), was already merged into orca-host ([PR #130](https://github.com/qrafttech/orca-host/pull/130)), but had never been deployed on this host. I thought everything came with our Docker image, but only the image reaches the host on its own: the `compose.yaml`, where Beszel lives, only gets there with a `make rebuild`.

In that `compose.yaml`, the hub and the agent run side by side:

```yaml
beszel:
  image: henrygd/beszel:0.21.2
  network_mode: host
  command: [serve, --http=0.0.0.0:80]
  environment:
    USER_EMAIL: ${GIT_AUTHOR_EMAIL:?}
    AUTO_LOGIN: ${GIT_AUTHOR_EMAIL:?}
  configs:
    - source: beszel-systems
      target: /beszel_data/config.yml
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
    - ${ORCA_DATA:-./data}/beszel/disk:/extra-filesystems/data:ro
```

The hub and the agent talk over a Unix socket, so the agent opens no port. The agent reads the Docker socket to see each container, and a folder of the data disk mounted under `/extra-filesystems` makes it follow that disk too. A `config.yml` declares the host, and `AUTO_LOGIN` logs every visitor in: the hub can only be reached through the tailnet, so the tailnet is the gate. The hub's key pair and its user's password are made once, by the host's startup script.

After a rebuild (an OVH reinstall that keeps the data disk), Beszel answers at `http://<host>`.

## Reading the memory

Beszel shows memory in GB, not as a percentage, and its total is misleading. At 11:07 pm, the tooltip shows 3.14 GB used, 8.40 GB of cache and buffers, and a "Total" of 11.54 GB. The cache is memory Linux gives back as soon as a process asks for it: what's actually used is 3.14 GB out of 23, about 14 %. The percentage is on the home page, in the All Systems table, and it only counts what's used.

![Beszel's memory chart: at 11:07 pm, Cache / Buffers 8.40 GB, Used 3.14 GB, Total 11.54 GB](memoire-used-cache.png "The cache counts in the total, but Linux gives it back as soon as it's needed")

## Each container

To check that it sees each container, I started a dev stack of [Twenty](https://twenty.com), the open-source CRM: an all-in-one image with Postgres, Redis, ClickHouse, the server and a background job worker. On first start (creating the database, running the migrations, installing the app), it went up to 28 % of the host's CPU and 6.4 GB of RAM, and the worker alone took 3 GB and 1.3 cores. Once installed, it falls back under 1 % of the CPU and to 2.3 GB.

![Beszel's Docker charts over one hour: CPU and memory of each container, with the Twenty stack's peak around 11:45 pm](cpu-par-container.jpg "At 11:45 pm, the Twenty stack takes 25 % of the host's CPU. In memory it's the yellow curve: the colors change from one chart to the other")

## What it doesn't show

For now Beszel is enough, with two gaps. It doesn't show the kernel's pressure ([PSI](https://docs.kernel.org/accounting/psi.html)), the share of time tasks wait for a CPU, memory or a disk. When I need it, `cat /proc/pressure/io` gives it, [as last time](/en/blog/how-many-claude-code-sessions-a-vm-holds-and-at-what-price).

And it has no view per agent or per worktree: all the agents share one container, so Beszel stops at "orca-host: 3 GB". When I want to know which agent is eating the machine, I ask an agent, and it runs `ps`.

There's no HTTPS either, and that's fine: the tailnet (WireGuard) already encrypts everything, and the port isn't open to the Internet. Tailscale's certificates would also have published the host's name in the Certificate Transparency logs.
