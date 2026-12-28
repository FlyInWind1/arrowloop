# Other programs

A script or a file manager can add jobs, and a dashboard can show how your jobs are doing.

## Let another program add jobs {#jobs}

Another program such as [CannonCommander](https://github.com/junkerderprovinz/cannoncommander) can add jobs when ArrowLoop runs as a container or as the [single program](../installing.md#binary). It does not work with the desktop app.

1. Make a long random token, for example with `openssl rand -hex 32`.
2. Give it to ArrowLoop as the environment variable `ARROWLOOP_API_TOKEN` and restart:
    - Compose: the line `ARROWLOOP_API_TOKEN: "your-token"` under `environment:`, then `docker compose up -d`
    - Unraid: the field in the advanced view of the template
    - Single program: `export ARROWLOOP_API_TOKEN=your-token` in the terminal first
3. Enter the same token in the other program.

A script sends the token in the header `X-ArrowLoop-Token`. The examples here are for a terminal on Linux or macOS. Store the token first with `TOKEN=your-token` and replace `nas.local` with the address of your ArrowLoop:

```bash
curl -X POST http://nas.local:8422/api/jobs \
  -H 'Content-Type: application/json' \
  -H "X-ArrowLoop-Token: $TOKEN" \
  -d '{"name":"Music to backup","left":"/data/Music","right":"/data/Backup/Music","direction":"leftToRight","schedule":"0 3 * * *"}'
```

The job takes the same [fields](job-file.md#fields) as in the job file. Safety brakes are off unless you send them. ArrowLoop drops `before`, `after`, `then` and `state`.

Each side is a folder or a target you saved in ArrowLoop. With this token, ArrowLoop refuses its own settings folder, and a server whose login details are written straight into the side.

| Answer | Meaning |
|---|---|
| `201` | The job is saved. |
| `400` | The job has a mistake. The answer says which. |
| `401` | The token is wrong, or it does not open this address. |
| `409` | A job with this name exists. It stays as it is. |

!!! warning
    This token can only read the job list and add jobs. A job it adds can still delete files, for example with `"mode": "mirror"`. Keep it as safe as a password.

## Create an API token {#token}

For everything else, create a token in ArrowLoop.

1. Open **Settings > Security** and go to **API tokens**.
2. Click **Create a token** and give it a name.
3. Pick the **Rights**: **Status and log** for a dashboard, **Everything** for the whole API.
4. Pick how long it is **Valid for** and click **Create**.
5. Copy the token. ArrowLoop shows it only once.

Send it as `Authorization: Bearer <token>`. **Revoke** ends it.

## Show the status on a dashboard {#status}

Homepage, Homarr and similar dashboards can read two addresses. Add them to that of your ArrowLoop, as in the example below the table:

| Address | What it gives |
|---|---|
| `/api/fortress/v1/status` | Jobs that need you, runs in progress and the next runs |
| `/api/fortress/v1/log` | One entry per run, oldest first |

```bash
curl -H "Authorization: Bearer $TOKEN" http://nas.local:8422/api/fortress/v1/status
```

You need the header only when ArrowLoop has a password. `TOKEN` then holds an [API token](#token) and not the `ARROWLOOP_API_TOKEN` from above.

The log comes in pages of 50 entries, or up to 200 with `?limit=200`. At the end, `next` holds a value such as `120.4`. `?after=120.4` gets the entries after it. `?lang=de` sets the language.

## Change the speed limit from a script {#speed}

You need a token for **Everything**. The first number is the upload, the second the download. `1M` is one megabyte per second, `512k` half of that. The limit holds until ArrowLoop restarts, you change it in the settings, or a timetable there switches to its next step:

```bash
curl -X POST http://nas.local:8422/api/bwlimit \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"rate":"1M:512k"}'
```
