# Docker, Unraid and NAS

The container runs around the clock on a server or a NAS, and you open it in a browser.

## Docker Compose {#compose}

1. Create a folder for ArrowLoop and save this in it as `compose.yaml`:

    ```yaml
    services:
      arrowloop:
        image: junkerderprovinz/arrowloop:latest
        container_name: arrowloop
        restart: unless-stopped
        ports:
          - "8422:8422"
        volumes:
          - ./appdata:/config
          - /srv/files:/data
        environment:
          TZ: Europe/Berlin
    ```

2. Replace `/srv/files` with the folder that holds your files, and `TZ` with your time zone.
3. Open a terminal on the server, go to the folder with the `compose.yaml` and enter `docker compose up -d`. This starts the container.
4. Open `http://192.168.1.10:8422` with the address of your server.

In ArrowLoop your files are under `/data`, so `/srv/files/Photos` is `/data/Photos`. Don't mount the folder read-only, or every job that writes to it fails.

!!! warning "Keep /config"
    It holds your jobs and the record of how both folders looked after the last sync. Without that record, a job treats every file as new and copies far more than it needs to.

??? note "The same with docker run"
    ```bash
    docker run -d --name arrowloop --restart unless-stopped -p 8422:8422 \
      -v /srv/arrowloop:/config \
      -v /srv/files:/data \
      -e TZ=Europe/Berlin \
      junkerderprovinz/arrowloop:latest
    ```

## Unraid {#unraid}

1. Open the **Apps** tab and search for ArrowLoop.
2. Install it. The template puts the settings in `/mnt/user/appdata/arrowloop` and gives ArrowLoop your shares under `/data`.
3. Open the WebUI from the Docker tab.

It is also listed in [Community Applications](https://ca.unraid.net/apps/arrowloop-04rvnbl1yv3wn1) on the web.

## TrueNAS {#truenas}

Open **Apps**, then **Discover Apps**, search for ArrowLoop and install it. It is in the [TrueNAS app catalog](https://apps.truenas.com/catalog/arrowloop_community/).

## Other systems {#others}

| System | How |
|---|---|
| Synology (DSM 7.2 or newer) | Container Manager, **Project > Create**, upload the [compose file](https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/compose.yaml). Before that, open it in a text editor, put your own folders left of the colon under `volumes:`, such as `/volume1/Photos`, and create the missing ones in File Station. |
| QNAP | Container Station, **Applications > Create**, paste the compose file. Point the folders at a share, such as `/share/Container/arrowloop`. |
| UGREEN | Docker app, **Project > Create**, paste the compose file. |
| MOS | [MOS Hub](https://mos-official.net/apps.html?search=ArrowLoop) |
| ZimaOS and CasaOS | [Add the community store](https://github.com/junkerderprovinz/zimaos-apps#install) |
| umbrelOS | [Add the community app store](https://github.com/junkerderprovinz/umbrel-apps#install) |
| Proxmox VE | One of the [Proxmox scripts](https://github.com/junkerderprovinz/proxmox-apps) |

## Permissions of copied files {#permissions}

The container runs as root and lets everyone change the files it copies, as Unraid shares expect. To make the copies read-only for everyone but root, set `ARROWLOOP_UMASK` to `"022"`.

## Set the password from outside {#password}

Most people [set the password in the interface](../settings/security.md#password). To set it in the container's settings instead:

1. Start the container once, then make a hash of your password:

    ```bash
    docker exec -it arrowloop arrowloop hash-password -config /config/arrowloop.json
    ```

2. The command prints the hash. In the `compose.yaml`, add the line `ARROWLOOP_PASSWORD_HASH: "your hash"` under `environment:` and write every `$` in it as `$$`. With `docker run`, add `-e ARROWLOOP_PASSWORD_HASH='your hash'` to the other options, in single quotes. On Unraid, paste the hash as it is into the field **Password hash** of the template.
3. Recreate the container. With Compose, enter `docker compose up -d` again in the same folder.
4. Sign in once. ArrowLoop encrypts its settings from then on.

This password replaces one you set in the interface. It can't be changed there, and **Forgot password?** is gone. A new hash signs out every browser. Sign in once with the new password after that, because until then new backups still open with the old one.

The hash fits only the installation that made it.

## Environment variables {#variables}

All of them are optional.

| Variable | What it does |
|---|---|
| `TZ` | Time zone for schedules. The image uses `Europe/Berlin`. |
| `ARROWLOOP_ADDR` | Address and port inside the container, `0.0.0.0:8422`. |
| `ARROWLOOP_UMASK` | Permissions of copied files, `000` unless you change it. |
| `UMASK` | The same, for platforms that set it for every app. `ARROWLOOP_UMASK` wins. |
| `ARROWLOOP_PASSWORD_HASH` | The [password](#password) as a hash. |
| `ARROWLOOP_PUBLIC_URL` | Your https address, such as `https://arrowloop.example.com`. [Passkeys](../settings/security.md#passkeys) and sign-in services need it. |
| `ARROWLOOP_TRUSTED_PROXIES` | Addresses of your [reverse proxies](../settings/security.md#proxy), separated by commas. |
| `ARROWLOOP_API_TOKEN` | A long random token that lets [another program](../reference/other-programs.md) read the job list and add jobs. |
| `HOST_HOSTNAME` | The name paired devices see. Unraid sets it by itself. |
| `HOST_OS` | The system paired devices see, such as `Unraid`. |
| `RCLONE_CONFIG` | Path of an `rclone.conf` to use in place of the one in `/config`. |
| `RCLONE_CONFIG_PASS` | Password of an `rclone.conf` you locked yourself. |
