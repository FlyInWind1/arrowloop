# Other programs

A script or a file manager can add jobs, and a dashboard can show how your jobs are doing. Each signs in with a token.

## Let another program add jobs {#jobs}

This works in the container and with the `arrowloop` command, for example for [CannonCommander](https://github.com/junkerderprovinz/cannoncommander).

1. Make a long random token, for example with `openssl rand -hex 32`.
2. Set it as the variable `ARROWLOOP_API_TOKEN` and restart ArrowLoop.
3. Enter the same token in the other program.

A script sends the token in the header `X-ArrowLoop-Token`. In the examples on this page it is in the variable `TOKEN`:

```bash
curl -X POST http://nas.local:8422/api/jobs \
  -H 'Content-Type: application/json' \
  -H "X-ArrowLoop-Token: $TOKEN" \
  -d '{"name":"Music to backup","left":"/data/Music","right":"/data/Backup/Music","direction":"leftToRight","schedule":"0 3 * * *"}'
```

The job takes the same [fields](job-file.md#fields) as in the job file. You can leave out `state`. Safety brakes are off unless you send them, and `before` and `after` are dropped.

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

Homepage, Homarr and similar dashboards read two addresses:

| Address | What it gives |
|---|---|
| `/api/fortress/v1/status` | Jobs that need you, runs in progress and the next runs |
| `/api/fortress/v1/log` | One entry per run, oldest first |

```bash
curl -H "Authorization: Bearer $TOKEN" http://nas.local:8422/api/fortress/v1/status
```

Without a password in ArrowLoop, both addresses need no token. The log comes in pages with `?after=CURSOR&limit=50`, and `?lang=de` sets the language.

## Change the speed limit from a script {#speed}

With a token for **Everything**, this sets upload and download until ArrowLoop restarts or you change the limit in the settings:

```bash
curl -X POST http://nas.local:8422/api/bwlimit \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"rate":"1M:512k"}'
```
