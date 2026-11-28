# Hacking the Cantor node

The node is the Rust daemon in `node/`. It owns the durable library, runs
generation, serves paired apps through the relay, and answers the local CLI over
a Unix control socket.

`node/crates/cantor-proto` is the wire vocabulary. `node/crates/cantor-node` is
everything else.

## Dependency direction

```text
CLI / control socket / relay adapters        translate
        ↓
application router + services                decide
        ↓
domain types and repository façades          own the truth
        ↓
SQLite / filesystem / engine / codecs        persist and compute
```

An adapter may depend on the core. The core may never depend on an adapter. If
`library/` starts importing from `relay/`, the layering is wrong.

## Module map

| Path | Owns |
| --- | --- |
| `transport/` | the generated transport constants; nothing else restates a bound |
| `secure.rs` | the Noise session: negotiation state, cipher state, session limits |
| `secure/negotiation.rs` | typed `secure.init` / `secure.handshake` / offer / refusal |
| `secure/fragment.rs` | fragment record framing and in-order reassembly, no Noise |
| `secure/inner.rs` | control JSON and artifact-chunk inner frames |
| `relay/` | carrier framing, session registry and fanout, connection loop, claim and reconnect policy, effect execution |
| `control/` | Unix socket, JSON-line wire, server and client, command workflows |
| `application/` | the router, per-topic services, and `ApplicationOutcome` |
| `library.rs` + `library/` | one `Library` façade over schema, jobs, songs, artifacts, recovery, sidecars, rows, durable filesystem |
| `jobs/`, `generation/` | scheduler, stop reasons, planning, the dedicated native worker, runner, failure policy |
| `jobs/operator.rs`, `library/queue.rs`, `control/commands/queue.rs`, `queue_cli.rs` | `cantor queue`: the owner's hand on every app's jobs. `library/queue.rs` holds the only job queries that cross owners; nothing under `application/` may reach them |
| `delivery/` | delivery repository, bounded worker, Opus encoder |
| `service.rs`, `process_lock.rs` | systemd/launchd adapters, detached lifecycle, config/socket lifetime locks |
| `runtime/` | `NodeState`, `SharedState`, and `NodeEvent` |
| `principal.rs` | `PrincipalId`, the canonical owner identity |
| `identity.rs`, `signing.rs`, `pairing.rs` | the node's Ed25519 identity, the domain-separated signing preimages, pairing tokens and the `cantor://pair` URI |
| `catalog.rs`, `store.rs` | the published model catalog and the content-addressed blob store for weights (`cantor pull`) |
| `backends.rs`, `engine.rs`, `accel.rs` | the engine manifest and engine store, loading an engine over its C ABI, and what backends this machine can run |
| `generate.rs`, `checkpoints.rs`, `capabilities.rs` | driving an engine's stages, durable stage checkpoints, and what each installed model advertises |
| `audio/` | decoding, tiling, and preparing audio sources (see "Audio prompts" below) |
| `cuda_runtime.rs` | the managed NVIDIA runtime (see "CUDA runtime preparation") |
| `update.rs` | `cantor upgrade`: self-update against GitHub Releases |
| `config.rs`, `menu.rs` | `node.toml` and the arrow-key chooser the installer and CLI use |
| `session.rs`, `jobs.rs` | compatibility re-exports for code that has not moved under `application/` and `jobs/` |

## The rules that are not obvious

**One transaction authority.** `Library` is the only thing that opens the
database. Completion, artifact indexing, song publication, and revision
allocation happen inside its existing transaction boundaries. A second
connection or a split transaction can create partial truth; do not add one.

**Never await while holding the runtime mutex.** `runtime::SharedState` is a
synchronous `Mutex`. Adapters take it, read or write, and drop it before any
`.await`. The relay module's `lock()` helper exists to make that obvious.

**The native generation driver is not `Send`, on purpose.** A cached ACE-Step
session holds a native pointer. Only a `Send` factory crosses to the
`cantor-inference` thread; that thread constructs, owns, uses, and drops exactly
one driver for its lifetime. Do not "fix" this by boxing the driver.

**Adapters translate, services decide.** `handle_application` returns an
`ApplicationOutcome { response, effects }`. The relay executes the declared
effects — wake the job worker, stop an active job, publish an event, refresh
node info — and never infers them from the response variant.

