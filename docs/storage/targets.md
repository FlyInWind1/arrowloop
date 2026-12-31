# Targets

A target is storage outside the machine ArrowLoop runs on: a NAS, a server or a cloud. You set it up once, then every job can use it.

![Three saved targets, each with its state, its free space where the server tells it, and its buttons.](../assets/screenshots/targets.webp)

## Add a target {#add}

1. Open **Settings > Targets**.
2. Under **Add a target**, click **Cloud**, **Object storage** or **Server**.
3. Pick the service. Typing in the search finds it by name.
4. Fill in the form and give the target a **Name** you will recognise in a job.
5. Click **Test connection**, then **Save**.

In a job, the target then shows up in **Choose a folder**.

## A NAS over SFTP or SMB {#nas}

Click **Server**, then **SMB** if you want to use a shared folder. Pick **SFTP** if the SFTP or SSH service is switched on in the settings of the NAS.

| Field | SFTP | SMB |
|---|---|---|
| **Server** | `nas.local` or `192.168.1.10` | `nas.local` or `192.168.1.10` |
| **User name**, **Password** | Your account on the NAS | Your account on the NAS |
| **Port** | Empty for 22 | Empty for 445 |
| **Key file** | Instead of a password: the path of the private key on the machine ArrowLoop runs on | Not needed |
| **Domain** | Not needed | Only in a company network |

Enter the server without `http://` and without a folder. You pick the share or folder in the job.

The first test of a new SFTP server asks **Is this your server?** and shows its **SHA-256 fingerprint**, a line of letters and digits that belongs to this one server. Your password has not been sent at this point. Compare the line with the one on your provider's help pages. For your own server, open a terminal on that server and type:

```
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

If both are the same, click **This is my server** and save the target. If they differ, do not confirm and ask your provider.

ArrowLoop refuses the server if it ever shows another fingerprint. If you reinstalled the server yourself, open the target and empty **Pinned host keys** under **Other settings**, where the key you confirmed is kept. Then test it again, confirm the new fingerprint and save.

![The form of an SFTP target with server, user name, password, port and key file.](../assets/screenshots/target-form.webp)

## Nextcloud {#nextcloud}

1. In Nextcloud, create an app password under **Settings > Security**.
2. In ArrowLoop, click **Cloud**, then **Nextcloud**.
3. **Address** is the one you open Nextcloud with in the browser, such as `https://cloud.example.com`. ArrowLoop adds the rest.
4. **User name** is the name you sign in with, and **Password** is the app password.

ownCloud, OpenCloud and OxiCloud have tiles of their own under **Cloud**, and the address from the browser is enough there too. For any other WebDAV server, click **Server**, then **WebDAV**, and type its address. Then click **Test connection**. If it fails, put the WebDAV path from your server's manual at the end of the address, such as `/webdav`.

## S3 {#s3}

1. Click **Object storage**, then your service, such as **MinIO** or **Garage**. If it is not there, pick **S3 compatible**.
2. Enter the **Access key** and the **Secret key** from the service.
3. **Endpoint** is the address of your own server, such as `http://192.168.1.10:9000`. Leave it empty for Amazon.
4. **Region** is the one your bucket is in. That is what S3 calls the topmost folder. Your own server usually takes `us-east-1`.

If the key may open only one bucket, enter its name in **Other settings** under **Bucket**.

## Services that sign in through a browser {#browser-sign-in}

Google Drive, OneDrive, Dropbox and some others want a token, a long sign-in code, instead of your password. You make it once with the free program rclone on a computer with a browser.

1. Download [rclone](https://rclone.org/downloads/) there and unzip it.
2. Open the unzipped folder in a terminal. On Windows 11, right-click inside the folder and pick **Open in Terminal**.
3. Enter this command. In place of `drive`, use the name the form shows for your service:

    ```bash
    ./rclone authorize "drive"
    ```

4. Sign in on the page that opens.
5. Copy the whole line rclone prints and paste it into **Sign-in token** in ArrowLoop.

Leave **Client ID** and **Client secret** empty, or fill in both if you registered your own application. If your account has several drives, the test asks which one to use.

## Test the connection {#test}

The Targets page tests every target when it opens. **Test connection** repeats it.

- **Connected**: the target answers. If it reports its size, a bar shows how full it is.
- **Not connected**: the reason stands below the name.
- **Certificate not trusted**: normal for a server that made its own. [Compare the fingerprint](../troubleshooting.md#certificate) with your server's, then click **Trust this certificate**.

!!! warning
    If a certificate you already trusted changes and you did not replace it, do not trust the new one. Someone may be listening in.

## Change or delete a target {#change}

**Edit** opens the form. A stored password shows as **Saved**, and **Change** replaces it. You can rename a target freely, its jobs keep working.

**Delete** is refused while a job still uses the target. The files on it stay where they are.

## rclone flags {#flags}

**Other settings** holds everything a service rarely needs. Its last field, **rclone flags**, takes network flags for this target alone:

- `--disable-http2` often makes Koofr much faster.
- `--tpslimit 4 --timeout 2m` helps with a service that slows you down.

Flags that are not about the network are refused. The bandwidth limit is under **Settings > General**.
