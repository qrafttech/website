---
title: "Surveiller notre serveur d'agents avec Beszel, pas avec 700 lignes de Python"
slug: surveiller-notre-serveur-d-agents-avec-beszel-pas-avec-700-lignes-de-python
date: 2027-01-11
author: "Nicolas Rouanne"
cover: "cover.jpg"
social: "social.jpg"
excerpt: "Notre serveur d'agents ramait. Un agent a écrit 700 lignes de Python pour nous dire pourquoi, alors que Beszel était déjà dans le repo, jamais déployé. Ce qu'il montre, comment le lire, et ce qui lui manque."
---

Nos agents de code tournent sur une machine distante, [orca-host](https://github.com/qrafttech/orca-host) : un VPS OVH à 8 vCPU, avec un disque de boot et un disque de données qui porte `/home/orca`. [Orca](https://github.com/stablyai/orca) y lance une session Claude Code par tâche, toutes dans un seul container, `orca-host`, et chaque worktree peut démarrer sa propre stack Docker de dev (une base, un serveur…). En décembre, l'hôte semblait lent, donc j'ai demandé à un agent de trouver ce qui le ralentissait et de me le dire en langage clair.

## 700 lignes de Python

L'agent est revenu avec un « doctor », environ 700 lignes de Python ([PR #131](https://github.com/qrafttech/orca-host/pull/131)). Il lit les compteurs de pression du noyau ([PSI](https://docs.kernel.org/accounting/psi.html)), la latence de chaque disque, les cgroups des containers, les I/O de chaque processus et les OOM kills, puis donne un verdict en une phrase, suivi du détail :

```
BAD  Slow because of the disk of /home/orca (sdb): tasks waited
     on disk I/O 24% of the time (last 10 seconds), and sdb takes
     55.3 ms on average since boot (the boot disk, sda: 0.7 ms).
     The agents (orca-host) spend 24% of their time waiting on disk.
```

Il a trouvé de vraies choses. Le disque de données répondait en 55 ms par opération en moyenne, contre 0,7 ms pour le disque de boot : on savait ce disque lent, [on l'avait mesuré](/blog/une-stack-docker-par-worktree-d-agent) en donnant à chaque worktree sa stack Docker. Au pire moment, les tâches attendaient le disque 84 % du temps, et les agents 91 % du leur. Et le noyau avait tué 62 processus faute de mémoire depuis le boot.

La première version était un service web de plus, avec sa page, son port et son JSON. C'est pas trop le modèle du projet, donc c'est devenu une commande. Puis je me suis arrêté là : je ne voulais pas merger 700 lignes d'un script sans savoir s'il allait servir.

## Ce qu'on avait déjà

[Beszel](https://beszel.dev), un outil de monitoring open source (MIT, un hub et un agent), était déjà mergé dans orca-host ([PR #130](https://github.com/qrafttech/orca-host/pull/130)). Il n'avait jamais été déployé sur cet hôte, faute d'un `make rebuild`. Je croyais que tout arrivait avec notre image Docker, mais seule l'image arrive toute seule sur l'hôte : le `compose.yaml`, où vit Beszel, n'y passe qu'au rebuild.

Un rebuild plus tard (une réinstallation OVH qui garde le disque de données), Beszel répond sur `http://<hôte>`, avec une connexion automatique, et n'est joignable que par le tailnet.

## Lire la mémoire

Beszel affiche la mémoire en Go, pas en pourcentage, et son total trompe. À 23 h 07, le tooltip montre 3,14 Go utilisés, 8,40 Go de cache et de buffers, et un « Total » de 11,54 Go. Le cache, c'est de la mémoire que Linux rend dès qu'un processus en demande : l'utilisation réelle, c'est 3,14 Go sur 23, environ 14 %. Le pourcentage est sur la page d'accueil, dans le tableau All Systems, et il ne compte que ce qui est utilisé.

![Le graphe mémoire de Beszel : à 23 h 07, Cache / Buffers 8,40 Go, Used 3,14 Go, Total 11,54 Go](memoire-used-cache.png "Le cache compte dans le total, mais Linux le rend dès qu'on en a besoin")

## Chaque container

Pour vérifier qu'il voit chaque container, j'ai lancé une stack de dev de [Twenty](https://twenty.com), le CRM open source : une image tout-en-un avec Postgres, Redis, ClickHouse, le serveur et un worker de tâches de fond. Au premier démarrage (création de la base, migrations, installation de l'app), elle est montée à 28 % du CPU de l'hôte et 6,4 Go de RAM, et le worker seul prenait 3 Go et 1,3 cœur. Une fois installée, elle retombe sous 1 % du CPU et à 2,3 Go.

![Les graphes Docker de Beszel sur une heure : CPU et mémoire de chaque container, avec le pic de la stack Twenty vers 23 h 45](cpu-par-container.jpg "À 23 h 45, la stack Twenty prend 25 % du CPU de l'hôte. En mémoire, c'est la courbe jaune : les couleurs changent d'un graphe à l'autre")

## Ce qu'il ne montre pas

Beszel ne montre pas la pression du noyau, le premier signal du doctor. Quand j'en ai besoin, `cat /proc/pressure/io` la donne, [comme la dernière fois](/blog/combien-de-sessions-claude-code-tient-une-vm-et-a-quel-prix).

Il n'a pas non plus de vue par agent ni par worktree : tous les agents partagent un container, donc Beszel s'arrête à « orca-host : 3 Go ». Quand je veux savoir quel agent consomme, je demande à un agent, et il lance `ps`, sans code de plus.

Pas de HTTPS, et ce n'est pas un problème : le tailnet (WireGuard) chiffre déjà tout, et le port n'est pas ouvert sur Internet. Les certificats Tailscale auraient en plus publié le nom de l'hôte dans les logs de Certificate Transparency.

## Le doctor reste dans sa PR

Beszel suffit pour l'instant, et le doctor n'est pas mergé. En review, ma première question est « qu'est-ce qu'on peut enlever ? ». Cette fois, la réponse était la PR entière, et la prochaine fois je regarderai ce que montre l'outil qu'on a déjà avant d'en demander un nouveau à un agent.
