# How it is tested

Every change to ArrowLoop runs through automatic tests on Linux, Windows and macOS.

| What is tested | How |
|---|---|
| Both sides end up the same | Files are created, edited, renamed and deleted at random on two sides for eight rounds. After each sync, both sides must hold the same files with the same content. |
| Nothing disappears silently | A new exclude pattern must not delete anything, a file left for later must keep its record, and two names that differ only in case must be refused. |
| An interruption loses nothing | The test settles a conflict again and again and breaks off after a different step each time. The next run must put everything in order with both versions kept. |
| Servers and clouds | A job copies, edits, renames and deletes on an S3 server and an SFTP server that the tests start themselves. |
| The safety brakes | A test fails as soon as a guard is taken out, such as the one against an empty side. |

The S3 and SFTP servers stand in for real ones, so a provider can still behave differently. Look at the [preview](../jobs/preview.md) before the first run with a new target.

To run the tests yourself, install Git and [Go](https://go.dev/dl/) 1.27. Then get the [source code](https://github.com/junkerderprovinz/arrowloop) in a terminal and run them:

```bash
git clone https://github.com/junkerderprovinz/arrowloop
cd arrowloop
go test ./...
```
