# Notifications

ArrowLoop can tell you when a run fails, through chat, push or email. You can add as many channels as you like.

## Add a channel {#add}

1. Open **Settings > Notifications** and click **Add a channel**.
2. Pick the service.
3. Fill in the fields, see the table below.
4. Choose under **Send a message** when it reports.
5. Click **Save**, then **Send a test** on the channel's row.

![The Notifications page with three channels, each saying when it sends.](../assets/screenshots/notifications.webp)

If the test fails, the reason stands on the row.

Example: ntfy on your phone. Think up a topic nobody guesses, subscribe to it in the ntfy app and enter `https://ntfy.sh/my-arrowloop-7k2q` as the **Address**.

![The form of an ntfy channel with its switch, its name, when it sends and the address.](../assets/screenshots/notification-form.webp)

## Which channel needs what {#channels}

| Channel | What you enter |
|---|---|
| **Discord**, **Slack** | The webhook address of the channel. |
| **ntfy** | The address of the topic. A token only if the topic asks for one. |
| **Gotify** | The address of your server and an app token. |
| **Matrix** | The home server, the room and an access token. The account has to be in the room. |
| **Apprise** | The address of an Apprise API server you run. |
| **Shoutrrr** | One address per service, such as `telegram://token@telegram?chats=@channel`. It reaches Telegram, Pushover, Teams and over twenty more, without a server. |
| **Healthchecks.io** | The address of a check. See below. |
| **Email** | Mail server, port, encryption, login, sender and recipients. |
| **Webhook** | Any address, with the method, headers and body you set. |

Unraid's own notifications are not in the list, because a container cannot send them. ntfy, Shoutrrr or Apprise reach the same phone.

## What is reported when {#when}

| **Send a message** | You hear about |
|---|---|
| **Never** | Nothing. The channel keeps its settings. |
| **When a run fails** | Failed runs and jobs a [brake](../safety.md#brakes) holds. |
| **After every run** | Every run, good or bad. |

Two switches on the **Anomalies** card under **Settings > Safety net** change that for all channels:

- **Report a held job** is on. Switch it off and a held job is only shown in ArrowLoop.
- **Report notes too** is off. Switch it on to hear about jobs that keep failing, are overdue or did something unusual.

## Notice when nothing runs at all {#healthchecks}

If the server is off, it cannot send a message. A Healthchecks.io check notices, because the ping it waits for never comes.

1. Create a check there with the same schedule as your job.
2. Add the channel **Healthchecks.io** and enter the ping address under **Check for every job**.
3. For a check of its own, pick the job under **A check of its own** and enter another address.

A held job counts as failed. If you rename a job, enter its own check again.

## Pause or remove a channel {#pause}

Click **Edit** and switch off **Send here**. The channel stays, but sends nothing. **Remove** deletes it.

The phone app does not use these channels. It reports its runs as Android notifications.

In the job file: `"notify": {"channels": [...]}`. See [Job file](../reference/job-file.md).
