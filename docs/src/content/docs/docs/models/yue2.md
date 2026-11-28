---
title: YuE2
description: Make songs, arrange covers, turn tunes into songs, and add song endings with YuE2.
eyebrow: Models
---

YuE2 makes songs from a style prompt and optional lyrics. It can also
arrange a song around a recording's melody and chords, build a song from
a tune you record, or add an ending to a song.

## Install

Use Cantor node 0.2.13 or later. If you already have a node, run
[`cantor upgrade`](/docs/node/upgrade/) before pulling YuE2.

```sh
cantor pull yue2:3b-balanced
```

Balanced is a starting point. Choose Fast for a smaller download and fewer
default generation steps, or Quality for the BF16 generation weights.

| Variant | Disk space for weights |
| --- | ---: |
| `yue2:3b-fast` | 4.2 GB |
| `yue2:3b-balanced` | 5.4 GB |
| `yue2:3b-quality` | 8.8 GB |

These are decimal gigabytes. A pull also downloads the engine and any required
runtime. YuE2 has CPU backends on Linux and macOS, CUDA and Vulkan on Linux
x86-64, and Metal on Apple Silicon. All variants carry the CC BY-NC 4.0 licence.

One pull downloads all five model files from R2. The generation backbone
predicts music codes and the VAE decodes the finished sound. MERT-v2-FullSong
extracts features from recordings, SheetSage2 transcribes melody and chords,
and the real-audio tokenizer turns an ending into music codes YuE2 can
continue. All three variants share the VAE and the audio checkpoints.

If you already have YuE2, pull your variant again after upgrading to fetch
the three audio files and reuse the generation weights on disk. Run
`cantor restart` if the pull reports that a new engine is ready.

## In the app

- **A version.** Open a song or a recording in the phone library and choose
  **A version**. YuE2 follows the melody and chords it transcribes. Leave the
  style prompt blank to use the song's available description or the model's
  default, or write a new style such as “lo-fi Rhodes and brushed drums.”
  Keep the source lyrics when available, supply your own, or choose no lyrics.
- **A tune.** Open the composer, choose **A tune**, and record yourself humming,
  whistling, or playing one melody. YuE2 builds an arrangement around the notes
  and timing from that recording. Describe the arrangement and choose whether
  to supply lyrics.
- **Longer.** Open a song held by the node and choose **Longer**. Pick how much
  time to add and describe the continuation. YuE2 uses the final seconds as
  context, and Cantor appends the new ending. The whole result can be up to
  six minutes.

## From the terminal

```sh
cantor generate "Intimate piano trio" --model yue2:3b-balanced -o piano.wav

cantor generate "Lo-fi Rhodes and brushed drums" --model yue2:3b-balanced \
  --source recording.flac -o cover.wav

cantor generate "Fingerpicked guitar and soft bass" --model yue2:3b-balanced \
  --source melody.wav --tune -o tune.wav

cantor generate "A gentle piano ending" --model yue2:3b-balanced \
  --longer SONG_ID --add 30 --at end -o longer.wav
```

For `SONG_ID`, use the ID printed when you submit a terminal job with
`--detach`. Check that the job has finished with `cantor queue`. Add
`--lyrics` to supply the words you want YuE2 to sing.
[`cantor generate`](/docs/node/generate/) explains the other options.
