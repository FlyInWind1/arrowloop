# Security

Decide who can open ArrowLoop, and whether what it keeps is encrypted.

!!! warning "What no password means"
    A password is optional, and ArrowLoop works the same without one. Without it, everyone who reaches its address can start a job that deletes files, empty the trash, download your settings and read your pairing words. That is fine in a network where you trust everybody.

## Set a password {#password}

1. Open **Settings > Security**.
2. On the **Sign-in** card, click **Set a password**.
3. Type it twice and click **Save password**.

Any length works, and 12 characters or more is safer. ArrowLoop asks for it from then on. You stay signed in for 30 days at most. If you do not visit for 7 days, the sign-in ends earlier.

![The Sign-in card before the first password: Set a password, two-factor authentication and passkeys.](../assets/screenshots/security.webp)

**Change** ends every other session. **Remove password** opens ArrowLoop to everyone again and takes two-factor authentication, passkeys and API tokens with it.

To keep the encryption but skip the sign-in, switch off **Require sign-in**. Everyone in your network can then open ArrowLoop.

The desktop and phone apps have no sign-in. A password there only encrypts what the app keeps.

## Forgot the password {#forgot}

1. Click **Forgot password?** on the sign-in page.
2. Enter one of your [recovery codes](#codes) and a new password.

If you have no recovery code, read the code in the container log. On Unraid, click the container and pick **Logs**. Elsewhere run `docker logs arrowloop`. That code works for ten minutes.

The reset ends every session and removes two-factor authentication, passkeys and API tokens. Your other recovery codes keep working, unless you used the code from the log, which ends them all. Everyone who can read the log can reset the password. If that worries you, set the password [in the container's settings](../installing/docker.md#password). There is then no **Forgot password?**.

??? note "The log is out of reach too"
    Stop the container, delete `signin.json` and `security.json` in `/config` and start it again. ArrowLoop then opens without a password. Your jobs and targets are still there, because `key.json` opens them. Leave that file where it is, and set a new password right away.

## Encryption {#encryption}

While a password is set, ArrowLoop encrypts its jobs, targets, settings and history, and its backups. [Shared lists from text files](../jobs/files.md#shared-lists) stay readable, so other programs can use them too. Your synced files stay as they are. To encrypt those, see [Encrypted targets](../storage/layers.md#encryption).

Scheduled jobs start after a restart without anyone signing in. If you move to a new machine with the settings folder (`/config` in a container), ArrowLoop asks there once for the password or a [recovery code](#codes).

The key is in that folder too. If the card says **The key is not protected**, ArrowLoop cannot lock it on this device. Someone who copies the folder can then read what ArrowLoop keeps there despite the password. So keep copies of it only where nobody else can get at them.

## Recovery codes {#codes}

Click **Create codes** on the **Encryption** card and keep the five codes somewhere safe, in your password manager for example. You see them only once.

Each code works once. Enter it

- on the sign-in page if you forgot the password,
- instead of the six digits if the phone with your authenticator app is missing,
- when ArrowLoop asks for the password on a new machine,
- in the desktop or phone app as the current password, to set a new one,
- to open a [backup file](backup.md).

A code opens the backups made after you created it and before you used it. Those older backups stay open to it even once it is used up.

**Make new ones** ends all codes you had before.

## Two-factor authentication {#two-factor}

1. Click **Set up two-factor authentication**.
2. Scan the QR code with an authenticator app, enter the six digits and click **Turn on**.
3. If you have no [recovery codes](#codes) yet, ArrowLoop shows you five. Keep them somewhere safe. One of them signs you in if the phone is gone.

## Passkeys {#passkeys}

A passkey signs you in with your fingerprint, your face or a PIN. It needs an https address with a trusted certificate, which a [reverse proxy](#proxy) gives you.

1. In the container's settings, enter that address, such as `https://arrowloop.example.com`, as the [variable](../installing/docker.md#variables) `ARROWLOOP_PUBLIC_URL` and restart it.
2. Open ArrowLoop there and click **Add a passkey**.

## Tokens for scripts and dashboards {#tokens}

Under **API tokens**, click **Create a token**. **Status and log** is enough for a dashboard, **Everything** opens the whole API. A token is shown once and lasts 90 days unless you pick another time.

## Open it under a name of your own {#names}

Without a sign-in, ArrowLoop opens at its IP address and under home names such as `nas`, `nas.local` or `nas.lan`. Any other name has to be allowed once, which keeps strange websites out.

1. Open ArrowLoop at its IP address, such as `http://192.168.1.10:8422`.
2. Under **Settings > Security**, enter the name under **Allowed names**, such as `files.example.com`.
3. Click **Allow**.

If you only reach it through a proxy, run `docker exec arrowloop arrowloop allow-host files.example.com`. If the proxy runs on the same computer as ArrowLoop, you need the command for a name from your home network too, such as `docker exec arrowloop arrowloop allow-host nas.local`. With a sign-in, every name works.

## Reach it from outside {#proxy}

[Paired devices](../devices/pairing.md) find each other without an open port. If you want the interface itself on the internet:

- Set a password and put a reverse proxy in front. This program takes requests from the internet encrypted over https and passes them on to ArrowLoop. Plain http sends your sign-in unencrypted.
- Enter the proxy's address as the [variable](../installing/docker.md#variables) `ARROWLOOP_TRUSTED_PROXIES`. Wrong passwords then slow down the person guessing instead of everyone.
- Let the proxy pass on the name, in nginx with `proxy_set_header Host $host;`.

!!! warning
    List only the proxy's own address, not a range such as `172.17.0.0/16`. Everyone in that range could pretend to be somebody else.
