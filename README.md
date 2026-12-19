# dsh-colab — shared folders and rooms for DeepSeek Harness

Share one directory the way a Google Doc is shared: send a link, the other person writes a
request, your DSH agent does the work inside that directory, and every answered request leaves a
git commit behind.

Two ways to let people in, one protocol:

| Mode | The other side needs | What they get |
|---|---|---|
| **Guest link** | a browser | a page to send requests; answers and commit badges come back |
| **Room** | DSH ≥ 0.2.2 + this plugin | a local copy of the directory (snapshot) plus the same request channel |

The plugin runs its **own HTTP listener** (default `0.0.0.0:4311`), so sharing never requires
re-binding the DSH UI (`dsh web --host`) or restarting it. The DSH interface stays on loopback.

## Surfaces

| Address | Who | Purpose |
|---|---|---|
| `http://127.0.0.1:4311/admin` | this machine only | create shares, hand out links, mint invites, git history / revert |
| `http://127.0.0.1:4311/join` | this machine only | join someone else's share (participant side) |
| `http://<LAN IP>:4311/colab/p/<shareId>?k=<token>` | anyone with the link | guest page |
| `http://<LAN IP>:4311/colab/x/<shareId>?k=<token>` | same | guest API |
| `http://<LAN IP>:4311/room/*` | invite / member tokens | room protocol |
| Web GUI pill “共享文件夹 / Share folder” | owner | same share controls inside DSH |

`/admin` and `/joined` are loopback-only; the port being open does not expose them.

## Guest flow

1. Admin page (or the GUI pill) → pick a directory → **创建链接**.
2. Send the guest link. They open it and chat. The plugin queues each message, drives one shared
   Session for that folder (title `Colab · <name>`), records the answer, and commits file changes
   under the speaker's name.
3. The guest page is the room chat: everyone's messages, the agent's replies, and `sha · files · +/−`.

## Room flow (both sides have DSH)

1. Admin page → **生成邀请** on a share. The invite is a compact string carrying the host origin,
   room id, and secret.
2. The other person installs this plugin in their profile, opens `http://127.0.0.1:4311/join`,
   pastes the invite, picks a local directory and a name, and joins. The host writes a member token
   (SHA-256 stored) and the plugin downloads the snapshot into the local directory.
3. The join page is the same chat room. Messages stay in one Session, so the agent keeps the context.
4. Their local copy is a real working tree: their own DSH agent can work in it. Pushing those edits
   back (ChangeSet → review → `git apply`) is **stage 3**, not implemented yet.

Snapshot contents: regular files, excluding `.git`, `node_modules`, `.venv`, `dist`,
`build`, `.next`, caches and `.dsh-*`. Symlinks are not followed. The file route serves only
paths that pass those same rules. Bounds: 5,000 files, 200 MB total, 20 MB per file (configurable).
Joining writes into an empty local directory and refuses redirects and oversized responses.
A later sync deletes files this plugin wrote that the host no longer lists.

## Version policy

`engines.dsh: ">=0.2.2-rc.1 <0.4.0"`. The plugin does not pin one release:

- it probes `sessionController` at runtime (`create`, `prompt`, `wait`, `state`, `events`, `rename`);
- without `wait` it polls `state` + one `events` page per turn;
- without `create` or `prompt` it does not drive the request: guests each need their own Session, and an older host cannot open one;
- without `rename` it keeps the generated title;
- the room protocol is versioned independently (`colab-room/1`), so the two machines do not need the
  same DSH build — only the same plugin.

Tested on DSH 0.2.3-alpha.4 (all capabilities present). Other 0.2.x releases run in the probed,
possibly degraded mode rather than failing to load.

## Version control

- A shared folder that is not a repository yet is initialized as one. Heavy trees and common
  secret names (`.env`, keys) are listed in `.git/info/exclude`, never in your `.gitignore`, and
  the current files are committed once as `colab: initial snapshot` by DSH Colab.
- After a request, a commit is created only when the worktree was clean before the turn, so
  uncommitted owner files stay uncommitted. The commit is `git add -A && git commit` with hooks
  left on, message `colab(<guest>): <first 60 characters>`, author and committer set to the guest
  (`colab+<id>@dsh.local`). Nothing is committed when the turn changed no file. If the folder was
  already dirty, the answer still comes back and the owner sees why there is no commit.
- One Session is shared by the room, so the next message can refer to what was already said.
- **回退** creates a `git revert` commit; history is never rewritten.

## Security

- Owner routes on the DSH server (`/colab/status`, `/colab/share`, and the rest) use the WebServer's own authentication.
- `/admin`, `/join`, and their APIs accept a loopback connection whose Host header is also
  loopback. The APIs also require a per-process header that only those local pages embed.
- Guest/room routes are token-gated; **anyone with the link is that guest**. Stop the share to revoke
  every link; member tokens die with the share. The invite is pasted into the participant's own
  `http://127.0.0.1:4311/join`; it is not a link on the host.
- A request runs with the agent's own tool permissions — in this profile, full access. Share only
  with people you would let run commands as you.
- The listener binds `0.0.0.0` by default so LAN/Tailscale peers can reach it. Set
  `listen.host: "127.0.0.1"` to keep it local, or `publicUrl` when a reverse proxy fronts it.

## Config

| Field | Default | Meaning |
|---|---|---|
| `stateFile` | `$DSH_HOME/colab/state.json` | shares, guest tokens, members, request history |
| `git` | `true` | initialize and commit the shared directory |
| `listen.enabled` | `true` | start the plugin's own listener |
| `listen.host` | `0.0.0.0` | bind address (`127.0.0.1` for local-only) |
| `listen.port` | `4311` | port |
| `publicUrl` | unset | origin to advertise when a proxy fronts the listener |
| `turnTimeoutMs` | `120000` | one wait slice |
| `requestDeadlineMs` | `1800000` | whole-request budget |
| `maxRequestChars` | `4000` | longest request |
| `room.maxFiles` / `room.maxTotalBytes` / `room.maxFileBytes` | 5000 / 200 MB / 20 MB | snapshot bounds |

## Routes

| Route | Auth | Purpose |
|---|---|---|
| `GET /health` | none | protocol probe |
| `GET /admin`, `/admin/api/*` | loopback | owner page and API |
| `GET /join`, `/joined/api/*` | loopback | participant page and API |
| `GET /colab/p/<id>` | guest token | guest page |
| `POST /colab/x/<id>` | guest token | `{ op: 'state' \| 'submit' }` |
| `POST /room/join` | invite secret | admit a member, return token + manifest |
| `GET /room/manifest` | member token | current manifest |
| `GET /room/file?path=&offset=` | member token | chunked file bytes |
| `GET /room/state` | member token | that member's requests |
| `POST /room/request` | member token | queue a request for the host agent |

## Limits

- One request per guest at a time, one turn at a time per share.
- A turn that needs an owner decision marks the request `owner input needed`.
- Guest pages poll; answers appear when the turn settles.
- Revoking a single guest link is not implemented — recreate the share.
- Room edits are one-way (host → participant) until stage 3 adds ChangeSets and review.

## Implementation

- `index.js` — runtime, routes, listener, room protocol, session driving, git.
- `protocol.js` — invite encoding, manifest walk, safe paths, chunk reads.
- `page.js` / `join.js` / `admin.js` — self-contained pages, no external assets.
- `client.js` — the DSH GUI pill/panel (convenience; the served pages are authoritative).
