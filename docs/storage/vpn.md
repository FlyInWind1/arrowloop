# VPN and Tor

A job can reach its target through a VPN while the rest of the machine keeps its normal connection. You install nothing for it.

## Set up a VPN {#set-up}

1. Open **Settings > Integrations** and click **Set up a VPN**.
2. Pick your provider, or **WireGuard** for your own server, such as the router at home.
3. Enter what the form asks for. Most providers give you a `.conf` file: choose it or paste its text. At home, your router creates it when you add a device under WireGuard or VPN in its settings. Others want an account number, a token or your login.
4. Click **Save**, then **Test**. The test connects once and shows the address your traffic leaves from.

![The window for choosing a VPN, with a tile for each provider.](../assets/screenshots/vpn.webp)

## Send a job through it {#job}

1. Open the job's **Edit** window and go to **Transfer**.
2. Find the **Network** group and pick the VPN you set up in the **VPN** field.
3. Click **Save**.

The field shows up once one side of the job is a target.

Example: the job `Photos to NAS` uses your home WireGuard. On the road it reaches `192.168.1.10` as if you were at home.

The VPN is only up while such a job runs. The rest of the time its row under **Settings > Integrations** says "Off until a job needs it", and that is fine. If it does not connect within 45 seconds, the run fails and nothing is sent over your own connection.

Only if you write jobs [as a file](../reference/job-file.md#fields): `"vpn": "custom"`

## What can go through a VPN {#support}

| Target | Through the VPN |
|---|---|
| SFTP, FTP, SMB, WebDAV, Nextcloud, S3 | Yes |
| Google Drive, OneDrive, Dropbox, pCloud, Box, B2 and most other clouds | Yes |
| Azure, MEGA, Proton Drive, iCloud Drive, Storj, Swift, HDFS, 1Fichier, IDrive e2, SharePoint, Shade, Files.com, premiumize.me | No |
| [Targets on top of a target](layers.md), such as Encrypted | No |
| SMB with Kerberos, SFTP with its own `ssh` command, SFTP or FTP with a SOCKS proxy, Google Drive with `env_auth` and no service account | No |
| S3 with `env_auth` and no access key or with `role_arn`, IBM Cloud with an API key, Oracle with the login of the machine ArrowLoop runs on | No |

A job with a target that cannot use the VPN is refused before anything is sent.

## Connect directly on your own wifi {#wifi}

On the phone, you can have jobs connect without the VPN while you are on your wifi at home.

1. Open **Settings > Integrations** and tap **Wifi without VPN**, the symbol on the VPN's row.
2. Tap **Add the current wifi**, or type the name exactly as the phone shows it.
3. Allow location access. Android tells an app the name of the wifi only with it. If runs should also start on schedule while the app is closed, choose **Allow all the time**.

On any other network, and whenever the phone cannot tell where it is, the job uses the VPN. If the phone leaves your wifi during a run, that run stops and the next one goes through the VPN.

ArrowLoop recognises the wifi by its name alone, so another network with the same name counts as yours too.

## Remove a VPN {#remove}

**Remove** deletes the login. Jobs that use this VPN fail until you pick another one or **No VPN**. A [settings backup](../settings/backup.md) never contains VPN logins, so keep your `.conf` file.

## Tor or another SOCKS proxy {#tor}

An SFTP or FTP target can connect through a server in between, a SOCKS5 proxy. This is also how you reach Tor, a network that hides where you connect from.

1. Open the target's form and **Other settings**.
2. Enter the proxy under **SOCKS5 proxy**, as `host:port` or `user:password@host:port`.

With Tor on the same machine, enter `127.0.0.1:9050` and use the server's `.onion` address as the **Server**.
