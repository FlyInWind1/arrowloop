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
| **Discord**, **Slack** | The webhook address of the channel. You create it in Discord or Slack, and what is sent there appears in the channel. |
| **ntfy** | The address of the topic. A token only if the topic asks for one. |
| **Gotify** | The address of your server and an app token. |
| **Matrix** | The home server, the room and an access token. The account has to be in the room. |
| **Apprise** | The address of an Apprise API server you run. |
| **Shoutrrr** | One address per service, such as `telegram://token@telegram?chats=@channel`. It reaches Telegram, Pushover, Teams and over twenty more, without a server. The [Shoutrrr documentation](https://shoutrrr.nickfedor.com/) shows the address for each service. |
| **Healthchecks.io** | The address of a check. See below. |
| **Email** | Mail server, port, encryption, login, sender and recipients. |
| **Webhook** | Any address, with the method, headers and body you set. |

Unraid's own notifications are not in the list, because a container cannot send them. ntfy, Shoutrrr or Apprise reach the same phone.

## What is reported when {#when}

| **Send a message** | You hear about |
|---|---|
| **Never** | Nothing. The channel keeps its settings. |
| **When a run fails** | Failed runs and jobs a [brake](../safety.md#brakes) stopped for safety, for example because too much would be deleted. |
| **After every run** | Every run, good or bad. |

Two switches on the **Anomalies** card under **Settings > Safety net** change that for all channels:

- **Report a held job** is on. Switch it off and a held job is only shown in ArrowLoop.
- **Report notes too** is off. Switch it on to hear about jobs that keep failing, are overdue or did something unusual.

Damaged files that the [monthly check](../safety.md#monthly-check) finds are always reported, on every channel that is not set to **Never**.

## Notice when nothing runs at all {#healthchecks}

If the server is off, it cannot send a message. The service Healthchecks.io notices anyway. It expects a short sign of life for each run, a ping, and warns you when it does not come.

1. Create a monitor there, called a check. Give it the schedule of your job, or with several jobs the schedule of the one that runs most often.
2. Add the channel **Healthchecks.io** and enter the ping address under **Check for every job**. Under **Send a message**, anything but **Never** will do: the ping goes out at every run.
3. If a job should have a check of its own, pick the job under **A check of its own** and enter the address of its check.

A held job counts as failed.

## Pause or remove a channel {#pause}

Click **Edit** and switch off **Send here**. The channel stays, but sends nothing. **Remove** deletes it.

The phone app does not use these channels. It reports its runs as Android notifications.

Only if you write jobs [as a file](../reference/job-file.md): `"notify": {"channels": [...]}`