**Durable writes have an order.** Sidecars first, then the row, then the
protocol acknowledgement. `library/durable_fs.rs` owns permissions, symlink
rejection, temp files, fsync, and rename. Reuse it rather than calling
`std::fs` directly from a new call site.

**Owner isolation is explicit.** Every query is scoped by `PrincipalId`, which
rejects non-canonical (uppercase) hex at every durable boundary. The operator
queue is the one named exception, and it stays on the local socket.

**The queue's order is `jobs.priority`, and nothing else.** A new job arrives at
0, ties fall to age, and an app has no way to set it. `jobs::operator::reorder`
is a pure function that leaves strict gaps, because a tie would let age undo a
move. Reordering bumps no `revision`, since `JobView` carries no position; it
nudges apps with `node.info` instead, and they re-read `queue.position`.

**A hold is `paused` with `stop_reason='hold'`, not a state.** An older app reads
an unknown `JobState` as running. `control_job` refuses an app's resume on it,
`JobControl::Release` is the owner's way out, and the router never builds
`Hold`, `Release` or `OwnerCancel`. Writers that finish a stop keep an owner's
reason (`finish_paused`, `finish_cancelled`, recovery), because a stop already
under way may name a lesser one.

**`claim_next` must never stay stuck on a job.** It sets aside a job whose
accepted request cannot be trusted, failing it and moving on. The request row
and `request.json` may differ in one field: a caption `record_heard_caption`
filled in.

**Bulk work lets go of the mutex.** The relay needs the state mutex to drain the
event channel, and most publishers `try_send`. Holding it across a large batch
freezes the node and loses updates, so work in chunks and publish between them
(`jobs::operator::ACT_CHUNK`).

## Recipes

### Add a control command

1. Add the command to the right module under `control/commands/`
   (`pairing.rs`, `models.rs`, `backends.rs`, `generate.rs`).
2. Keep the router in `control/commands/mod.rs` short: one state guard, then
   delegate. Long workflows keep their own streaming behavior.
3. Add the CLI surface in `main.rs` and the usage text.
4. If the command mutates node state, it must go through the socket — the
   daemon owns `node.toml` and the in-memory allowlist, so a CLI that wrote the
   file directly would be ignored until restart.

### Add an application request

1. Extend `cantor-proto`, then route in `application/router.rs`.
2. Put the decision in the owning service, not the router.
3. Declare side effects in `application/outcome.rs`.
4. Persist through `Library`; add the method to the owning module under
   `library/` and keep the façade re-export in `library.rs`.

### Add a generation stage or failure rule

`generation/plan.rs` builds the plan, `generation/worker.rs` owns the inference
thread, `generation/runner.rs` drives one job, and `generation/failure.rs` owns
retry and terminal classification. Fake drivers let you test order and failure
without weights — use them; a refactor loop should never load a model.

### Publish a new engine build

Since v0.2.1 a published build never stops a node. Each installed build keeps
a record beside it (`engines/<slug>/.build.json`: family, ABI, artifact), and
`EngineStore::choose` picks, per job: the build this process already loaded,
else the manifest's build if installed, else the newest recorded one. A node
whose manifest moved on, or cannot be reached, keeps running the build it has.
`cantor backends --update` fetches the manifest's builds without loading them;
`cantor upgrade` runs it before its restart. Two builds of one family never
share a process: they would share a ggml SONAME.

A node older than v0.2.1 only runs the build the manifest names. Publishing a
new build breaks it until `cantor backends --install` and a restart.

### Publish a new model or engine family

This should need no node release. Add the model to
`relay/public/catalog/v2.json` (and `v1.json` while the older feed is supported) and its engine builds to
`relay/public/backends/v1.json`, run `npm run verify:assets` in `relay/`, and
deploy the worker. `Model::engine()` lets a model name an engine that is not
its own name, and `required_engines()` derives what to fetch from what is
installed, so `cantor pull <model>:<tag>` picks up the backend on its own.

What the engine library has to hold up, because the node checks it:

- `cantor_engine_model` must equal the catalog's `engine`, and the ABI must be
  `SUPPORTED_ABI`. Roles in `cantor_engine_load` are the catalog's role strings
  verbatim.
