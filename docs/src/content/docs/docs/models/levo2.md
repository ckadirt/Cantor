---
title: LeVo2
description: Make songs from prompts and optional lyrics with Tencent SongGeneration.
eyebrow: Models
---

LeVo2 is Cantor's name for Tencent SongGeneration. The catalog offers
generation from a style prompt with optional lyrics.

## Install

```sh
cantor pull levo2:1.0-fast
```

| Variant | Disk space for weights |
| --- | ---: |
| `levo2:1.0-fast` | 2.8 GB |
| `levo2:1.0-balanced` | 5.0 GB |
| `levo2:1.0-quality` | 10.9 GB |

The published backends are Linux x86-64 CPU, CUDA, and Vulkan. The catalog
lists the Tencent SongGeneration License for academic, research, and
education use.

## In the app

Open **New song**, choose LeVo2 on a node that has it installed, and describe
the genre, instruments, and mood. Add any words you want it to sing under
**Words**.

## From the terminal

```sh
cantor generate "Upbeat indie rock with clean guitars" --model levo2:1.0-fast \
  --duration 20 --seed 7 -o indie.wav
```

Add `--lyrics` to supply the words for a song. See
[`cantor generate`](/docs/node/generate/) for the other options.
