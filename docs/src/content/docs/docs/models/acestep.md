---
title: ACE-Step
description: Generate songs and lyrics, make covers, arrange tunes, or extend songs with ACE-Step 1.5.
eyebrow: Models
---

ACE-Step 1.5 makes songs from a style prompt. You can write your own lyrics,
let ACE-Step write them, or choose an instrumental arrangement.

## Install

```sh
cantor pull acestep:1.5-quality
```

| Variant | Disk space for weights |
| --- | ---: |
| `acestep:1.5-fast` | 3.5 GB |
| `acestep:1.5-balanced` | 5.6 GB |
| `acestep:1.5-quality` | 8.7 GB |

Fast is the smallest download. ACE-Step has CPU backends on Linux and macOS,
CUDA and Vulkan on Linux x86-64, and Metal on Apple Silicon. The model
licence is Apache-2.0.

## In the app

- **New song.** Describe the sound and choose who writes the lyrics.
- **A version.** Start with a library song or a recording on your phone.
  Use **Follow** to set how closely the cover follows the source. Choose
  whether to keep the source voice and lyrics or supply new words.
- **A tune.** Record yourself humming, whistling, or playing a melody. Use
  **Full song** to repeat a short tune to the chosen length before generation.
- **Longer.** Choose how much audio to add, then choose the start or the end.

## From the terminal

```sh
cantor generate "A slow blues with brushed drums" --model acestep:1.5-fast -o blues.wav

cantor generate "Warm electric piano and upright bass" --model acestep:1.5-fast \
  --source melody.wav --tune -o arrangement.wav
```

Use `--lyrics "[Instrumental]"` for an instrumental. See
[`cantor generate`](/docs/node/generate/) for cover and extension options.
