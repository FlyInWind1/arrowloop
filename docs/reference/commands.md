# Commands before and after a run

A job can run a command before it starts and another one when it is done. Use this to save a database to a file first, stop a service or mount a drive.

## Add a command {#add}

Commands can only be written in the [job file](job-file.md#edit). The interface shows them on the job's **When** tab and keeps them as they are.

1. Stop ArrowLoop and open `arrowloop.json`. With a password set, the file is encrypted: get the [readable copy](job-file.md#readable) before you stop it.
2. Add `before`, `after` or both to the job:

    ```json
    {
      "name": "Database",
      "left": "/srv/dump",
      "right": "nas:backup/dump",
      "state": "state/database.db",
      "before": "pg_dump -U app app > /srv/dump/app.sql",
      "after": "/usr/local/bin/report.sh"
    }
    ```

3. Start ArrowLoop.

In the example, `before` saves a PostgreSQL database into the folder the job copies.

!!! warning
    A command runs with all the rights ArrowLoop has. Let nobody else write to `arrowloop.json`.

## What happens when {#when}

| | `before` | `after` |
|---|---|---|
| Runs | before the two sides are compared | after every run, good or bad |
| If it fails | the run does not start | the run counts as failed |
| Time limit | 15 minutes | 15 minutes |

The run shows the last lines a failed command printed. Commands run through `sh -c`, or `cmd /C` on Windows. In a container they run inside the container. There you only have the basic tools of Debian, so no `pg_dump` and no `docker`. The example above is for ArrowLoop as a single program on the server.

On Windows, a command with several lines follows the rules of a `.cmd` file, so a `for` variable is written `%%i`. In the job file, write every `\` twice, as in `D:\\Tools\\done.cmd`.

## What a command knows {#variables}

ArrowLoop hands the command details of the run in variables. Write `$ARROWLOOP_JOB`, or `%ARROWLOOP_JOB%` on Windows, where the job's name should go.

| Variable | What it holds |
|---|---|
| `ARROWLOOP_JOB` | The job's name |
| `ARROWLOOP_LEFT`, `ARROWLOOP_RIGHT` | The two sides |
| `ARROWLOOP_RESULT` | `ok`, `failed` or `stopped` |
| `ARROWLOOP_ERROR` | Why the run failed |
| `ARROWLOOP_COPIED`, `ARROWLOOP_MOVED`, `ARROWLOOP_DELETED` | Number of files |
| `ARROWLOOP_CONFLICTS`, `ARROWLOOP_SKIPPED` | Conflicts, and files left for later |

`before` knows only `ARROWLOOP_JOB`, `ARROWLOOP_LEFT` and `ARROWLOOP_RIGHT`.

On Windows, put quotes around a folder, as in `"%ARROWLOOP_LEFT%"`. Without them, a folder with `&` in its name stops the command, and so does one with `)` inside a block such as `if ... ( ... )`. In the job's name and the reason, characters such as `&`, `|` and `%` arrive as `_`. Round brackets in the reason arrive as square ones.

## Keep in mind {#limits}

- A job you duplicate in the interface starts without commands.
- Importing a settings backup keeps the commands of jobs that are already on this machine and drops all others.
- A backup that another app keeps brings its commands back if this ArrowLoop made it. From any other backup they stay out, and a job that had some comes back paused.