- `cantor_engine_stages` may skip *leading* stages — LeVo has no planning pass
  and starts at `codes` — but must be a contiguous run ending at `decode`.
  `Engine::first_stage` is where a fresh job enters, and the request JSON goes
  to that stage. See `check_stage_mask` for why a hole in the middle is refused.
- `cantor_engine_audio` returns planar stereo, `n_samples` **per channel**.
- A stage ahead of `diffuse` that finishes a request carrying an explicit
  duration must return JSON with a top-level `duration` — `enforce_duration_ceiling`
  refuses an engine that quietly grows the ask before allocating for it.

What the engine *archive* has to hold up:

- **Its ggml needs a SONAME no other family answers to.** Every family vendors
  its own ggml, and they arrive here as `libggml-base.so.0` and `libggml.so.0`
  unless the build renames them. One node process loads every family it is
  asked for and unloads none (`loaded_engines`, `engine.rs`), and glibc
  satisfies a `DT_NEEDED` from the objects already loaded *before* it consults
  `$ORIGIN`, `RUNPATH`, or anything else. So the first family loaded answers
  for the rest, and a later one silently runs on a ggml it was never built
  against. Separate directories do not help; only the name decides. Each
  family sets `OUTPUT_NAME` on the `ggml` and `ggml-base` targets
  (`libggml-base-minimax`, `-acestep`, `-levo2`).

  This is not theoretical. ACE-Step builds its ggml with `GGML_MAX_NAME=128`
  because its DiT has 67-character tensor names. Once MiniMax had loaded in
  the same process, ACE-Step read GGUFs through MiniMax's ggml, whose limit is
  the default 64, and every ACE-Step generation failed with
  `tensor name 803 is too long: 67 >= 64` — a model file that was never wrong.
  Diverging *versions* are the worse half of the hazard and fail silently:
  0.17 and 0.19 shipped simultaneously under one name.

- **`RUNPATH` must be `$ORIGIN`, and the SONAME-named file must be in the
  tarball.** ACE-Step shipped the CI runner's absolute build directory as its
  `RUNPATH`, and shipped `libggml-base.so` without the `libggml-base.so.0` that
  its own `DT_NEEDED` asks for. Both faults are invisible while some other
  family happens to have loaded a compatible ggml first, which is exactly how
  they survived to production.

- **Packaging globs break when the SONAME changes.** Every family's release
  workflow copies its core ggml libs by name. Renaming the targets without
  updating the workflow produces a tarball missing its ggml. Where the build
  drops backend plugins in the same directory as the core libs (ACE-Step), a
  bare `libggml*.so` glob is worse than a name: it sweeps `libggml-cuda.so`
  into a CPU-only archive.

The node discovers and preloads the archive's matching `libggml-base-<family>`
and `libggml-<family>` pair before checking a CUDA device. It also accepts the
older generic pair for existing archives. A missing half of a named pair is a
load error, not a reason to silently use another family's GGML.

Check a new family with `readelf -d` on the staged tarball before publishing:
every `libggml*` SONAME should carry the family name, `RUNPATH` should be
`$ORIGIN`, and every `NEEDED` should name a file that is actually present.

### Add a delivery format

`delivery/` splits repository, worker, and encoder. `DeliveryEncoder` is a real
test seam: a fake encoder proves worker order and failure behavior without
running a codec.

## Tests

```sh
cd node
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --all-features -- -D warnings
cargo test --workspace
```

`cargo test` also regenerates the committed TypeScript bindings under
`protocol/` through `ts-rs`, so an uncommitted type change shows up as a dirty
tree in CI.

For a real end-to-end check without a model:

```sh
# terminal 1
cd relay && npm run dev
# terminal 2
cd node && cargo run -p cantor -- run \
  --config-dir /tmp/cantor-smoke --relay-url ws://localhost:8787 \
  --control-socket /tmp/cantor-smoke/control.sock
# terminal 3
cargo run -p cantor -- pair --control-socket /tmp/cantor-smoke/control.sock
node scripts/protocol-client.mjs '<the printed cantor://pair URI>' \
  --identity /tmp/cantor-smoke-client.json
```

That exercises relay negotiation, descriptor verification, the Noise handshake,
encrypted carrier frames, node authentication, and a `status` round trip.

