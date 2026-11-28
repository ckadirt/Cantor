---
title: MiniMax Music 3
description: Make a song from your lyrics and a style prompt with MiniMax Music 3.
eyebrow: Models
---

MiniMax Music 3 turns supplied lyrics into a song in the style you describe.
Include both a caption and the words you want it to sing.

## Install

```sh
cantor pull minimax-music3:1.0-fast
```

| Variant | Disk space for weights |
| --- | ---: |
| `minimax-music3:1.0-fast` | 8.1 GB |
| `minimax-music3:1.0-balanced` | 9.8 GB |
| `minimax-music3:1.0-quality` | 28.5 GB |

The published backends are Linux x86-64 CPU, CUDA, and Vulkan. The catalog
lists the MiniMax Music 3 Community License.

## In the app

Open **New song**, select MiniMax Music 3, and describe the arrangement.
Fill in **Words** with the lyrics you want it to use.

## From the terminal

```sh
cantor generate "A mellow folk song with acoustic guitar" --model minimax-music3:1.0-fast \
  --lyrics "Morning lights the rooftops, and the quiet streets awake" -o morning.wav
```

[`cantor generate`](/docs/node/generate/) explains the other options.