## Traps

- **An engine's raw stage number is read only through `Stage::from_raw`.**
  A second, hand-written match with a `_ =>` default once filed every ENCODE
  tile under `decode`. A number the node does not know counts as the stage it
  asked the engine to run; `Stage::EVERY` is the one list, kept complete by an
  exhaustive test.
- **Nothing may order work by the shape of a job id.** A new job's id is
  derived (a hash of the principal and the client's request id), not a clock,
  and `created_at` has one-second resolution. The scheduler breaks ties on
  insertion order (`rowid`); a list may use the id as a tiebreak only for a
  stable display order, never for fairness.

- **`--config-dir` is not the library directory.** The library lives under the
  platform data directory. Pointing `--config-dir` at a parent creates a fresh
  identity and claims an unrelated relay room; pass the exact config directory.
- **Uppercase hex principals are rejected.** That is deliberate: an ambiguous
  owner must fail early rather than reach artifact publication.
- **A superseded relay socket fails closed.** Only the currently owned socket
  may start keepalive, deliver messages, report closure, or schedule a retry.
- **Deleting a job deletes bytes, in this order.** `forget_job` removes the row
  first and the job directory second. A crash between them leaves a directory
  with no row, which `reconcile_startup` already sweeps; the reverse would leave
  a row pointing at nothing. It refuses anything but `failed` and `cancelled`,
  and refuses again if a song row shares the job's id — a completed job owns
  that song's audio under the very directory this would remove.
- **Two engine families in one process share a ggml.** See "Publish a new
  model or engine family" — identical `libggml-base.so.0` SONAMEs mean the
  first family loaded answers every later family's `DT_NEEDED`. Symptoms look
  like corrupt model files, and depend on which model ran first since the last
  daemon restart. Until every published archive carries renamed SONAMEs, the
  workaround is one engine family per daemon lifetime.
- **The generated transport module allows dead code.** Constants the node does
  not speak still belong there so a future caller reads the same value the app,
  relay, and native module already agree on.

## Review checklist

- [ ] Does an adapter decide anything it should have delegated?
- [ ] Is every new durable write inside the existing transaction boundary?
- [ ] Is the runtime mutex dropped before every `.await`?
- [ ] Are effects declared, not inferred?
- [ ] Is the new query owner-scoped?
- [ ] Does the failure path leave the database and filesystem consistent?
- [ ] Do the tests pass without loading a model?

## Portable lifecycle

`daemon-stop` is a local Unix control request only; it must
never become an application/relay request. Never replace the kernel locks with
a PID-file kill scheme. The installer records custom config paths in
`installation.toml`; existing node config and library layouts remain intact.

## CUDA runtime preparation

`cuda_runtime.rs` owns the pinned NVIDIA runtime dependency set in
`cuda12-runtime.json` (CUDA redistrib 12.8.1, x86_64 and SBSA ARM64). It reuses
`EngineStore::install_archive` for verified, serialized, atomic extraction.
Runtime artifacts have distinct digest-scoped names in the existing engine
cache and are shared by model families. Do not put driver libraries in this
cache or mutate process environment variables to resolve runtime dependencies.

Both engine installation and generation preparation call `cuda_runtime::ensure`,
including when an engine's `.complete` marker already exists. This is the
migration path for nodes upgraded from releases without managed CUDA runtimes.
`Engine::load` preloads private runtime libraries by absolute path, exposes CUDA
module load errors, and validates a CUDA registry device can initialize before
accepting `cuda12`. Backend switching validates every required engine family.
The optional `nvidia_archives_download_verify_extract_and_load` test exercises
the real NVIDIA downloads; it is ignored in normal CI because it downloads
about 940 MB. GPU validation failure modes use a compiled GGML API fixture.

## Audio prompts: capabilities, uploads, sources

A generation can start from a sound (`GenerationRequest.audio`): a song in the
library, or a committed upload. Where each piece lives:

| Path | Owns |
| --- | --- |
| `capabilities.rs` | what each installed model advertises (catalog ∩ binding ∩ loaded engine), the catalog cache, `installable`, the startup/daily probe |
| `catalog.rs` `AudioBinding` | an engine's own field names for audio (source, reference, cover stops, extend region). Data, never sent to an app |
| `library/uploads.rs` | the uploads table (migration 6), resumable receive, commit (hash + one decode), pin on admission, release on forget, sweep |
| `application/uploads.rs` | `upload.open` / `upload.chunk` / `upload.commit` |
| `application/jobs.rs` `invalid_audio` | admission against what is advertised and what the principal owns |
| `audio/` | decode (symphonia), tile, prepare `source.wav`, map an act to engine fields, put an extension's source back after decode |

Rules:

- **A capability is advertised only when three things agree**: the catalog
  declares it, the binding can express it, and the loaded engine exports it
  (`cantor_engine_capabilities`). An engine is never loaded to build
  `NodeInfo`; `engine::loaded_capabilities` reads engines already loaded.
- **The node never names an engine field.** Everything engine-specific comes
  from the catalog's `audio` binding; retuning `closeness` is a catalog edit.
- **An audio job enters at `encode`** (`GenerationPlan.entry`), or at
  `diffuse` on an engine without the ENCODE bit, and sends no `duration`: the
  source decides it. `Stage::Encode` is a side entrance, not part of
  `Stage::ALL` (the contiguous run `check_stage_mask` validates); its next stage
  is `diffuse`, its checkpoint holds the source's latents, and it counts tiles.
  A capability's arc comes from the engine (`encode, diffuse, decode`), so the
  catalog declares no `stages` for audio capabilities.
- **A request's `title` names its song** (`library/songs.rs`); without one
  the song is named from its caption, as before.
- **Acts are declared beside capabilities.** A catalog
  variant's `acts` (copied into the install marker with `capabilities`) say
  what a person can do with a sound: an id, the capability it `needs`, its
  sources and its typed inputs (`prompt`, `words`, `voice`, `follow`,
  `added_length`, `tile`). Weights whose entry declares none get
  `capabilities::builtin_acts` (version, longer, hum). `advertised_acts`
  keeps an act only while its `needs` is advertised, and drops `voice`
  without `timbre`; `NodeInfo` sends the result as `ModelView.acts`. A
  request naming `audio.act_id` must name an advertised act for the
  capability it asks for (`application/jobs.rs`, `settle_act`), and an empty
  caption becomes the source song's recipe caption (`from_source`) or the
  act's `prompt.default` when the prompt is optional,
  before admission, so the stored recipe says what was sent. A new act made
  of known inputs is a catalog edit; a new input kind is code here (its
  `AudioPrompt` fields) and in the app (its row). `Acts` parses leniently:
  an act this build cannot fill is dropped, never half-offered.
- **LISTEN (`Stage::Listen`, bit 6) describes an upload for an empty
  prompt.** A job listens after `encode` exactly when it is an
  audio act whose caption is still empty (`runner::listens`); when LISTEN
  finishes, `record_heard` writes `cantor_engine_heard`'s caption into the
  job's request, so a resumed job never listens twice and the recipe says
  what the model was told. Which stage follows which is
  `checkpoints::next_stage(stage, listens)`; a stored checkpoint is checked
  against `may_follow`, every path any job takes. A version's prompt is
  advertised `heard` only where the loaded engine runs LISTEN
  (`capabilities::with_hearing`); admission accepts an upload's empty
  prompt only then. `Engine::supported_stages` reads `Stage::EVERY`.
- **An upload a job uses is pinned in the admission transaction**
  (`pin_for_job`); one nobody uses expires a day after it was last touched.
- `derived_from` is read from the job's `request_json` with `json_extract`; a
  song's id is its job's.

A job's plan is chosen in `application/submission.rs` at admission: an audio
act uses its advertised capability arc (or `diffuse, decode` before one is
known), and text uses the model's declared stages or `plan, codes, diffuse,
decode`. `Library::submit` persists it in `jobs.plan_json` (migration 8). When
`generation/runner.rs` starts a job (not when it resumes one) and has selected
the engine and entry stage, it records the actual arc and emits `JobUpdated`
if it differs; the plan then never changes, so a job resumed on an upgraded
engine keeps the stages it really ran. Plans and live progress share `checkpoints::stage_unit`. A resumed
claim keeps the stage recorded by its active checkpoint while clearing progress
counts; a claim without a checkpoint clears the stage.
