# Changelog

Every release is written by hand. There is no generated list of commit subjects
here, because that is a record of what was typed rather than of what changed for
the person reading it.

The full notes for each release are in
[`.github/release-notes/`](.github/release-notes/) and on the
[releases page](https://github.com/junkerderprovinz/arrowloop/releases).

## 3.5.2 - 2027-01-01

The desktop window comes back where you left it, long previews scroll much more smoothly, and a wrong password or an unknown finger turns the sign-in screen red. Coffee and PayPal open inside the phone app. There is nothing you have to do.

## 🎨 Design

- **The sign-in screens turn red when something is wrong.** With the particles, a wrong password or a finger your phone does not know sends them flying apart before they return to the logo. The plain screen has its logo turn red for a moment, and on the phone that screen shows the logo too.

## ⚡ Improved

- **The desktop window comes back where you left it.** ArrowLoop remembers its size, its place and whether it filled the screen. If that screen is gone, the window opens on one you have. On Linux with Wayland only the size comes back, because programs there cannot choose their place.
- **Coffee and PayPal open inside the phone app.** Their pages show in a window of the app instead of your browser. Nothing loads from either of them until you open it, and the privacy policy says so.
- **Smoother scrolling in long previews.** A preview with thousands of files stuttered while you scrolled, most of all on older computers. It draws its rows in smaller steps and redoes less of the page for each one. Thanks to @TingleCowboy for trying it out and telling me ([#424](https://github.com/junkerderprovinz/arrowloop/issues/424)).
- **GlimStone 5.5.2** in the web interface and the phone app. The Sign in button no longer blinks when you press it.

## 3.5.1 - 2026-12-31

ArrowLoop checks your files once a month and tells you if a copy is damaged. There is one set of recovery codes for everything: the sign-in, your settings and your backups. If you already have codes, make new ones on the Encryption card, because only new ones open your backups. The phone can restore its own automatic backups, and a password needs far less memory in a small container.

## ✨ Added

- **One set of recovery codes for everything.** Each code works once: if you forgot the password, if the phone with your authenticator app is missing, or to open your settings on another machine. The codes you have keep working. Make new ones on the Encryption card, and those also open every backup made after that.
- **Start over.** A new entry in the menu of a job makes it forget its past runs. The next run then compares both sides as if it were the first. That helps after you put one of the folders back from a backup.
- **Old versions, set in the job window.** Choose how many versions of an overwritten file a job keeps, on the Deleted files tab. Until now that took a line in the job file.
- **Wait on battery or on a metered connection.** Two new switches in the Windows app hold back timed runs. `arrowloop run-due` follows them too.
- **Restore an automatic backup on the phone.** Pick one from a list by its date. Before, the phone could not open the backups it had made itself.
- **ArrowLoop checks your files every month.** It compares the two copies of every file and tells you if one is damaged or cannot be read. The page of a job shows when that was last done, and a switch under Safety net in the settings turns it off. Thanks to @Revan335 for the idea ([#422](https://github.com/junkerderprovinz/arrowloop/issues/422)).

## 🎨 Design

- **A new sign-in page.** ArrowLoop's logo appears there as a moving picture made of particles, cut paper or stained glass. Choose one under Settings > Look, or take the plain page without a picture.
- **The locked phone app shows the picture too.** Turn on Lock the app in its settings, and your jobs stay behind the logo until you unlock with your fingerprint, face or PIN.
- **Job cards on the phone have a new layout.** The last ten runs are in the top corner, how the job stands is under its name, the two places stand side by side with the direction between them, and the buttons are at the bottom. The web interface shows the same card in a narrow window.
- **A magnifier for the settings search.** While the settings are open, it stands next to Settings in the sidebar. Click it to search all of them, and click it again to close the search.

## ⚡ Improved

- **A password fits into 256 MB.** Setting a password or signing in takes less memory and gives it back right away, so a container with a tight limit no longer gets killed.
- **Clearer names in the job window.** "Quiet period" is now "Wait per file", "Settle time" is "Wait before starting", and "Below this many files, no brake" is "Brake only above this many files".
- **WebDAV storage needs only the address from your browser.** ArrowLoop adds the path behind it for Nextcloud, ownCloud, OpenCloud and OxiCloud, and finds it on other servers such as Seafile. You can sign in to Nextcloud with your e-mail address, too. Thanks to @bege10 for the idea ([#423](https://github.com/junkerderprovinz/arrowloop/issues/423)).
- **The preview reads fewer files.** If you had deleted a file, it read every new one in full, in case it was the same file under a new name. Files of a different size are now skipped, in the preview and in every run.
- **A hint before you export without a password.** The Automatic backups card says that the file then holds the tokens of your notification channels in plain text.
- **Fresh building blocks.** ParleyPort 1.6.7.
- **GlimStone 5.5.1** in the web interface and the phone app. The moving pictures on empty pages stop after about three minutes, which saves power. Buttons in a card keep their symbols on a narrow screen, and screen readers read out a card's title without its whole explanation. On the Info page, the (i) beside a component says what it is and what it does.

## 🐛 Fixed

- **A preview with thousands of files stays light.** It draws only the rows near the ones you see, so a long list neither fills the memory nor freezes the window. Thanks to @TingleCowboy for the report ([#424](https://github.com/junkerderprovinz/arrowloop/issues/424)).
- **A running job cannot lose its memory.** Removing a job or making it start over is refused until its run has ended.
- **The bug report leaves out every device name.** Names of paired devices that were renamed or removed could still stand in it.
- **`arrowloop run-due` respects a pause.** It started jobs even while automatic runs were paused.
- **Unlocking the phone app takes you back to the page you were on.** It used to open the overview every time.
- **Deleting a job on the phone deletes its memory too.** The record of its past runs used to stay on the phone and take up space.
- **The overview mentions a held job even with Anomalies switched off.** It said that all is well.
- **A link where a folder should be is explained.** If one side has a link in place of a folder, the run list names it and says what to do, in your language.
- **ArrowLoop waits for its own files on Windows.** While it rewrote one of them, for example right after you set a password, another part of the app could take the file for missing.
- **The right icon under KDE.** In a Wayland session, KDE showed a generic icon for ArrowLoop's windows and put a second title bar on the small window of the tray icon.
- **The phone app fits narrow screens.** Long names in the job form no longer break in the middle of a word, and a long button stays inside its card.
- **The (i) on a lit tile is easy to see.** On the tiles for servers, cloud storage and notification channels it stayed grey on the brand's colour.

## 3.5.0 - 2026-12-29

Jobs have a new window, in the browser and on the phone: both sides stand at the top, and five tabs hold the rest. A job can keep to the wifis you name, and the preview shows both sides of every file. Photos your phone receives are in its gallery right away. One password encrypts everything ArrowLoop keeps. Your settings carry over by themselves. This version also closes several security holes, so please update all your devices soon. Remote control and the twelve words need the new version on both ends.

## ✨ Added

- **Each job picks its own network on the phone.** Allow or refuse mobile data and roaming, and name the wifis a job may run on, such as the one at home. Its timed runs wait until the phone is on the right network, and the job says what it waits for. The three switches in the phone's settings are gone, and your jobs take over what you had set there. Thanks to @PankoPavel for the idea ([#406](https://github.com/junkerderprovinz/arrowloop/issues/406), [#407](https://github.com/junkerderprovinz/arrowloop/issues/407)).
- **A laptop can keep a job to certain wifis too.** In the desktop app, open a job that syncs with a target, go to Transfer and pick Only certain ones under Wifis. One click adds the wifi you are on. Its timed runs wait on any other network, and on a network cable. Windows and macOS only give an app the wifi's name with location access, and ArrowLoop takes you to that setting.
- **Speeds in MB/s or Mbit/s.** Choose the unit next to the language.
- **One password protects everything.** While a password is set, ArrowLoop encrypts its jobs, targets, settings, history and backups, so nobody can read a copy of its folder. Your own machine still opens it without asking, and scheduled jobs run after a restart as usual. The desktop and phone apps have a password for this too. The separate password for backups is gone, and older backups still open with theirs.
- **Recovery codes for your settings.** The Encryption card creates five codes. Where nobody signs in, it asks for your password first. If you lose the password, each of them opens a copy of your settings on another machine once.
- **A switch for the sign-in.** Turn off "Require sign-in" and everyone on your network opens ArrowLoop without a password, while everything it keeps stays encrypted. You can still change the password then.
- **`arrowloop unseal`** prints an encrypted file readable, the configuration for example.
- **Copy once.** A one-way job can send each file across a single time. What you then delete, move or edit on the destination stays that way, and a file goes again only after it changes on the source. Thanks to @PankoPavel for the idea ([#402](https://github.com/junkerderprovinz/arrowloop/issues/402)).
- **Choose how a job compares files.** "Compare files" in a job has four choices. Automatic works as before. Size only takes no notice of the file times, which helps when a storage makes them up and every run copies the same files again. Content only compares what is in the files and takes the longest. Name only leaves a file alone once both sides have it. Thanks to @cpumask for the report ([#404](https://github.com/junkerderprovinz/arrowloop/issues/404)).
- **A locked rclone configuration opens with one question.** If your `rclone.conf` has a password of its own, ArrowLoop asks for it once and keeps it sealed, on the desktop and in the web interface. You no longer need to set `RCLONE_CONFIG_PASS`. Thanks to @TingleCowboy for the idea ([#401](https://github.com/junkerderprovinz/arrowloop/issues/401)).
- **Examples for patterns.** Click Examples beside Inclusions or Exclusions to see how to write a pattern and which files it picks, in the browser and on the phone. From there you get to the manual, which lists every rule. Thanks to @NearestWater262 for the idea ([#414](https://github.com/junkerderprovinz/arrowloop/issues/414)).
- **A way to your phone's own background rules.** Phones from Xiaomi, OnePlus, OPPO, vivo, Huawei, Samsung and Asus have rules of their own for apps in the background, and a scheduled job may not start because of them. A new button in the phone app opens the page where you allow ArrowLoop.

## 🎨 Design

- **The preview shows both sides of every file.** Left and right each have their name, date and size, with the arrow between them, and what the run does stands on the side where it happens. New, changed and deleted are always a badge.
- **The arrow decides the way.** Click it to send a file the other way. On the phone, tapping it once more leaves the file out of this run.
- **The buttons stay at the bottom.** The ones for the whole list and Run are always in reach, however long the list is.
- **The job window has a new layout.** In the browser and on the phone, both sides stand at the top with their logo and folder, and the direction joins them. Below that, five tabs hold everything else: what happens, when, which files, deleted files and transfer. Each tab says how it's set, so you can read a job without opening anything.
- **Pick the mode from pictures.** Each one shows what a run does to your files on both sides, and a sentence below explains it. The mode used to hide in a group further down.
- **"Transfer only when older than" is called "Hold back new files".** Its (i) explains it in plain words.
- **The safety brakes moved into the job window.** You'll find them under Deleted files, in the browser and on the phone.
- **A row of choices stays on one line.** Where it doesn't fit, it leaves out its icons first and then turns into a list, on the phone and in a narrow window.
- **One floating button on the phone holds everything for the whole job list.** Tap it to add a job or a group, or to pause, start or stop all jobs.
- **The VPN choice only shows once you have set up a VPN** ([#408](https://github.com/junkerderprovinz/arrowloop/issues/408), [#409](https://github.com/junkerderprovinz/arrowloop/issues/409), [#410](https://github.com/junkerderprovinz/arrowloop/issues/410)).
- **Deleting asks on the button itself.** The first click turns it red, the second one deletes, and no extra window opens for a plain question.
- **The phone's navigation bar follows the theme.** Its buttons stay readable when ArrowLoop and your phone don't use the same one.
- **Settings stay readable on a wide screen.** They grow to 1100 px and leave the rest free, so a switch stands near its name. Lists still use the whole width. Thanks to @danpeig for the idea ([#405](https://github.com/junkerderprovinz/arrowloop/issues/405)).
- **Set a time with two wheels.** On the phone and in a narrow browser window you turn one wheel for the hours and one for the minutes, and the new time counts once you press Apply.
- **The sign-in card starts empty.** It has three buttons, for a password, two-factor sign-in and a passkey. Each one gets its own row once you set it up.
- **A greyed control shakes when you press it,** so you can tell that ArrowLoop noticed.
- **Long page titles wrap** in a narrow window and on the phone.
- **Tiles show only a logo and a name** when you pick storage, a VPN or a folder. The (i) on a protocol such as SMB says what it is.
- **The donation windows open with the service's logo.** It stands on a band in the service's own color. The crypto window shows the code right below it.
- **Groups inside a card have a plain title** instead of a colored badge on their edge.
- **Notification channels stand one below the other,** each as wide as the card.
- **The (i) goes along with your look.** On the web and on the phone it is filled when the glyphs are filled and a ring when they are lines, and its outline follows the shape you picked.
- **Fewer info signs.** About thirty settings on the web and the phone had an (i) that only repeated their name. It is gone there.
- **Icons keep your accent colour clean on the light theme.** They used to turn darker there, which made gold look olive.
- **Instance cards look the same on the web and on the phone.** Your accent colour runs down the side with the ArrowLoop logo on it.
- **The settings open from the top corner.** On the phone and in a narrow browser window, a gear beside the page title replaces More. Anomalies and Trash come first in there.
- **Fewer cards in the settings.** The retries moved into Automatic runs, and this instance's name into Instances. A shared list gets its name after you press New list, and its field says what goes in and shows an example.
- **An empty history stays empty.** The search and the filters appear with the first run.
- **Each of the latest runs starts with a coloured tile.** It shows whether the run worked, left conflicts, failed or was stopped, and its corners follow the shape you picked. A run with conflicts used to be as green as one that worked.
- **The Overview sums up your paired instances.** It says how many are connected and names any that are not, with the reason. Their cards are on the Instances page. The sign in front of the summary follows the shape you picked.
- **The unit is part of the field.** For a quiet period, a pause, an interval or the timestamp tolerance you type the number and pick its unit right beside it, in the same field.
- **Fields line up on the phone.** Every value starts on the same side, and a field sits beside its name when both fit in one row.

## ⚡ Improved

- **ArrowLoop had a full security check before this release.** Every part of the code was checked. The serious holes are closed, and so are almost all of the small ones. The points you may notice are listed under Fixed.
- **One waiting time after a lost connection.** You set how long a run waits, three minutes unless you change it, in place of a number of tries and a longest pause. Your own values carry over.
- **ArrowLoop finds out by itself whether upper and lower case matter.** It tests that on both sides, so the setting is gone from the job window. If you had picked an answer yourself, it still counts.
- **The progress bar moves during a large file.** It counts the bytes already sent, so a single big video no longer sits at 0 % until the end.
- **A run is green once you've settled its conflicts.** If you chose a side for each one in the preview, the history no longer marks that run orange.
- **Two more settings on the phone.** You can change the brake's lower limit there and how many files move at once. Until now both were only in the browser.
- **The manual is new, in English and German.** Short pages with pictures and examples take you from the first job to a sync between two places. One of them shows how to sync only certain folders ([#414](https://github.com/junkerderprovinz/arrowloop/issues/414)). Old links lead to the matching new page.
- **You no longer need `ARROWLOOP_APP_KEY`.** ArrowLoop takes the key over at the first start and keeps it itself, so you can remove the variable. If you already use a password, sign in with it once after the update to encrypt everything.
- **Pick the Shizuku you want.** The original app got its last update in May 2025. The Root card on the phone lists four forks beside it, and ArrowLoop works with whichever one you install.
- **Sign-in services are gone from the Security page.** ArrowLoop has one account, so there is little to gain from one. If you already set one up, it keeps working and its card stays, so you can turn it off or remove it.
- **See what a backup brings before you import it.** ArrowLoop lists the jobs you will have afterwards and the targets that change, in the browser and on the phone.
- **You choose where the phone saves your settings.** The export opens Android's own window for saving a file.
- **Desktop updates carry a signature.** From this version on, the desktop app only installs updates that ArrowLoop signed. You update to this version the way you always have.
- **Fresh building blocks.** SQLite 3.55.0, Wails 3.2.0, shoutrrr 0.28.0, websocket 1.8.17 and ParleyPort 1.6.5.
- **GlimStone 5.4.6** in the web interface and the phone app.

## 🐛 Fixed

- **Every address needs a sign-in.** With a specially written address, someone who could reach ArrowLoop's port could get past the password and use the connections of your targets. This affects every earlier version, so please update soon, above all if your ArrowLoop can be reached from the internet.
- **The Linux app scrolls smoothly on NVIDIA cards** ([#416](https://github.com/junkerderprovinz/arrowloop/issues/416)). ArrowLoop kept its window from using the graphics card there, so a single processor core had to draw everything. On my test machine the job list went from 10 frames a second to 59. Thanks to @NearestWater262 for opening the issue!
- **A target can't start a program on your machine.** Anyone who could open ArrowLoop's interface could give a target an option that makes rclone run a command. ArrowLoop takes such options only from `rclone.conf` or an `RCLONE_` variable, so a target you set up there by hand keeps working. Jobs can't write to `rclone.conf` or to the folder of `arrowloop.json` either, so keep that folder apart from the data you sync. Thanks to @Pv0t and Ugur Celik for reporting it privately.
- **ArrowLoop asks once about a host name it doesn't know.** While nobody has to sign in, it opens under its IP address and under names from your home network. Under any other name, such as `files.example.com`, you allow it once with a click. That way no website can reach ArrowLoop through your browser under a name of its own. With a password nothing changes. Thanks to @Pv0t for reporting this one privately too.
- **Names can't turn into commands on Windows.** A file name or an error message with special characters could run as part of the command you set for after a run. If your command uses a folder, put quotes around it, as in `"%ARROWLOOP_LEFT%"`.
- **The phone app keeps its key to itself.** Another app on the phone could catch it while ArrowLoop was starting, and then control ArrowLoop.
- **"Copy open files without asking" needs a protected folder.** It only works when ArrowLoop is installed where nobody but administrators can change files, such as Program Files. In any other folder it switches itself off, because another program could take ArrowLoop's place there.
- **You confirm a new SFTP server before ArrowLoop signs in.** The first test shows the server's fingerprint and sends no password until you click **This is my server**. ArrowLoop stops when the server ever shows another one. Targets you already have keep running and are held to the server they reach first. A certificate you trusted by hand works the same way.
- **A job with a VPN stays inside it.** Some storage services connect in ways the VPN can't carry, among them MEGA and iCloud Drive. Such a job says so and doesn't run. When a phone leaves the wifi you trust, the run stops and the next one goes through the VPN.
- **You run what you saw.** After you approve a held run or start one from the preview, ArrowLoop only does what the list showed. If files have changed since, it asks again.
- **Moving never deletes the only copy.** ArrowLoop takes a file off its source once it knows the other side has it, and a job whose two sides turn out to be the same folder stops.
- **Other devices can't change your protection.** The password, the backup folder and the allowed names can only be changed on the device itself, and a job set up from another device can't reach ArrowLoop's own settings.
- **Older backups are encrypted too.** When you set a password, ArrowLoop also encrypts the automatic backups already in your backup folder. If one was locked with a password you used before, the log names its folder.
- **The bug report says less about you.** It leaves out file names, passwords, VPN servers and the name of your user folder.
- **Backups your other apps keep are encrypted.** With a password set, an app such as BombVault only gets an encrypted copy of your settings. If a new installation needs the password to put one back, the Overview asks you for it, and nothing changes before that.
- **A device without a password can't control one that has one.** Starting a job from another device needs a password on both. Each can have its own. Update both devices, or the other one keeps saying that a password is missing.
- **The phone says which app wants to start your jobs.** When Tasker or MacroDroid asks for a job, you see its name before you pick. A button in the settings takes these permissions back from every app.
- **Export settings works again.** The button in the browser answered with an error.
- **Synced photos and videos show up in your gallery right away** ([#412](https://github.com/junkerderprovinz/arrowloop/issues/412), [#413](https://github.com/junkerderprovinz/arrowloop/issues/413)). Android hid them from other apps until it scanned them by itself, hours later or after a restart. ArrowLoop asks for that scan as soon as the files are there. Thanks to @TingleCowboy and @mnstrkm for the reports!
- **Deleting a photo only starts the jobs of its folder** ([#400](https://github.com/junkerderprovinz/arrowloop/issues/400)). Android doesn't say where a deleted file was, so ArrowLoop looks for the folder that changed. Jobs without a trash, jobs that had left a file for later and jobs that had just brought files to the phone looked changed too, and ran along. Thanks to @kdqic3 for trying it again and telling me!
- **A phone catches up soon after it can reach its server again** ([#262](https://github.com/junkerderprovinz/arrowloop/issues/262)). Once its tries were used up, a job waited for its next turn, which for a daily job could mean a whole day. The phone asks the server again every hour instead. With wifi and mobile data off, the job waits without a failed run, even when a VPN or firewall app keeps its tunnel open. Thanks to @kdqic3 for watching this so closely!
- **`Android/data` opens from the phone's own storage too** ([#415](https://github.com/junkerderprovinz/arrowloop/issues/415)). With root or Shizuku set up, only the target called Android led there, and the same folder under internal storage answered "permission denied". The folder picker now takes you to that target by itself. Thanks to @bege10 for the clear report!
- **The path above the phone's folder list leads to the right folder.** On an SFTP or FTP target, a tap on a folder in a path from the server's root opened the one in your login's home instead.
- **Long folder paths wrap on the phone's job cards.** They ran out of the card and lost their end.
- **The downloaded Flatpak file installs again.** Flatpak turned down the `.flatpak` files of a release because they carried no signature. Installing from the Flatpak repository always worked.
- **Changing the password of your `rclone.conf` while ArrowLoop runs no longer closes it.** It keeps working with the targets it knows and asks for the new password at the next start.
- **ArrowLoop asks for your password again after you sign out your other devices.** Doing that, changing the password or switching two-factor sign-in used to count as signing in anew, so the next protected step went through without the question.
- **A stranger can't get in the way of your password reset.** Every reset code in the log stays valid for its ten minutes, even when someone asks for another one, and wrong codes only slow down the address they come from.
- **File sizes are written the same way everywhere.** The preview counts in KB and MB too, and every size carries your language's decimal mark.
- **Dates more than half a year away show their year.** A file from 2024 used to look as if it were from this year.
- **A job name that is already taken shows up at the name field.** Pick the same folder twice on the phone, and the second job gets a number behind its name.
- **Screen readers read the name of every text field on the phone.** They used to say only that there is a field.
- **Remote control opens in your colors and your language.** The window takes dark or light, OLED and the language from the device you hold. It used to open in light and forget your choice every time. Update both devices for this. Thanks to @PONYATIN for spotting it ([#393](https://github.com/junkerderprovinz/arrowloop/issues/393)).
- **Buttons on the phone look switched off when they are.** One you could tap a moment ago kept its full color, such as Add beside an empty field.
- **Twelve words are enough on a relay of your own too.** Where one of your ArrowLoop servers runs the relay, you still had to approve a new instance by hand, and the relay could turn its address away for a minute. Update the server that runs the relay for this.
- **The phone app passes on its network and power as soon as it opens.** The first report could get lost while ArrowLoop was still starting. Until the next one came, jobs waiting for wifi or power looked ready to run, and runs due at the start kept waiting.
- **Jobs that stay off mobile data notice when the phone leaves its wifi.** ArrowLoop could take up to four minutes to see the change, and a job starting in between could run over mobile data.
- **A run with open conflicts says so in the phone's history.** It had the same green dot as a run that went fine.
- **A lost connection shows up once in the run's log.** With several files on their way, ArrowLoop could report the same outage twice and wait again although the connection was already back.
- **"Add the current wifi" works as soon as the phone has joined it.** If the phone connected while the page was already open, the button stayed greyed out.
- **The bar above a remote control window takes the colors of the app.** On the phone it was plain gray whatever your ground tone, and so was the list where Tasker and other apps pick a job.
- **The time left until the next run stays together on a job card.** On a narrow phone, the "h" of "in 8.3 h" could end up alone on the next line.
- **Names keep their room in the overview and under Drives.** In German and other languages with long words, the status squeezed a job's name onto several lines or pushed a drive's name out of view.
- **The hint about too many logins on an FTP server names the right field.** It sent you to "concurrency", but the target calls it Simultaneous connections.
- **Cancel in the password question closes it without an error.**
- **Adding a passkey on a device that already has one says so.**
- **Two-factor sign-in can be turned off with a recovery code.** The field has room for one, and its label says you can use it.
- **The icon under the pointer stands out in the light theme** with every accent color, and so does the one under your finger on the phone.
- **Long words fit on the phone's cards.** In languages with long words, a button no longer squeezes the text beside it, a card title keeps its (i) inside, and the times of the automatic backups stay on one line. An instance card is as tall as what it holds. Thanks to @PONYATIN for the screenshots ([#403](https://github.com/junkerderprovinz/arrowloop/issues/403)).
- **Remote control on older Android phones.** On a phone whose Android System WebView is older than version 99, the window showed bare text without any design. Older browsers get a stylesheet of their own that they can read. Update the instance you open in the window too, because the page comes from there. Thanks to @PONYATIN for the report and the screenshot ([#393](https://github.com/junkerderprovinz/arrowloop/issues/393)).
- **Saving on Windows waits for a virus scanner.** If a scanner was still reading a file ArrowLoop had just written, saving your settings could fail with "The process cannot access the file". ArrowLoop tries again for up to three seconds.
- **A timestamp tolerance of zero means exact.** If you cleared the tolerance in the web interface, the job still allowed two seconds.
- **An instance that was away finds the new relay.** When you moved your group to another relay and an instance came back in the middle of that, it could stay on the old one. It gets the new address too.
- **No false alarm at the phone app's first start.** While Android asked whether ArrowLoop may send notifications, the app behind the question said its service couldn't be reached. It was only starting.
- **The phone's appearance page shows its words whole.** The three choices for the strength of the design were cut off. The icons on the bug report and This phone buttons sat too high as well.
- **The phone app stays where you are when you pick another language.** It used to jump back to the overview and ask about notifications again.
- **The Jobs page lines up with the others on the phone.** Its title sat higher than on the other pages, and its first card lower.
- **The field you type in stays visible in light mode.** On the web it turned white and vanished on a white card, and on the phone nothing showed which field had the keyboard. The field takes a hint of your accent colour instead.
- **A card keeps its distance from the title once it fills up.** In Safari and in the desktop app on Linux and macOS, the first entry of an empty card sat too close to the title.
- **Some routers kept a processor core busy.** When a router opened a port for zero seconds, ArrowLoop asked again without a pause. It waits at least a minute now.
- **An instance that finds itself on the network stops after one probe.** A container with a published port could keep answering its own probe, which kept the processor busy. This comes with ParleyPort 1.6.5.
- **Paired devices reach each other directly sooner.** After a start, it could take up to 30 seconds until one device knew the other's Yggdrasil address.

## 3.4.0 - 2026-12-22

ArrowLoop 3.4.0 opens another instance's whole interface in a window, compares the two versions of a conflict, lets you turn a planned change around in the preview, and pairs with twelve words. The Android app reaches 32-bit phones, and one relay of your own serves the whole group.

## ✨ Added

- **Remote control.** Any instance in your group opens its whole interface in a window, on the web and on the phone, in older browsers and on a phone that has just reconnected too. Only approved members get through, their sign-in and fortress pages stay closed, and the page runs sandboxed behind a key of its own. Thanks to @PONYATIN for the report ([#393](https://github.com/junkerderprovinz/arrowloop/issues/393)).
- **Compare a conflict's two versions.** A conflict has a Compare button that shows both versions side by side: texts line by line, pictures as pictures, and size and time for everything else. It works on the web and on the phone. Thanks to @unabomberlive for the idea ([#399](https://github.com/junkerderprovinz/arrowloop/issues/399)).
- **A row in the preview can be turned around.** The arrow between the two sides turns a change the other way, so a new file goes to its side's trash, an edit gets the other version back, a deleted file comes back and a rename is undone. Two buttons let one side win on every included row, on the desktop and in the phone app.
- **Confirm deletions first.** With this switch in a job's Safety brakes, a run carries over everything else and leaves every deletion for you. The preview lists them without a tick, on the phone too, and only the ones you tick are deleted. Thanks to @userw2891 for the idea ([#383](https://github.com/junkerderprovinz/arrowloop/issues/383)).
- **The current file in a running job's log.** The log lists the files being copied at the top, with how much of each has arrived. Thanks to @NearestWater262 for the idea ([#398](https://github.com/junkerderprovinz/arrowloop/issues/398)).
- **The run log shows when each line happened.** Every line carries its time, and every other line is shaded. Copy and Save as a text file take the whole log, which starts with the run's totals and puts each line under its heading. The phone can save it as a text file as well as share it. Thanks to @NearestWater262 for the ideas ([#371](https://github.com/junkerderprovinz/arrowloop/issues/371)).
- **Unlock a locked vault from the job.** When an app such as Cryptomator keeps a shared folder locked on Android, the job says so and has an Unlock button. Once the folder is open, the jobs it held up run again. Thanks to @xmails for the report ([#390](https://github.com/junkerderprovinz/arrowloop/issues/390)).
- **An APK for 32-bit ARM phones.** Phones with an armeabi-v7a processor, from Android 10 on too, install `arrowloop-android-armv7.apk` from the release page, and Google Play offers the app to them as well. Thanks to @userw2891 for asking and testing ([#365](https://github.com/junkerderprovinz/arrowloop/issues/365)).
- **Job cards say when the next run comes and how long until then.** The Android app's job card names the job's schedule and its next run, as the desktop card does, and both add the time left, such as "in 36 min", "in 2.5 h" or "in 2.7 d". Thanks to @NearestWater262 for the idea ([#369](https://github.com/junkerderprovinz/arrowloop/issues/369)).
- **Run history at a glance.** The overview charts the last thirty days, each job shows its last ten runs as a strip, and the history is listed by day.
- **Your own relay for the whole group.** Enter your ParleyPort's address on one instance, and every other instance switches to it on its own. A self-hosted relay can go through a SOCKS5 proxy, and the relay card says whether a data limit applies.
- **One of your instances can be the relay.** Pick This instance on the relay card of an instance the others can reach from outside, opened at the address they reach it at. The others switch to it by themselves, and their relay card names the instance the group goes through. Thanks to @NearestWater262 for the report ([#374](https://github.com/junkerderprovinz/arrowloop/issues/374)).
- **See how each paired device is reached.** Every instance row says whether files go direct, over Yggdrasil or through the relay, and which system and release that instance runs. Thanks to @PONYATIN for the report from Android 11 ([#392](https://github.com/junkerderprovinz/arrowloop/issues/392)).
- **The Windows desktop app copies files another program holds open.** Windows asks once whether ArrowLoop may have administrator rights, and a small helper then reads the file from a shadow copy of the volume. After a no, or when Windows has no shadow copy, the file is listed as postponed with the reason. **Copy open files without asking** under Settings, General, sets up a scheduled task that skips the question. Only the copy installed for all users offers it.
- **The desktop window can be zoomed.** Ctrl+Plus, Ctrl+Minus and Ctrl+0, or Ctrl and the mouse wheel, make the interface larger or smaller, and Look has the same setting. The size stays after a restart. Thanks to @PONYATIN for the report ([#368](https://github.com/junkerderprovinz/arrowloop/issues/368)).
- **Keep the sign-ins out of backups.** A new setting leaves the stored sign-ins out of backups and exports. Without a backup password, the key and the targets stay out as well, and the hints next to the fields say so.
- **Speed limits.** A job reads, writes and steps rclone's speed limit in whole KB/s, shown as MB/s above 950.
- **Another program can change the bandwidth limit while ArrowLoop runs.** `POST /api/bwlimit` sets the limit of the running engine without saving it. It takes one limit or an upload:download pair and answers with the limit in force. The change lasts until ArrowLoop restarts or the saved limit changes. Thanks to @holle75 for the idea and the patch ([#367](https://github.com/junkerderprovinz/arrowloop/issues/367)).
- **A bug report in one ZIP.** The Bug report button saves a single ZIP with the versions, the settings without passwords or keys, the recent runs and the log. Nothing is sent, you attach it to an issue yourself.

## 🎨 Design

- **The preview shows what happens on each side.** Every planned change gets a column per side that says what the run will do there. A conflict sits on a tinted ground together with its answer, the newer side is tinted and what differs is marked. The buttons that let one side win and Run now stay above the rows while they scroll. Thanks to @userw2891 for the comparison with Unison ([#376](https://github.com/junkerderprovinz/arrowloop/issues/376)).
- **The preview on a phone is a table.** Each row starts with its arrow, then the change (new, changed, renamed, deleted or a conflict), then the file and its folder, with time and size on a quieter line. Conflicts come first with a warning sign, and a deletion stands out in red.
- **The job window in sections.** Name, group and colour sit together at the top, what the job syncs comes first, and the advanced settings are split into sections that open on their own. In the shared lists dialog the new list is on top and every list has its own box and Delete. Thanks to @userw2891 for the plan ([#383](https://github.com/junkerderprovinz/arrowloop/issues/383)).
- **New pictures.** Every empty card shows a picture of what is missing, and the welcome page and the pairing steps are drawn in the same style. On the light theme their grey parts are dark enough to stand out from the card behind them.
- **A running job's arrow glides toward its target.** There is one arrow each way for a job that syncs both ways. In a job's window the direction grows out of the switch toward the side where files arrive. At Off, and wherever the system asks for less motion, everything stands still.
- **The job list on a phone is more compact.** Filter and Sort sit beside the title, and each job's Run now stands beside its schedule and last run. The bottom bar shows each place as a centred glyph, and screen readers still read its name.
- **Targets as connection rows.** New targets are added from tiles, each target shows the space left, and your shared folders are on the Targets page in the sidebar too. Thanks to @NearestWater262 ([#391](https://github.com/junkerderprovinz/arrowloop/issues/391)).
- **Pickers and forms.** The storage, channel and VPN pickers open without a search field, and the logo and name of what you picked stand above its form. The chosen folder in the folder window is a path you can tap back along, with a search. Number fields carry their unit inside the box.
- **Asking twice for what cannot be undone.** A window that deletes, removes, empties or overwrites asks once more on its own button. The first press turns it red while a bar runs down, and the second one goes ahead. Removing a VPN asks first as well.
- **Automatic backups** are laid out as a schedule card with a status band and a protection band.

## ⚡ Improved

- **Twelve words are enough to pair.** An instance that enters them is in the group a few seconds later, with nothing to approve. One on an older version still waits for your approval.
- **Pairing is all the fortress needs.** A paired instance belongs to the fortress from the start, without entering the phrase a second time. It can step out and come back without pairing again.
- **Another instance's jobs on its card.** The card under Instances unfolds into the job list, where you can start a job without opening the other instance's window.
- **The relay card says when the relay carries your files.** Your instances send files straight to each other, and the relay carries them only when no direct link comes about. The No relay choice is gone, since a group needs a relay to find its members on other networks. The free relay goes by its name, ParleyPort.
- **The safety brakes are optional.** New jobs start without them. Any percentage above 0 switches a brake on, and the guard against an empty side has its own switch. Existing jobs keep the brakes they have.
- **A stopped run says what stopped it.** The run log gives the reason: stopped by hand, the job was paused or removed, or ArrowLoop closed before the run was done. On a phone, that last one includes Android ending the app's time in the background. Thanks to @kdqic3 for the suggestion ([#366](https://github.com/junkerderprovinz/arrowloop/issues/366)).
- **FTP targets can use the address in the server's PASV reply.** Some servers send the data connection to a different host than the one you connected to. A new option in an FTP target's advanced settings follows the reply. It is off by default, since a hostile server could use it to point the connection at another machine on your network.
- **The container reads the standard `UMASK` variable.** TrueNAS and other platforms give every app a `UMASK`, and ArrowLoop uses it. `ARROWLOOP_UMASK` wins when both are set. Without either, the image keeps 000, so files on an Unraid share stay writable for their owner.
- **Restoring and exporting.** ArrowLoop restores a backup sealed with an scrypt work factor of up to 18, as BombVault and KnightLoader do. An export without a typed password is sealed with the backup password.
- **TrueNAS lists ArrowLoop in its community app catalog.** The README, the install guide and the server buttons in the web interface and the Android app point there.
- **F-Droid builds match.** The APK is built in F-Droid's paths with its version stamp, so F-Droid's own rebuild matches the published APK byte for byte.
- **GlimStone 5.3.1** in the web interface and the phone app.
- **Fresh building blocks.** rclone 1.76.1 fixes 13 security advisories, among them symlinks that could lead a local target outside its folder and saved values that could break the config file. The container's system packages are upgraded while the image is built, and semver 6.3.2 and 7.8.6 close [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) in the phone app.

## 🐛 Fixed

- **Only the jobs that are meant to run.** A new photo on the phone started every job that watches for changes. Now only the jobs whose folder holds the file run, and a photo that was still being written is picked up shortly after. Thanks to @kdqic3 for the report ([#400](https://github.com/junkerderprovinz/arrowloop/issues/400)).
- **A file that is still being written gets an hour.** A job that runs often failed on its second run when a long copy or a recording was still going on. Such a file now fails the run only when it has kept changing for an hour. Every other reason still counts from the second run.
- **A server that does not answer.** A run on the phone could wait for hours when the server was out of reach. It ends after the connection timeout, with the screen off too, and the other jobs on that server wait for the next turn. Thanks to @kdqic3 for the report ([#262](https://github.com/junkerderprovinz/arrowloop/issues/262)).
- **A run cut short by ArrowLoop closing keeps the job owed.** When Android ended a phone's wake-up, or ArrowLoop closed just after a run began, the stopped run counted as the job's turn, and a daily job waited until the next day. Such a job runs again at the next wake-up. A run stopped by hand or by pausing the job still waits for its next turn. Thanks to @kdqic3 for the screenshot that showed it ([#366](https://github.com/junkerderprovinz/arrowloop/issues/366)).
- **A broken or refused upload to a paired device is sent again in the same run.** When the stream broke off, the file waited for the next run. It is sent again right away, up to ten times. A device that is busy with two other uploads gets a few seconds between tries, for up to about a minute. Thanks to @NearestWater262 for the screenshot and the report ([#370](https://github.com/junkerderprovinz/arrowloop/issues/370), [#372](https://github.com/junkerderprovinz/arrowloop/issues/372)).
- **The progress bar is back as soon as the app opens during a run.** A screen opened while a run was under way heard the transfer speed at once but the file count only when the next file was done, so with one large file the job card showed only the speed. The app and the web page ask the engine where each run stands as soon as they open. Thanks to @NearestWater262 for the report ([#375](https://github.com/junkerderprovinz/arrowloop/issues/375)).
- **Writing into a Cryptomator vault on Android.** Cryptomator reports the old size of a file until its upload lands, so every write into a vault looked like a transfer that lost its bytes. ArrowLoop keeps the size it wrote until the provider catches up. Thanks to @xmails for the detailed report ([#390](https://github.com/junkerderprovinz/arrowloop/issues/390)).
- **A start that fails on Windows says why.** The app closed without a word when the rclone configuration was locked with a password, or when Windows had no working WebView2. It shows a message with the reason and what to do, and keeps the reason in `errors.log`. A locked configuration opens with its password in `RCLONE_CONFIG_PASS`. Thanks to @TingleCowboy for the report ([#401](https://github.com/junkerderprovinz/arrowloop/issues/401)).
- **Sign-ins that cannot be renewed show up in the test.** A client ID and secret that don't belong to the token kept working until the token's hour ran out. The test asks the provider for a fresh token, so such a pair fails right away with the provider's own reason, such as `invalid_client` or `invalid_grant`. The switch "Sign in with client credentials" is gone for Google, which doesn't offer that kind of sign-in. Thanks to @zabrowarnyrafal for staying with it ([#362](https://github.com/junkerderprovinz/arrowloop/issues/362)).
- **Desktop updates.** The update check reads the newest version from the release page when GitHub's API limit is used up, which can happen on a shared network. After a failed check, for example because the computer was still offline, the next try comes within the hour.
- **A missing folder is named in your language.** A new job pointed at a folder that does not exist failed with an English message in every language. It says which folder is missing.
- **A message service that does not answer no longer stretches a run.** The run waited until its note had gone out. The note goes out once the run is recorded.
- **ArrowLoop's icon shows in the taskbar on X11 desktops such as XFCE.** GTK drops a window icon larger than 511 by 511 pixels on X11, so the panel showed a blank placeholder. On Linux the windows carry the mark at 256 pixels. Thanks to @NearestWater262 for the report ([#373](https://github.com/junkerderprovinz/arrowloop/issues/373)).
- **Start with the system on XFCE and similar desktops.** Where the desktop has no Background portal, the Flatpak writes the autostart entry itself. Thanks to @NearestWater262 ([#388](https://github.com/junkerderprovinz/arrowloop/issues/388)).
- **Menus near the bottom of a phone screen** open above the navigation bar and scroll when they are taller than the room, so the colour list in the group filter is visible again. Thanks to @NearestWater262 ([#389](https://github.com/junkerderprovinz/arrowloop/issues/389)).
- **The Play Store version** no longer asks to be installed from the Play Store. Thanks to @valerie-garoux ([#384](https://github.com/junkerderprovinz/arrowloop/issues/384)).
- **Windows holding a file.** Saving the settings and the other files ArrowLoop replaces retry while a virus scanner on a network share holds the file for a moment.
- **Windows firewall.** If the firewall prompt was cancelled once, the desktop app stayed blocked. An install now removes the block rules for exactly the installed program, and the app takes calls and announcements from the local network.

## 🌐 Translations

- The wording for runs, history, backups and targets is translated into every language, and the phone app has a string table of its own.

## 3.3.0 - 2026-12-10

ArrowLoop 3.3.0 can check both sides once a run is done, carries your targets in settings backups and locks them with a password, reaches more of Jottacloud, and shows what a run or a preview is doing at every step, on Android right in the notification.

## ✨ Added

- **Check both sides after a run.** Switch on Check both sides after each run in the job window, and once a run is done ArrowLoop lists both sides again and compares them. If something is still to do, such as a file saved while the run went, it runs once more right away. Whatever still differs after that is named in the run's list and shows up on Anomalies. Thanks to @Toni22 for the idea ([#359](https://github.com/junkerderprovinz/arrowloop/issues/359)).
- **A password for the automatic backups.** The automatic backups card has a Backup password row, on the web and on the phone. With a password set, the sign-ins of your targets are locked in every backup made from then on, and a locked backup restores only with that password. The same row replaces or removes it, and putting an automatic backup back asks for a fresh sign-in, as Export settings does. Thanks to @danpeig for asking ([#349](https://github.com/junkerderprovinz/arrowloop/issues/349)).
- **The settings backup carries the targets.** Export settings writes every target into the file with its password or key, and Import settings puts them back, replacing a target of the same name. With an export password the targets are locked in the file together with the install's key. The automatic backups carry the targets too, as rclone keeps them. Thanks to @NearestWater262 for reporting it ([#340](https://github.com/junkerderprovinz/arrowloop/issues/340)).
- **Jottacloud reaches Sync and your computers' backups as well as Archive.** When you test a Jottacloud target with a fresh login token, ArrowLoop asks which section to use, such as Archive or Sync. If the account backs up more than one computer, it asks which device first. A saved target stays on Archive until you paste a fresh login token and test it again. Thanks to @Toni22 for asking ([#339](https://github.com/junkerderprovinz/arrowloop/issues/339)).
- **See how far a preview has got.** The preview page and the phone's Plan screen show the stage being read, the file being compared, the count with its share and the pace. On Android a preview keeps going in the background, with its progress in the notification. Thanks to @zaneduffield for the idea ([#360](https://github.com/junkerderprovinz/arrowloop/issues/360)).
- **A sync's progress in the Android notification.** The notification follows the running job once a second: its name, the stage while it reads, done of total with a bar and the percentage, the speed and the files a second. Further jobs show as +1 more, and a run waiting its turn says so. Thanks to @zaneduffield for the idea ([#361](https://github.com/junkerderprovinz/arrowloop/issues/361)).
- **Follow a run's log, and copy, save or share it.** Run log in a job's menu opens the run that is going, or the last one, and the window follows it file by file until it ends, counting its time. It writes the run as plain text, with the job, start, end, run time and outcome at the top and a line for each file. The web interface copies it or saves it as a text file. On the phone every run in the job's recent runs opens the same window, a running run carries its badge in the run list, and the log goes to the share sheet. Thanks to @NearestWater262 for asking ([#342](https://github.com/junkerderprovinz/arrowloop/issues/342)).
- **Edit list files in ArrowLoop.** A shared list that comes from a text file gets an Edit button in the Shared lists card on the Sync tile and on the phone's Sync screen. A save checks every line and points to the first one it cannot use, and the next run goes by the new list. The line under the list names the file's full path.
- **Update now restarts into the new version.** Once a check finds a newer release, Update now on the Version card installs it and the desktop app starts again in the new version, also with automatic updates switched off. On Windows the installed copy goes through the installer's update task, so after that task's first run Windows no longer asks for an administrator. The update note and the Version card offer Restart now while an update waits, and the run log names each run that quitting stopped.
- **A ground tone.** Under Look, the ground tone gives every surface a touch of colour. It follows the accent until you give it a colour of its own, and its strength goes from Neutral to Strong, on the web and on the phone.
- **Lightning in the crypto window.** It sits under Bitcoin and takes a Lightning address, which your wallet resolves by itself.

## ⚡ Improved

- **Every step of a run has a name.** The job page, the tray and the phone name the step above the count, such as Copying files or Noting files already the same on both sides. That last step is the one that looked like a second comparison: files that are already alike get a record one by one, with nothing to send. A count that runs past its estimated total shows as a plain count. Thanks to @NearestWater262 and @zaneduffield for the reports ([#348](https://github.com/junkerderprovinz/arrowloop/issues/348), [#363](https://github.com/junkerderprovinz/arrowloop/issues/363)).
- **First runs over matching sides go faster.** Files both sides already hold are noted several at a time, as many as the job's transfers, so a first run between two clouds no longer waits hours on round trips. The comparison skips the checksum when one side cannot give one, and two sides on different machines read their checksums at the same time. Thanks to @zaneduffield and @NearestWater262 for the reports ([#363](https://github.com/junkerderprovinz/arrowloop/issues/363), [#343](https://github.com/junkerderprovinz/arrowloop/issues/343)).
- **The run log shows the listing and the comparison.** Each side gets a line with its file count and how long it took to list, the comparison gets a line when it starts and when it ends, and each file read for a checksum says how long that took. The phone names the file being compared, and a file that was written to while it was copied gets a line of its own. Thanks to @NearestWater262 for the report ([#357](https://github.com/junkerderprovinz/arrowloop/issues/357)).
- **A lost connection is waited out.** When a step loses the connection, the other transfers hold while one tries again with growing pauses, and once the line is back the run picks up where it broke off. A stalled transfer to a server or share is given up after one minute, where it used to take five. The run log says when the connection went, each try, and when it came back or why the run stopped. Under Transfer, each job sets how often a run tries again and the longest pause between two tries. Unless you change it, that is six tries up to a minute apart. Thanks to @NearestWater262 for the idea ([#350](https://github.com/junkerderprovinz/arrowloop/issues/350)).
- **The relay card names the project relay's limits and today's use.** The relay card and the Paired device target say that the project relay carries up to 5 MB/s and 2 GB a day for each group of paired instances, so you know before a large sync, and the card shows how much the group used today, such as Today 0.8 GB of 2 GB. A paired device that answers only through the relay is marked Only through the relay, and the target test checks that files get through too and says whether the daily limit or a missing direct path keeps them out. Thanks to @NearestWater262 for suggesting it ([#322](https://github.com/junkerderprovinz/arrowloop/issues/322), [#351](https://github.com/junkerderprovinz/arrowloop/issues/351)).
- **The phone tells you why it last closed.** The System log card names the last time Android closed ArrowLoop in plain words, such as when it stopped responding, and Details holds the last five along with the engine's log from before. The bug report lists the newest three, with paths and addresses taken out. Thanks to @NearestWater262 for asking ([#345](https://github.com/junkerderprovinz/arrowloop/issues/345)).
- **GlimStone 5.1.1 in the web interface and on the phone.** The automatic backups card and the relay card come from GlimStone, and the relay card's route picture draws ArrowLoop's logo for both instances. A hint inside a card can be closed, and Show again under Look brings it back. A backup folder ArrowLoop cannot write to shows the reason under its field, and status words read more clearly on their coloured grounds. The donate windows stay centred however far the page is scrolled, More is a neutral button that stands left of Run now on every job and group heading, and the add window stays wide. Ether's tile in the crypto window lights in Ether's blue. Status badges drop their dot, and every finding on Anomalies and in History gets a card of its own.
- **Windows and cards make more room.** Each target card has its own add button, the window for sharing a folder and the target window are wide enough for every row to keep its line, and the fortress card is back on the Pairing tile next to the group it takes along. On the phone the run log stacks its lines.
- **More of ArrowLoop in your language.** The hints of the common target fields, the target name examples, the colour names and the phone's notifications are translated into every language. A system set to Norwegian Bokmål opens in Norwegian, and sentences with a count read right for one.
- **The desktop and phone apps are built with Go 1.27.5.** It fixes security flaws in Go's `net/http`, `encoding/json` and `mime` packages. The web interface and the phone app also take the latest minor releases of their libraries.

## 🐛 Fixed

- **The phone no longer freezes after the screen was off.** With the screen off, every progress event still queued work for the screens, and the first frame back ran all of it until Android said ArrowLoop was not responding. The phone now rests its event stream in the background and reads what it missed when you come back. Thanks to @NearestWater262 for the report ([#345](https://github.com/junkerderprovinz/arrowloop/issues/345)).
- **The transfer speed stays on screen.** Google Drive and other clouds take a file in chunks, so the byte count climbs in steps, and the speed fell to nothing between two of them. It is now measured from step to step, and a slow line to such a cloud no longer counts as a stall. Thanks to @MosBee1 for the report ([#356](https://github.com/junkerderprovinz/arrowloop/issues/356)).
- **Runs to a paired device keep going.** A paired device takes two uploads at a time, and the third and fourth file waited for a slot with nothing moving, so the run gave them up as a dead connection and stopped as unreachable. A device that drops off the network is waited for, so each file no longer fails on its own, and a run says plainly when the relay's daily limit or a relay too old for files keeps them out. Thanks to @NearestWater262 for the report ([#351](https://github.com/junkerderprovinz/arrowloop/issues/351)).
- **Android/data and Android/obb no longer fail a job on an SD card.** ArrowLoop passes over both folders without opening them, and files an earlier run carried out of them stay on the other side. A file the card lists and then will not open counts as one ArrowLoop may not access, and when such a file is left twice, the warning names Ignore files ArrowLoop may not access as the switch to turn on. Thanks to @NearestWater262 for the reports ([#358](https://github.com/junkerderprovinz/arrowloop/issues/358), [#334](https://github.com/junkerderprovinz/arrowloop/issues/334)).
- **Ignore files ArrowLoop may not access covers folders too.** A folder the job may not list, such as another app's folder on a phone, no longer fails every second run with the switch on. The run leaves it alone on both sides and lists it with the reason.
- **Spaces around a server or user name no longer break the sign-in.** A phone keyboard often adds a space after a word, and an SMB server then refused the user. ArrowLoop drops spaces before and after the server, port, user and domain of a target, and keeps passwords exactly as typed.
- **Hidden folders on a target stay hidden.** The folder picker listed folders such as `.config` on an SFTP target with Show hidden folders off. It hides them on a target as it does on the device. Thanks to @NearestWater262 for spotting it ([#341](https://github.com/junkerderprovinz/arrowloop/issues/341)).
- **Google Drive keeps its sign-in.** A target with its own client secret but no client ID, or the other way round, worked until the first token ran out, and then the provider refused to renew it. The target window says the two go together and saves only both or neither, and a refused renewal asks you to sign in again. Thanks to @zabrowarnyrafal for the report ([#362](https://github.com/junkerderprovinz/arrowloop/issues/362)).
- **Links open in the desktop app on Linux and macOS.** The Help buttons on the Info tile and every other link did nothing in the Flatpak and the other Linux and Mac builds. Thanks to @NearestWater262 for the report ([#347](https://github.com/junkerderprovinz/arrowloop/issues/347)).
- **Renames, excludes and nested jobs no longer cost files.** A file renamed over another is copied across, so the file it replaces keeps a version. An excluded folder renamed only in case stays excluded, and a rename without a checksum in the record no longer trips the brake for mass deletions. Two jobs that share a record database or copy a folder into each other are refused, and a job passes over another job's trash and old versions inside its folder.
- **Move jobs take off what is already across.** Switching a job to Move takes the files it copied earlier off the source, and a file the destination already holds comes off the source without being sent again.
- **Watching jobs catch changes made during a run.** A file saved while the job ran, or just after, waited for the schedule. The job now runs once more after the run. On Windows, a change reported at the watched folder itself is no longer dropped by an exclude such as `.*`, and a watched drive can be removed safely.
- **Settings backups restore more reliably.** A restore checks the backup's targets before it replaces anything, and targets with a space or a name such as Büro(alt) come back. The phone puts its own backup back in one step, a restore works when the current settings file does not load, the bandwidth limit applies right away and each job keeps its record database. A backup made while the clock ran ahead no longer pushes out the newest one. The phone's automatic backups card and its history card read the settings again after every import, so a change on them no longer writes the old backup folder back ([#340](https://github.com/junkerderprovinz/arrowloop/issues/340)).
- **Your edits stay.** A save in the web interface writes over the settings file as it is now, so a job or setting changed elsewhere in the meantime is kept. A job's last typed change is saved when its screen closes, and a job name, the instance name or the relay address no longer jumps back while you type.
- **Paired instances keep each other up to date.** Leaving a group tells the other instances, and each shared folder keeps its name for good, so a second folder with the same name no longer takes over its jobs. The desktop and phone apps announce their new address after a network change, a device on an older ArrowLoop asks for an update where it showed a raw error, and a fortress on a relay that ArrowLoop serves lets all its keys in.
- **Groups and automations start what they should.** A group waits for a job that is already running, where it used to fail it, a second start of a running group is turned away, and an automation start that comes in just as a run ends is taken on. A stopped run counts as stopped, neither failed nor finished, and a run the network cut short no longer counts as a success.
- **The phone app gets file access on Android 10 and sleeps without jobs.** Android 10 grants file access through its own dialog, a phone without jobs no longer wakes ArrowLoop every quarter hour, the progress bar stays when you come back to the app and the notification shows up at once. A paused job's running run can be cancelled from the job's screen.
- **Commands and autostart behave on Windows.** A command before or after a run starts without a console window, a command of several lines runs every line, and the autostart switch matches what Task Manager shows. Ignore files ArrowLoop may not access works on a Windows in another language too.
- **A job without a trash leaves no `.arrowloop` folder.** Before an automatic run, and when you check a job, ArrowLoop writes a small test file into `.arrowloop` to make sure it may write to each side. With A trash can on every page switched off, the folder stayed behind once the file was gone. It is removed along with the file, unless the job keeps old versions there.
- A second copy of the desktop app started with a configuration of its own leaves the autostart entry to the main copy.
- A bug report leaves your home folder out of every setting, and the background service on Linux and macOS starts with a configuration path that holds a space.
- A grouped job list stays as wide as the page when a failure line is long.
- Reading a run's speed at the moment a transfer fails is safe in rclone now. ArrowLoop builds rclone from a fork that carries the fix ([rclone#10329](https://github.com/rclone/rclone/issues/10329)).

## 3.2.0 - 2026-12-06

ArrowLoop 3.2.0 syncs with the folders of a paired device, gathers jobs in groups, keeps the install's key in the system's key store and seals the sign-in, the pairing and the VPN logins with age.

## ⚠️ Before you update

- **A desktop configuration folder copied to another computer or user account leaves its key behind.** If it holds a pairing, a VPN login or a password, ArrowLoop refuses to start there and names the file that needs the old key. Deleting that file lets it start, and you pair or set up the VPN again.

## 🔒 Security

- **The desktop and Android apps keep the install's key in the system's key store.** A copy of the configuration folder no longer opens the pairing, the VPN logins or the password: at the next start the key moves from `app.key` into Credential Manager, the Keychain, the Secret Service or the Android Keystore, and it stays in the file only where no key store answers. The container and the command line keep `app.key` and `ARROWLOOP_APP_KEY` as before.
- **Calls between paired devices are sealed with age to the one device they are for.** Each device has its own age key with post-quantum hybrid keys (ML-KEM-768 with X25519), made from the key it already has, so nothing has to be paired again. Devices on an older version keep working with it.
- **The sign-in, the pairing and the VPN logins are sealed with age.** They are sealed to a post-quantum hybrid key made from the install's key, so that key alone still restores everything. Files an older version wrote are sealed this way at the first start, and an older version cannot open them afterwards.

## ✨ Added

- **Sync with a paired device's folders.** One paired ArrowLoop shares a folder from the Targets tile, read only or read and write, and another picks it under Targets, Connect storage and clouds, Paired device. Servers, the desktop app and the phone app work both ways. The device that shares checks every request against its own list and refuses paths that lead out of the folder. Thanks to @NearestWater262 for the idea ([#322](https://github.com/junkerderprovinz/arrowloop/issues/322)).
- **Files take the shortest way between paired devices.** They go directly on one network or over Tailscale, NetBird, WireGuard or Yggdrasil, and through the relay of the pairing when nothing else connects the two, sealed with the keys of both devices. The project relay carries up to 5 MB/s and 2 GB a day for each group, and a relay of your own sets no limit. Paired devices tell each other their Yggdrasil address, and a device at home without Yggdrasil takes the home address right away.
- **The desktop and phone apps listen for their group.** Once they are in a group they take the group's calls on port 8423, or on a free port when another program holds it, and nothing else. Windows may ask once whether ArrowLoop may take connections.
- **The settings backup carries the install's key, behind a password if you want one.** Export settings asks for a password, which can stay empty, and locks the key in the file with age when you give one. Importing asks for it again, and a fresh install takes the key over at its next start, so a pairing, a VPN login or a password copied over from the old install opens there. The export wants a recent sign-in, as showing the pairing phrase does, and the phone asks for its lock. Backups from earlier versions import as before.
- **A job can start another once its run ends well.** Pick it under Then start in the job window, and files can go from one drive to another and only then on to the cloud. A run that fails or is stopped ends the chain, and on the phone a wake-up runs the whole chain before the phone sleeps again. Thanks to @rassimfaskhutdinov for the idea ([#327](https://github.com/junkerderprovinz/arrowloop/issues/327)).
- **Job groups.** Jobs can share a group with a name and a colour, and Run group starts all of them. A group is one card that folds away and says how its jobs stand, with each job as a card inside it. Jobs and groups move by a held press, a colour can be any you mix, and the phone has groups too. Thanks to @rassimfaskhutdinov for the idea ([#327](https://github.com/junkerderprovinz/arrowloop/issues/327)).
- **Filter and sort the job list.** Filter and Sort sit beside More. The filter narrows the list by part of a name and by the colours your jobs and groups wear, and Sort orders it by last run, next run, newest or name. Each browser and each phone keeps its own choice ([#327](https://github.com/junkerderprovinz/arrowloop/issues/327)).
- **Keep symbolic links** in the job window copies a link in a local folder or on an SFTP server as a link to the same path, also between two SFTP servers. Until rclone takes the change ([rclone#9983](https://github.com/rclone/rclone/pull/9983)), ArrowLoop builds rclone from a fork that carries it.

## ⚡ Improved

- **Clearer Settings.** Shared folders moved to the Targets tile and the fortress to its own card under Integrations, so the Pairing tile is about pairing alone. Without a password, Two-factor, Passkeys and Sessions still show their buttons, greyed out with the reason. Empty cards are lower, and one with a button shows its text in the middle of the card.
- **GlimStone 5.0.5 in the web interface and on the phone.** A disabled button no longer lights up under the pointer, and in a Windows contrast theme it stays grey and the busy ring shows. The crypto donation window shows each coin as a square tile with its mark, and the chosen network's address as a QR code ([#336](https://github.com/junkerderprovinz/arrowloop/issues/336)).
- **One switch for updates.** The Info tile keeps Update automatically and drops the switch that only looked for new versions, since Check for updates does that. In a container or a server install the switch stays greyed out and says why.
- **age in the Components card.** The Info tile lists the version of age that ArrowLoop is built with, next to rclone, and its (i) says what age seals.
- **The phone tells you when a job asks for less than fifteen minutes.** Android wakes ArrowLoop at most every fifteen minutes, so the Every field says so under the number when it is set shorter ([#324](https://github.com/junkerderprovinz/arrowloop/issues/324)).
- **Flatpak copies installed from a release file get updates.** The `.flatpak` files carry the Flatpak repository and its key, so `flatpak update` finds new versions for them too. Each release also carries `arrowloop.flatpakref`, which installs ArrowLoop and adds the repository in one command ([#325](https://github.com/junkerderprovinz/arrowloop/issues/325)).
- **The folder picker shows its places as tiles and names a target that does not answer.** It gives up on a silent target after a while and says so, in the picker and at the job, where it used to wait or show an empty list. A target with neither a password nor a key says that it needs one. Thanks to @NearestWater262 for the report ([#333](https://github.com/junkerderprovinz/arrowloop/issues/333)).
- **The Components card lists ParleyPort and Yggdrasil** next to rclone and age. ArrowLoop is built with ParleyPort 1.4.9, whose groups reach the project relay over Yggdrasil.
- **Copy only says plainly that a deletion never carries over.** Use Mirror when a file deleted on one side should go on the other too. Thanks to @chau-intl for asking ([#335](https://github.com/junkerderprovinz/arrowloop/issues/335)).
- **A note about paired devices in the job editor.** On an instance paired with others, the job editor says how to sync with a paired device and opens the section of the manual about it. The note closes with its cross, and Show again under Look brings back every note you closed, on the web and on the phone. Thanks to @NearestWater262 for the question ([#322](https://github.com/junkerderprovinz/arrowloop/issues/322)).
- **A server that is gone gets one notification.** On a phone, a run that cannot reach its server waits quietly, as on mobile data with a NAS at home. Once such a job has missed its turn by more than Overdue after, two days by default, the phone says once that the job cannot reach its server and when it last synced, so a server that is gone for good does not go unnoticed. Thanks to @kdqic3 for the discussion ([#262](https://github.com/junkerderprovinz/arrowloop/issues/262)).
- **From the phone to a computer, in the manual.** The Android section explains how a phone syncs with a computer: the computer takes connections over SFTP or as a shared folder, the phone adds it under More, Targets, and a job joins a phone folder with it ([#322](https://github.com/junkerderprovinz/arrowloop/issues/322)).
- **Tor and SOCKS proxies, in the manual.** The Targets section explains how an SFTP or FTP target reaches its server through Tor or another SOCKS5 proxy, and why the other kinds of target take no proxy of their own ([#322](https://github.com/junkerderprovinz/arrowloop/issues/322)).
- **Yggdrasil in the manual.** [Syncing between two places over the internet](https://junkerderprovinz.github.io/arrowloop/installing/#syncing-between-two-places-over-the-internet) describes Yggdrasil next to Tailscale and WireGuard. It needs neither an account nor a forwarded port, and the section says how to keep the rest of the mesh away from your SSH server. Thanks to @NearestWater262 for the idea ([#322](https://github.com/junkerderprovinz/arrowloop/issues/322)).

## 🐛 Fixed

- **A phone whose Android Keystore lost the key starts over cleanly.** It used to draw a new key quietly and leave the pairing and the VPN logins sealed under the old one. It now moves them aside, starts with a new key and tells you once to set up the pairing and the VPNs again.
- **A device joining a group no longer waits when a member leaves.** If a member left the group while it was being asked about the newcomer, the join hung until the 15 second timeout, and so did every device behind it. With ParleyPort 1.4.9 the join goes on straight away.
- **Every N counts from the last run.** A job set to run every few hours counted from whenever ArrowLoop last set up its schedule, so opening the app, restarting it or saving a job pushed the next run back, and the job card showed the later time. The interval now counts from the end of the last run, and a turn missed while the computer was off keeps the same rhythm. Thanks to @Franzl123 for the report ([#323](https://github.com/junkerderprovinz/arrowloop/issues/323)).
- **A VPN without internet no longer fails the sync.** On a phone, a job that goes through a VPN reported a failed sync whenever the tunnel could not connect, as on a wifi without internet. Such a job now waits quietly, like a job whose server is out of reach, and the phone tells you once if it stays that way for longer than Overdue after. A VPN provider that refuses the login is still reported straight away. Thanks to @kdqic3 for the discussion ([#262](https://github.com/junkerderprovinz/arrowloop/issues/262)).
- **Targets at an IPv6 address connect.** An SFTP, SMB or FTP target whose host was a bare IPv6 address, such as a Yggdrasil one, failed with "too many colons in address". ArrowLoop puts such an address in brackets before it reaches rclone, so these targets connect and their connection test reads the host key as usual.
- **An SFTP target behind a SOCKS proxy passes its test.** Testing or saving an SFTP target with a SOCKS5 proxy read the server's host key over a direct connection, so a server that only the proxy can reach, such as a `.onion` address behind Tor, failed with "no such host". ArrowLoop reads the host key through the proxy too. Thanks to @NearestWater262 for asking about Tor ([#322](https://github.com/junkerderprovinz/arrowloop/issues/322)).
- **Ignore files ArrowLoop may not access works on a Mac too.** Between two folders on the same Mac, macOS reported a file ArrowLoop may not read only as "errno -1", so the option did not recognise it and the job failed once the file had been left twice. ArrowLoop now opens the file itself to find out, and the reason in the run's list says access was denied.
- **The Info tile names the right place for updates.** A Flatpak said its updates came from Flathub, where ArrowLoop is not listed. It now says Flatpak and has a button to the repository's commands in the manual. The web interface of a phone engine names no store, since it cannot tell which one installed the app ([#325](https://github.com/junkerderprovinz/arrowloop/issues/325)).
- On the phone, the Show and Review buttons in Waiting for you no longer run into each other ([#328](https://github.com/junkerderprovinz/arrowloop/issues/328)).
- **A job on a phone's storage root runs past Android/data and Android/obb.** On an SD card Android hides other apps' folders there, and on the internal storage it refuses them, so the job stopped with "A folder the job needs does not exist". ArrowLoop passes over both. Thanks to @NearestWater262 for the report ([#334](https://github.com/junkerderprovinz/arrowloop/issues/334)).
- **Watching jobs run when a new photo wakes the phone.** With the app swiped away, the wake-up for a new photo ran only the jobs whose schedule had come round, so a watching job waited for its next turn ([#324](https://github.com/junkerderprovinz/arrowloop/issues/324)).
- **A job whose one side lies inside the other is refused.** Each run would copy its own copies into itself one folder deeper. Excluding the inner folder lets such a job run.
- On the phone, the password sheets and the colour picker stay above the keyboard, and the colour picker's hex field takes typing.
- On the phone, a run stopped before it compared anything no longer says "Already identical on both sides: 0", and the storage roots are called Internal storage and SD card in the history instead of "0".
- The SFTP password hint, the message for a missing backup file and the names of the accent colours appear in your language.

## 3.1.0 - 2026-12-01

ArrowLoop 3.1.0 reads shared lists from text files, lets a target carry its own rclone flags, can leave files it may not access out of a run's result, imports FolderSync's database backup and gives the job window a new look.

## ⚠️ Before you update

- **A settings file in which a job uses a list from the `lists` folder does not load in older versions.**

## ✨ Added

- **rclone flags for a target.** Other settings in a target's form ends with rclone flags, a line written as on rclone's command line, such as `--disable-http2` or `--tpslimit 4 --timeout 2m`. The flags apply to that target alone, in every job and in the connection test, on the web and on the phone. Only network flags are accepted, and saving names the reason for any other. `--bwlimit`, `--http-proxy` and `--no-check-certificate` stay with ArrowLoop's own settings. rclone.conf keeps each flag as an `override.` key, so rclone's command line uses them too. Thanks to @cpumask for the idea ([#304](https://github.com/junkerderprovinz/arrowloop/issues/304)).
- **Shared lists from text files.** Every `.txt` file in the `lists` folder beside `arrowloop.json` is a shared list named after the file, so the exclude files of an rsync script can stay where they are. Each line is one pattern written the way rsync reads it, and ArrowLoop widens it to match the same files. The interface shows these lists but leaves editing them to the file. Thanks to @NearestWater262 for the idea ([#305](https://github.com/junkerderprovinz/arrowloop/issues/305)).
- **A file ArrowLoop may not access can stop failing a run.** With Ignore files ArrowLoop may not access switched on under Syncing in a job, on the web and on the phone, a file without read or write permission no longer fails every second run. ArrowLoop still leaves it alone and lists it in the run with the reason, and every other reason fails the run as before. Thanks to @NearestWater262 for the idea ([#306](https://github.com/junkerderprovinz/arrowloop/issues/306)).

## 🎨 Design

- **A new look for the job window.** A job's two sides stand above the window's card as cards of their own, joined to the direction switch by rails, with a dot where files leave and an arrow where they arrive. A light runs the way the files go as the window opens and whenever you change the direction. The name, the schedule, Advanced and the buttons sit in the card below, and Save is the window's only accent button. On the phone the job screen also starts with the two sides and the direction, with the name and the schedule under them. Left and right keep their places in right-to-left languages, in the window and in the job lists.
- **Pages and settings line up.** The side bar, the settings tiles and the first card of every page start on one top line, and a long page scrolled to its end stops on the side bar's bottom line. The side bar, the settings list and the page keep the same gap between them on every page.
- **Empty cards are quiet.** An empty card shows a glyph and a short title in muted grey, with no tile behind the glyph and no how-to under the title, so a page of empty cards no longer reads like a page of warnings. The jobs card on the overview leaves adding a job to the button in the action bar. The phone's empty cards drop the tile behind their glyph too.
- **The side bar catches the light.** With Lighting on, the side bar gets the same lit edge as the cards beside it. Before, it looked flat at every level.
- **ArrowLoop follows GlimStone 5.0.3 on the web and on the phone.** The text under Advanced starts where its label does, so its groups line up with the ones above it. In Dark and OLED a quiet button in a window, such as Manage lists, now stands out from the window behind it.

## 🐛 Fixed

- **Plain names hide folders at any depth.** An exclude such as `Cache` or `GPUCache` hides every folder of that name and its contents at any depth, the way rsync reads it. Before, that only worked at the top of a job, and deeper down the files inside kept syncing. A pattern ending in `/**`, such as `**/Cache/**`, hides the folder it names as well, so a job that carries empty folders no longer recreates it empty on the other side. A trailing slash names a folder the way it does in gitignore, so `Cache/` and `**/Cache/` work too. Nothing in those folders is deleted on either side. Thanks to @NearestWater262 for the report ([#308](https://github.com/junkerderprovinz/arrowloop/issues/308)).
- **Symbolic links no longer fail a job.** A folder with symbolic links, sockets or pipes failed from its second run on with "Some files could not be carried in two runs in a row", although nothing had gone wrong. ArrowLoop still lists these entries in the run as left alone, and a run fails only when it has to leave the same file for later twice in a row. Thanks to @NearestWater262 for the report ([#307](https://github.com/junkerderprovinz/arrowloop/issues/307)).
- **Check trusts what a run agreed on by content.** When both sides held the same file with different times, for example from an earlier copy that kept no times, a run took them as equal by their checksums, but Check without checksums compared the times and reported two different versions. Check now uses the checksums the run recorded ([#307](https://github.com/junkerderprovinz/arrowloop/issues/307)).
- **Files reach a destination that refuses their owner.** With Carry permissions and ownership on, every file owned by root or another group failed with a chown error when ArrowLoop ran as a Flatpak or wrote to a drive that keeps no owners, and from the second run on the whole job failed. Such a file now goes across without its owner. Moving a file another user owns into the trash or among the kept versions works as well. Thanks to @NearestWater262 for the report ([#307](https://github.com/junkerderprovinz/arrowloop/issues/307)).
- **Notifications say why a job fails.** The desktop app's note about a job that keeps failing gives the reason in the words History uses, and the phone's failure notification says what was refused and where. When a run cannot list one of its sides, History and the job card name that side, where "list local" named neither. Thanks to @NearestWater262 for the report ([#307](https://github.com/junkerderprovinz/arrowloop/issues/307)).
- **Import reads FolderSync's database backup.** FolderSync writes its JSON export only in the Business edition, so Import takes the zip that Backup database writes in every edition, or the foldersync.db inside it. For a backup made with a password, Import asks for a new one without. Thanks to @bege10 for the report ([#310](https://github.com/junkerderprovinz/arrowloop/issues/310)).
- **The phone stays quiet while the server is out of reach.** A phone on mobile data has a network but often cannot reach a NAS at home, and each scheduled wake-up then posted a failure notice. ArrowLoop now holds such a run quietly, as it does without a network, and tries again at the next wake-up. Runs against a server that stays away still fail in History, and after a few in a row the job is flagged as failing. A refused or timed-out connection is also recognised in any system language, so on a Windows set to German, History and the job card name it instead of showing the raw error. Thanks to @kdqic3 for the report ([#262](https://github.com/junkerderprovinz/arrowloop/issues/262)).
- **Test connection uses an edited target's saved secrets.** For a target with a name of its own, Test connection sent a placeholder in place of the saved client secret and token. Google Drive cannot read that, so the test failed until both were typed in again. Thanks to @zabrowarnyrafal for the report ([#319](https://github.com/junkerderprovinz/arrowloop/issues/319)).
- **Saving keeps the token a test refreshed.** Box and Jottacloud hand out a new token when Test connection signs in, and Save kept the old one the test had already used up. With rclone flags in the form, Jottacloud's login token was also traded a second time. Save now keeps the token the test got ([#319](https://github.com/junkerderprovinz/arrowloop/issues/319)).
- **The phone checks a target again once it is saved.** Before, an edited target kept showing the badge and size from before the edit ([#319](https://github.com/junkerderprovinz/arrowloop/issues/319)).

## 🌐 Translations

- **Every new text is in all 42 languages.**

## 3.0.0 - 2026-11-29

ArrowLoop 3.0 moves to GlimStone 5. The app has a new look with lighting and line icons, works with or without cards, and opens a new job as a short window. Every job now carries all of its own settings, so the global sync settings are gone. A job can include shared lists as well as exclude them, History shows what each run transferred, there is a system log, and a rooted phone can copy from its whole file system.

🎉 **ArrowLoop is on Google Play.** Anyone can install the phone app from the store now, and each new release reaches Play together with the one here. Thank you to everyone who kept it installed through the closed test, used it for real and told me what broke. You got it there.

## ⚠️ Before you update

- **The global sync settings are gone, and every job keeps their values.** On its first start, ArrowLoop writes the values of the `defaults` block into each job that left them unset, saves the settings file without the block, and puts the file as it was into the automatic backups once. Your jobs run as before. If the automatic backups can't be written, the file stays as it is and the jobs keep their values from the block until a backup can be made. A new job starts from the usual values, and Duplicate copies a job you already set up.
- **A settings file in which a job includes a shared list does not load in 2.9.0 or older.**

## ✨ Added

- **A short New job window.** Add a job asks for the two sides, the direction and the schedule, and names the job after the folder you picked. Everything else waits under Advanced, which is open when you edit a job. The phone's new job screen works the same way.
- **With or without cards.** Layout under Settings › Look shows the settings as tiles on cards, which you can drag into your own order and put back with Reset, or as one grouped list without cards, with the jobs as compact rows. A job view you picked by hand stays as it is.
- **Lighting and line icons.** Lighting on the Look page gives cards and buttons a light edge or a glow, and Icons draws the icons filled or as lines, on the web and on the phone.
- **Every job action in More.** On a job's own page only Run now stays in view. Pause, Edit, Duplicate, Preview, Check this job, Find duplicates, Open this job's trash and Remove are in its More menu, in the same groups as on the Jobs page, and Preview and Check this job start right there in their cards. Both menus come from one list, so they stay alike. The phone's job screen has the same More menu, and Find duplicates is new on the phone. Thanks to @danpeig for the idea ([#298](https://github.com/junkerderprovinz/arrowloop/issues/298)).
- **Shared lists to include.** A job can take the files a shared list names as well as keep them out, so one list of photo types can feed the photos job and stay out of every other job. A job whose included lists are all empty takes no files instead of all of them, and its badge says "Takes no files" and why. Thanks to @danpeig for the idea ([#280](https://github.com/junkerderprovinz/arrowloop/issues/280)).
- **Shared lists right in the job form.** Pick the lists to include or exclude from a dropdown, where each pick stands as a tag, or from a sheet on the phone. Each picked list shows its patterns under the dropdown, and an edit is saved to the list once the form has said how many jobs it changes. New list starts one from the dropdown, and Manage lists opens the lists in a window over the form, so the picks you haven't saved stay.
- **How long runs are kept.** The History card on the General tile, and in the phone's settings, keeps runs for a number of days or for ever, and Delete removes the older ones at once instead of waiting for the daily trim. Each job keeps its last run. Thanks to @danpeig for the list of wishes ([#279](https://github.com/junkerderprovinz/arrowloop/issues/279)).
- **How much each run transferred.** History, the job page, the run window and the phone's run lines show what a run copied, such as 2.2 GB. Older runs get the figure from their entries the first time the new version opens the log.
- **A system log.** The System log card on the General tile, and in the phone's settings, lists errors from outside the runs, newest first: what rclone reported, servers ArrowLoop couldn't reach, and trouble with Fortress, Pairing and Notifications. An error that comes again right away counts up on its line, passwords and tokens are left out, and old lines go with old runs, 500 at most. Thanks to @danpeig for the idea ([#279](https://github.com/junkerderprovinz/arrowloop/issues/279)).
- **The whole file system of a rooted phone.** Switch on Whole file system under Settings › Root and Shizuku, and every folder shows up as a target called Root, read through su the way root sees the phone, so the folders of every app under /data/data are there too. ArrowLoop only reads there: a job can copy from Root to a folder of your choice, and a job or a new folder that would write to Root is refused with the reason. Links are not followed, and /proc, /sys and the kernel's other folders are left out. Thanks to @AliNouhpisheh for the request ([#276](https://github.com/junkerderprovinz/arrowloop/issues/276)).
- **Run a job at start only when it is due.** At program start in the job window has a third choice, When due, which runs a job at start only if its schedule came round while the program was off, the way `run-due` decides. The phone app already catches up on due jobs whenever it wakes, so its job form says that instead. Thanks to @danpeig for the idea ([#286](https://github.com/junkerderprovinz/arrowloop/issues/286)).
- **Pick the target a wrapper is built on.** Target to wrap on Encrypted, Compressed, Alias and the other targets built on another one lists your saved targets by name with their rclone ID, and a field below it takes a folder in that target. Merged and combined targets add theirs one row at a time, on the web and on the phone. A wrapper saved with a target's name instead of its ID opens with the right target picked and is saved right the next time. Thanks to @danpeig for the idea ([#288](https://github.com/junkerderprovinz/arrowloop/issues/288)).
- **The rclone remote ID on a target's form.** A saved target's form shows its rclone remote ID with a button that copies it, on the web and on the phone. Thanks to @danpeig for asking for it ([#288](https://github.com/junkerderprovinz/arrowloop/issues/288)).

## 🎨 Design

- **Built on GlimStone 5.** Softer corners, the new clock face in the time picker, a selection filled with your accent colour, sub-cards that lie flat on their card, and one empty state for every empty list and card, on the web and on the phone. Each release in What's new stands on its own card.
- **A column for each figure of a run.** History and a job's page show copied, moved, removed, left for later, conflicts and transferred in columns of their own. Drag the edge of a heading to widen a column, and the browser keeps the widths and the order.
- **Root and Shizuku get a card of their own.** It shows how su and Shizuku answer and holds the switches for Android/data and the whole file system, and a dimmed switch says why. This phone keeps what works without either.
- **The phone's new-folder button says Create,** as the web picker does.
- **Delete and Save at the bottom of a job on the phone.** Editing a job ends with Delete and Save beside it. A saved job still writes itself as you go, and Save writes what is still waiting and closes the screen.

## ⚡ Improved

- **New targets get an ID of their own.** A new target's rclone ID is random, like a job's, so a target renamed from SFTP to CERN Particle Accelerator no longer keeps an ID that says SFTP. Targets you already have keep their IDs, since jobs and wrapped targets point at them. Thanks to @danpeig for the report ([#290](https://github.com/junkerderprovinz/arrowloop/issues/290)).
- **Removing a shared list changes nothing for its jobs.** A list that jobs still use asks first, and the jobs keep its patterns as their own. An empty list that is the only one a job takes files from can't be removed until that job gets another list or patterns of its own.
- **A large job needs less memory while it runs.** Each run held the job's whole record in memory, the files its exclude patterns leave out as well. ArrowLoop now drops those as it reads the record and keeps a name or hash that both sides share only once. For a job of 780,000 files, the record takes 103 MB instead of 431 MB, and the run peaks at about 0.9 GB instead of 1.2 GB.
- **Notifications and the bug report leave out more secrets,** such as tokens, signatures and passwords that a server's error quotes.
- **The settings search finds the shared lists under their old name,** Shared exclude lists, in every language.
- **A manual section on targets built on another target.** The manual explains how to set up Encrypted, Compressed and the others, how merged and combined targets work, and why a job points at the encrypted target and not at the folder under it. Thanks to @danpeig for asking ([#289](https://github.com/junkerderprovinz/arrowloop/issues/289)).

## 🐛 Fixed

- **An instance that never got through no longer says it waits for approval.** When two instances saw each other on the relay but none of their calls arrived, both showed the other as "Waiting for approval" and neither offered an Approve button. They now show "Not reached yet" and name the usual cause: the clocks of the two devices are more than two minutes apart, and the group drops every call from such a device. Thanks to @NearestWater262 for the report ([#300](https://github.com/junkerderprovinz/arrowloop/issues/300)).
- **Update now works in the desktop app.** "Update now" on the Version card and the restart button after an update answered "no such address" in the desktop app, because the app set up its updater after the addresses they call. Copies with Update automatically on still updated in the background and get this version on their own. Close ArrowLoop from the tray and open it again afterwards. With it off, download this version once from the releases page. Thanks to @ckoul for the report ([#287](https://github.com/junkerderprovinz/arrowloop/issues/287)).
- **A Compressed target without a level no longer hangs.** rclone opened such a target at level 0, so zstd waited forever on the first file it could compress and gzip stored everything uncompressed. A target without a level now gets the usual one for its mode, and a level the mode cannot take stops the run with a message naming the range. Thanks to @jnl-jj for the report ([#297](https://github.com/junkerderprovinz/arrowloop/issues/297)).
- **Copy buttons work when the web interface is opened over plain http.** Browsers only hand out the clipboard on https or localhost, so opened by its LAN address, as the Unraid WebUI link does, Copy the ID and the other copy buttons did nothing. They now fall back to the browser's older copy command: the rclone ID, a drive's job path, the docker run line, the pairing words and the donation addresses. Thanks to @danpeig for the report ([#299](https://github.com/junkerderprovinz/arrowloop/issues/299)).
- **A job can be pointed at a new Encrypted, Compressed or Archive target.** Choose a folder answered "directory not found" for a wrapper whose folder did not exist yet, and kept Use this folder and New folder greyed out. Such a target now opens as empty, so you can pick it or make a folder in it. Thanks to @danpeig for the report ([#289](https://github.com/junkerderprovinz/arrowloop/issues/289)).
- **An FTP target that lists hidden files has nothing to do on the second run.** With List hidden files switched on, the server gave the folder's times only to the minute or the day and ArrowLoop took them as exact, so every run after the first left all files alone and said they had changed on the server while it ran. ArrowLoop now reads the folder and each file of such a target the same way. Thanks to @Franzl123 for the report ([#285](https://github.com/junkerderprovinz/arrowloop/issues/285)).
- **A first start that was cut off no longer blocks every start after it.** When ArrowLoop was closed or lost power during its very first start, `app.key` beside the configuration could stay empty, and every start after that stopped with "the key has to be 64 hexadecimal characters". ArrowLoop now writes the key in one step, and two copies that start at the same moment share one key. An `app.key` left empty gets a new key as long as nothing was sealed with the old one yet, such as a password, a paired device or a VPN login. If something was, the start says what needs the old key.
- **Wide lists stay inside their card.** In a narrower window the columns of History and of a job's runs and files ran past the card's right edge. They scroll sideways inside the card now, and State, Run time, the figures and When are narrower, so more fits before it scrolls. On a small tablet the phone stacks a row's cells when its columns would not fit. Column widths you set yourself stay as they are. Thanks to @danpeig for the report ([#284](https://github.com/junkerderprovinz/arrowloop/issues/284)).
- **The time picker opens in front of the cards below it.** For Every day and Weekdays, the hour and minute lists opened behind the next card, such as Transfer in Settings › Sync. The job editor and the automatic backup use the same picker and are fixed too. Thanks to @ckoul for the report ([#283](https://github.com/junkerderprovinz/arrowloop/issues/283)).
- **Pairing holds up while another member reconnects.** Opening another app in the fortress, reading its status, or running or saving a job on another instance failed if that member had just reconnected, as it does right after a join or a rename. ArrowLoop now waits a moment for the member, also with a change such as Run now, and that change reaches the other side once, even when its answer gets lost on the way. A renamed instance no longer shows as gone for a few seconds.
- **A folder on the phone has to start with /.** A folder typed into a job's form on the phone, such as Pictures/Fotos, was saved as typed, and the job then looked for it inside ArrowLoop's own storage. The field now says that folders on the phone start with /, like /storage/emulated/0/DCIM, and Choose a folder picks one for you.
- **One tap is enough while the phone's keyboard is open.** A button right under a focused field, such as Save list or a VPN's Save, sat as a thin strip along the keyboard's edge, and the first tap only closed the keyboard. The page keeps the button above the keyboard, and the first tap goes through.
- **No drive dialog in a container.** The Docker image offered folders such as /root/.config as drives. A container binds its folders at fixed paths, so it no longer offers to register a drive, and one registered before can still be removed. Elsewhere on Linux the list holds only what is mounted under /media, /run/media, /mnt or your home folder. Thanks to @danpeig for the report ([#278](https://github.com/junkerderprovinz/arrowloop/issues/278)).
- **A side whose top the login may not write in.** At the root of an SFTP server, for one, ArrowLoop can't create the .arrowloop folder that holds the trash and old versions. A run that would delete there or keep an old version stops before it changes anything and says why, instead of leaving the files for later and failing from the second run on. If the job may delete there outright, switch off its trash.
- **Up from an SFTP or FTP home.** The folder picker opens at the login's home, and going up led back to the list of targets. It climbs on to the server's root.
- **The run log is trimmed everywhere.** Only `arrowloop daemon` trimmed it, so the desktop app, the phone and the container kept every run. ArrowLoop trims as it starts and once a day after, counted from the last trim, and gives the room back to the disk.
- **Google Play no longer leaves out phones without GPS or wifi.** The location and wifi permissions made Play hide ArrowLoop from devices without that hardware, and both are optional now.
- **The phone's run line names what a run left for later,** as the web's columns do.
- **The phone's run list on a tablet.** Beside the side bar, the column heads of the run list stood a little left of their columns. They stand over their columns again.
- **The App tab's Google Play button leads to the listing** instead of saying Soon.
- **The hint about shared lists names the Sync tile.** With no shared list yet, the job form sent you to a tile that is called Sync now.

## 🌐 Translations

- **New words in all 42 languages.** The short New job window and the Look page's layout, lighting and icons, the History card and the run columns, shared lists to include with their dropdown and window, the System log card, the Root and Shizuku card, the target picker, "Not reached yet" in Pairing, and the drive texts for systems without drive letters.

## 2.9.0 - 2026-11-24

The sign-in is new, with sign-in services such as Pocket ID, sessions that last through restarts and API tokens for dashboards and scripts. The phone gets the built-in VPN, which can leave out the wifi you trust, automation apps can start a job, and targets take any name.

## ✨ Added

- **Sign in through a sign-in service.** Under **Settings**, **Security**, **Sign-in services** you can add Pocket ID, authentik, Authelia, Keycloak, Kanidm, Zitadel or any other OpenID Connect service. Enter its address, client ID and secret, run the test sign-in, and from then on the sign-in page has a button for it. Who may come in is decided at the service.
- **API tokens.** A token that reads the status and log is all a dashboard such as Homepage or Homarr needs, and a token for everything opens the whole API for a script. Each one is shown once and lasts 90 days unless you choose otherwise. Your read tokens keep working as tokens that read the status and log.
- **Sessions you can see.** The **Sessions** card lists every browser that is signed in, and you can sign any of them out, or all the others at once.
- **The password check on changes.** Before a new passkey, token or sign-in service, and before showing the pairing phrase, ArrowLoop asks for your password when you signed in more than ten minutes ago, instead of signing you out. You can turn the question off.
- **`ARROWLOOP_PUBLIC_URL`.** The address you open ArrowLoop at through your reverse proxy, such as `https://arrowloop.example.com`. Passkeys and sign-in services need it, and the Unraid template has a field for it.
- **Start a job from Tasker or MacroDroid.** ArrowLoop is a Locale plug-in action: pick it in your automation app, then one job or All jobs. The run counts as one you started yourself and lands in History, and a start that cannot go through notifies you like a failed run. Each action carries a proof signed with a key only this install holds, so another app can at most repeat a choice you made. From Android 12 on, background starts go straight through only while battery optimisation is off for ArrowLoop. Thanks to @CN-Cai for the idea and the detailed request ([#267](https://github.com/junkerderprovinz/arrowloop/issues/267)).
- **VPN in the Android app.** Settings › Integrations sets up a VPN from your provider or from your own WireGuard config, and a job picks the tunnel it goes through, as on a server or the desktop app. The tunnel runs inside ArrowLoop, so it needs no root and no Android VPN slot.
- **No VPN on your own wifi.** On the phone, a VPN can leave out the wifi networks you trust, such as the one at home. Open **Wifi without VPN** from the shield button in its row, type a name or tap **Add the current wifi**, and runs on those networks connect directly. Android names the wifi only to apps with location access, so ArrowLoop asks for it with the first network, and timed runs while the app is closed need it all the time. Before a run goes direct, the engine checks that its traffic leaves by that wifi, so a phone that just left home stays on the VPN. Thanks to Andreas for the idea.
- **Update the desktop app from the Version card.** Once Check for updates has found a newer release, Update now fetches it at once and Restart opens the new version. The installed copy on Windows asks for administrator rights first.
- **Timestamp tolerance on the phone.** A job on the phone can set its own timestamp tolerance, like any other value it can take from the global sync settings.
- **Two-factor sign-in for Internxt.** Adding an Internxt target runs its sign-in and asks for the code when the account has two-factor login on. Thanks to @Zeitsperre for the report ([#257](https://github.com/junkerderprovinz/arrowloop/issues/257)).

## 🎨 Design

- **The sign-in page and the Security tile come from GlimStone 4.9.0.** The page has at most two buttons, **Sign in** and the sign-in service when one is on. Forgot password? is a plain link below them, a new password under twelve characters gets a quiet hint that a longer one is harder to guess, and your browser offers a saved passkey right in the password field.
- **Version, Components, Help and About.** The Info tile shows the app with its number, the update switch and where the updates stand in the Version card, and rclone, GlimStone and the installer move to the Components card. The card says "Not checked yet" until the first check, and the phone names the store it came from.
- **Target and folder, side by side.** The job form shows the target and the folder on it as two fields. Job cards, the folder picker and History show a side as the target's name and the folder, such as "Home Lab - Keller: home/a".
- **Notifications have a tile of their own.** The channels moved out of Safety net into their own settings tile. Thanks to @danpeig for the idea ([#254](https://github.com/junkerderprovinz/arrowloop/issues/254)).
- **Every VPN provider has its logo.** The tiles under Settings, Integrations and the rows of your VPNs draw each provider's own mark, and the Test, Edit and Remove buttons of a connected service use the same glyphs everywhere.
- **Tidier connection rows.** Buttons stand a step off the row, badges are a size smaller and move under a long name before it is cut, and wordmarks start where a symbol would.
- **Small touches on the phone.** The screen of your targets and the overview's card are called Targets, as in the menus, an empty trash shows no size, the overview leaves adding a job to the Jobs page, and the VPN line under a job turns into a warning only where its runs would fail. Thanks to @danpeig for the list ([#264](https://github.com/junkerderprovinz/arrowloop/issues/264)).

## ⚡ Improved

- **Staying signed in.** A sign-in lasts 30 days, or 7 without a visit, and an update or a restart no longer signs you out.
- **Your password, two-factor authentication and passkeys move along.** On the first start, ArrowLoop takes over what it kept in `security.json` and stores it in `signin.json`. Nobody has to sign in again or set anything up again, apart from the one sign-in a restart always cost.
- **Everything works without a password.** An install without a password answers on any host name, so a reverse proxy or a name of your own works straight away, and every route is open, from the settings backup and restore to emptying the trash for good. The Security tile says that anyone who can reach the address can then do everything, and a password puts all of it behind the sign-in again. Thanks to @danpeig for raising it ([#266](https://github.com/junkerderprovinz/arrowloop/issues/266)).
- **Any password length.** Setting or resetting a password takes any length. Below twelve characters the form suggests a longer one, but the choice is yours.
- **Ten recovery codes.** New recovery codes come as ten instead of eight. The ones you have keep working until you make new ones.
- **A stranger can no longer lock you out.** Wrong passwords make the next try wait a little longer instead of locking the address for a minute.
- **`ARROWLOOP_PASSWORD_HASH` still wins.** The password from the environment still beats the one set in the interface, and the sign-in page leaves out Forgot password? while it is set. A new hash signs out every browser at the next start.
- **`ARROWLOOP_HOSTS` can go.** It listed the names an install without a password answered on, and with that check gone it does nothing. You can remove it from your template or compose file.
- **Other fortress apps open from here without a password too.** The tab belongs to the browser that opened it, and the other app still asks for its own sign-in. When an older app turns down Open, the message asks for an update of that app instead of a password.
- **Name a target what you like, and rename it later.** Spaces, dashes, umlauts and emoji are all fine, so "OneDrive - Business" or "SFTP Home Lab" work as they are. Only an empty name is refused, and two targets can't share one. Behind the name every target keeps a fixed ID, which the jobs, the folder picker and rclone use, so a rename changes nothing in your jobs. Existing targets keep their old name as the ID, and older backups restore as before. Thanks to @danpeig for the request and for testing it so thoroughly on the phone ([#271](https://github.com/junkerderprovinz/arrowloop/issues/271)).
- **Less memory in the tray.** A copy started straight into the tray frees what the window used, and the tray icon only spins while a job runs. On Windows the app drops to a few megabytes once no window is open. Thanks to @danpeig for the careful measurements ([#256](https://github.com/junkerderprovinz/arrowloop/issues/256)).
- **A job's database is named after its id.** New jobs keep their records in `state/<id>.db`, and existing ones are renamed once on start, so renaming a job leaves no old name behind. Thanks to @danpeig for the suggestion ([#252](https://github.com/junkerderprovinz/arrowloop/issues/252)).
- **Run notes read as whole sentences.** Every note in a run's details is a full sentence, and a file put off as written while copied names what changed, such as its time before and after. A file that grows after its last read during a local copy counts as written during the copy too, instead of as a failed copy.
- **Dashboard labels.** Dashboards that read container labels list ArrowLoop with its name, logo and description on their own. Put the address in the template's Dashboard Link field to make the entry a link. The Unraid template and compose.yaml carry the same labels and the API token field.
- **Tighter checks on paths and addresses.** A state path in the configuration is held to the state folder, and the Linux desktop app reads memory map addresses at the width of the platform.
- **Weekly OS updates for the image.** The published container image picks up the base system's updates every week, between releases too.
- **The privacy policy covers the VPN.** It says what `vpn.json` keeps (your login, encrypted with this install's key, and the wifi networks without VPN), which providers ArrowLoop signs in to, and that the location access only ever reads the wifi's name. None of it reaches us.

## 🐛 Fixed

- **Signing out also ends the live updates.** A page left open after its sign-in ended, or after its token was revoked, kept getting job progress until it reloaded. It stops within a few seconds now.
- **The privacy policy covers sign-in services.** It says what ArrowLoop learns from a sign-in service and keeps in `signin.json`.
- **Two-way jobs onto a WebDAV share that keeps no file times.** Stalwart and similar servers give every file its upload time and keep no checksum. ArrowLoop took that time for a change and never recorded the files as synced, so each later run wanted to overwrite all of them and the change brake held the job. It now ignores the time where a side keeps none and compares the bytes instead. A stuck job settles on its next run without sending anything, and a first run onto a share with the same files no longer turns each into a conflict. Thanks to @speed47 for the report and the exact steps ([#274](https://github.com/junkerderprovinz/arrowloop/issues/274)).
- **A share that keeps old times no longer stops a job.** When one side has no checksum, as on an SMB share, and a file's times are far apart while its size matches, ArrowLoop compares both files byte by byte before refusing the pair. The same content is recorded and the job runs on, different content still stops the run. Thanks to @maxtesterr for the detailed report ([#260](https://github.com/junkerderprovinz/arrowloop/issues/260)).
- **Copies to MEGA are recorded.** MEGA keeps neither a file's modification time nor a checksum, so after an upload the time on MEGA is the moment of the upload. ArrowLoop put every finished copy off as written during the copy, until the job reported an error. On a target without times it compares the size, as rclone does, and a job stuck this way settles after one more run. Thanks to sipsip6770 on Discord for the very careful report ([#251](https://github.com/junkerderprovinz/arrowloop/issues/251)).
- **SMB shares through the VPN.** A job whose side is an SMB share, such as the NAS on a FritzBox, refused to run through the built-in VPN. ArrowLoop passes each SMB connection through the tunnel and only through it, so the share is not reached at all while the VPN is down. The Targets page, the target form and the folder picker also go through the VPN of the job on a target. An SMB target that signs in with Kerberos still cannot use the VPN. Thanks to a beta tester for the report.
- **WireGuard on Android.** A valid config failed its test on the phone and no packet left it, because WireGuard asked Android for a socket it does not give apps. The tunnel comes up without it, a device that still refuses gives its own reason, and a .conf saved with a byte order mark reads as well.
- **A saved WireGuard config shows that it is saved.** The config field came back empty, which looked as if nothing had been stored. It reads "Saved", on the web and on the phone.
- **No failure notices from a phone that was offline.** With wifi and mobile data off, for example in flight mode overnight, ArrowLoop holds the jobs that need a server and runs them at the first wake-up with a network. A run that loses the network partway counts as held, and the rest follows at the next wake-up instead of the job's next turn. Thanks to @kdqic3 for the clear description ([#262](https://github.com/junkerderprovinz/arrowloop/issues/262)).
- **ArrowLoop on Chromebooks from Google Play.** The Play version had the engine only for ARM, which Chromebooks with an Intel or AMD processor cannot run. It carries the x86_64 engine too, the same one the x86_64 APK has. A test runs the database under the system call rules Android sets for apps on x86_64, so a library update that brings back a forbidden call fails the build instead of the app.
- **The phone finds its microSD card.** The folder picker lists cards and USB drives under the name Android gives them, and leaves out "/", which Android does not let an app open. A refused folder says why instead of showing "HTTP 400".
- **Targets on the phone behave.** Save always answers, with the reason under the name field and next to the buttons when the engine refuses a name. A target on a phone folder stays in Targets after saving, and a rename changes the target you edited instead of leaving a copy without its passwords.
- **The phone's forms and History keep up.** A target you connect under More, Targets while the job form is open can be chosen right away, and History shows a new run by itself, also one that ran while the app was in the background.
- **History says which way a file went.** On the phone a copied file reads "Phone/Photos → NAS/Photos" with the names the job card uses, a file sent to the trash says on which side, and a renamed job keeps its rows. On the web a deleted or renamed file names only its side, and a moved file's arrow points the right way. Thanks to @danpeig for the report ([#250](https://github.com/junkerderprovinz/arrowloop/issues/250)).
- **A safer WebSocket library.** The notification channel for MQTT brings in gorilla/websocket, which made the mask of each outgoing WebSocket frame with a weak random generator (GO-2026-6278). ArrowLoop ships the fixed version in the container, the desktop app and the phone's engine.
- **AppImage on the download page.** The docs' download section lists the AppImages for x64 and ARM. Thanks to @danpeig ([#255](https://github.com/junkerderprovinz/arrowloop/issues/255)).
- **Badges keep their descenders.** A long label in a run's file list no longer loses the bottom of letters such as g and p.

## 🌐 Translations

- **Run notes in every language.** The notes in a run's details are translated in the web app and on the phone, with numbers and times in your locale. The red message above a job's runs names its files in your language too, and so does a sign-in refused when a target is saved.
- **New words in all 42 languages.** The sign-in and the Security tile, the automation picker and its failure notice, the WireGuard start message, the Wifi without VPN screen with its notes about location access, and the messages on a target's name field.

## 2.8.0 - 2026-11-20

ArrowLoop brings its own VPN, the desktop app takes commands for cron and the Task Scheduler and needs far less memory in the tray, a job can take only the files you name or leave new ones on the source for a while, Linux gets an AppImage, tablets get the desktop layout, Shoutrrr joins the notification channels, and a renamed job keeps everything it learned.

## ✨ Added

- **A built-in VPN for the jobs that want one, or several.** Pick your provider from tiles with their logos under Settings, Integrations, or paste the WireGuard configuration of a server of your own, then choose that VPN in a job. Each job only ever goes through its own tunnel, which runs inside ArrowLoop, so it needs no WireGuard on the machine and no extra rights in a container. A run whose tunnel does not come up fails, with nothing synced over your own connection.
- **The desktop app takes commands.** It understands the same commands as the command line, and `run-due` runs whatever is due and exits, so cron, a systemd timer or the Windows Task Scheduler can keep your jobs on schedule without the app staying open. Two copies never run the same job at once. Thanks to @danpeig for the idea ([#241](https://github.com/junkerderprovinz/arrowloop/issues/241)).
- **A job can take only some of the files.** Write patterns under Own inclusions, such as `*.tar.gz`, and the job syncs just the files that match. Every other file stays where it is on both sides, and your exclusions still apply. An import from FolderSync brings its include filters along. Thanks to @danpeig ([#159](https://github.com/junkerderprovinz/arrowloop/issues/159)).
- **Leave new files on the source for a while.** A one-way job can wait until a file is old enough before it moves it, so this week's photos stay on the phone while older ones go to the server. Thanks to @gplaza for the idea ([#238](https://github.com/junkerderprovinz/arrowloop/issues/238)).
- **One switch pauses every automatic run.** Pick "Pause automatic runs" on the Jobs page, on the phone as well, or switch it on at the top of Settings › Sync. No job then starts on its own, whether by schedule, a watched folder, a retry or a request from another app, until you resume. A run already going finishes, and you can still start any job by hand. Thanks to @danpeig ([#161](https://github.com/junkerderprovinz/arrowloop/issues/161)).
- **Shoutrrr as a notification channel.** One address such as `telegram://...` or `pushover://...` reaches Telegram, Pushover, Teams and more than twenty other services. It works on the server, the desktop and the portable version, and needs no Apprise server. Thanks to @danpeig for the idea ([#225](https://github.com/junkerderprovinz/arrowloop/issues/225)).
- **A WebDAV target can trust the certificate its own server made.** When a test fails because no known authority vouches for the certificate of a self-hosted Nextcloud, ArrowLoop shows the certificate's SHA-256 fingerprint and offers to trust it. From then on it accepts exactly that certificate for the target and refuses any other, so a swapped certificate stops the next run and the test asks again with the new fingerprint.
- **A kDrive target can start in the shared folder.** Under Other settings, an Infomaniak kDrive target takes a root folder: your private folder, the shared Common documents folder, or any other folder by its ID. Thanks to @DonEstefan ([#219](https://github.com/junkerderprovinz/arrowloop/issues/219)).
- **Hidden folders can be picked.** The folder picker has a switch "Show hidden folders", so a folder like .backup/arrowloop works for the settings backup, the automatic backup or a job. Thanks to @kdqic3 ([#221](https://github.com/junkerderprovinz/arrowloop/issues/221)).
- **An AppImage for Linux.** Next to the zip and the Flatpak there is one file for x64 and one for ARM64 that runs without installing, and the updater replaces that file itself. Thanks to @danpeig for asking ([#245](https://github.com/junkerderprovinz/arrowloop/issues/245)).
- **ArrowLoop has its own Discord server.** The Help card on the Info tile and on the phone sends questions and ideas there, right after GitHub.

## 🎨 Design

- **A tablet gets the desktop layout.** The app turns with a tablet, and held sideways from 840 dp of width it shows the side bar, the settings tiles and the wide lists of the desktop and container versions, with filters as a side panel and runs in a dialog. Phones stay upright. Thanks to @leonp5 ([#223](https://github.com/junkerderprovinz/arrowloop/issues/223)).
- **VPNs, targets and notification channels share one row.** Each connected service sits in a row with its logo, status and buttons, and a new channel is picked from tiles with their logos, like a target. A target whose automatic check fails shows "Not connected" with the reason, and a channel's settings open in their own window that saves as you type.
- **Every setting of a target has a proper name.** All of rclone's options carry a readable name in the target form, such as "Authentication URL", in all 42 languages. An empty field shows rclone's name in grey, and its default value is in its (i) bubble.
- **Inclusions and Exclusions read as a pair.** The job editor names its cards Inclusions and Exclusions, with Own inclusions and Own exclusions beside each other, on the phone too.
- **Whatever the pointer is over lights up in your accent colour.** Buttons, rows, menus and tiles take a soft tint of the accent under the pointer, a held button on the phone does the same, and placeholders and the focus ring are easier to see on every background.
- **The Jobs tab on the phone has its three actions side by side.** Pause automatic runs, Run all and Add stand as equal buttons at the foot of the list, and Stop all takes the place of Run all while a job runs.
- **The download buttons name the architecture.** The README and the Apps page say x64 or ARM64 under each button, the macOS button says it runs on Apple and Intel, and the AppImage stands before the Flatpak. Thanks to @danpeig for the idea ([#246](https://github.com/junkerderprovinz/arrowloop/issues/246)).

## ⚡ Improved

- **ArrowLoop in the tray needs far less memory.** Sending the window to the tray closes it along with the browser engine that draws it, so a copy waiting for its next schedule holds about 50 MB on Windows instead of close to 500 MB. On Linux it also stops WebKit's network process a minute later and hands back the code it no longer runs, so a Flatpak installed for your user drops from about 440 MB to about 70 MB. The icon builds a fresh window in under a second. Thanks to @danpeig for the report and the measurements ([#241](https://github.com/junkerderprovinz/arrowloop/issues/241)).
- **History opens on the runs and shows how long each one took.** You see first whether something failed, then the findings, then the files, and every run has its duration in the list and in its window. Thanks to @danpeig for both ideas ([#248](https://github.com/junkerderprovinz/arrowloop/issues/248), [#249](https://github.com/junkerderprovinz/arrowloop/issues/249)).
- **A failed job says why.** The job list shows the reason under the job's name, and the job's page shows it above its runs, on the phone as well.
- **The pickers for channels and targets answer to the keyboard.** The arrow keys move across the tiles, Enter picks the one tile a search leaves, and Escape first empties the search before it closes the window.
- **The documentation's home page has the download links,** and each link fetches the newest release. Thanks to @danpeig for the idea ([#239](https://github.com/junkerderprovinz/arrowloop/issues/239)).
- **The Docker Hub page has an overview** of what ArrowLoop does, how to start it and which folders it uses, kept up to date with every image. Thanks to @danpeig for asking ([#242](https://github.com/junkerderprovinz/arrowloop/issues/242)).

## 🐛 Fixed

- **A renamed job keeps its history.** Every job has a fixed id, so its runs, its statistics and what the safety net has learned about it stay with it through a rename, even one made while it runs. Its before and after commands and its own Healthchecks check follow the new name as well. Thanks to @danpeig for the report ([#247](https://github.com/junkerderprovinz/arrowloop/issues/247)).
- **Bringing settings back checks every file name the way Windows reads it.** A name with backslashes could write a file outside the import folder before the backup was checked, so ArrowLoop refuses such a backup as a whole. Only an app of your fortress could send one, and only once you had allowed it to put settings back.
- **ArrowLoop's direct call to another app always goes where it belongs.** An app holding the fortress phrase could announce an address that sent it to another page of a host on your network.
- **A job against a Samba share with a connection limit no longer fails with "Insufficient system resources".** When the share turns a connection away, ArrowLoop tries again with half the transfers, down to one, and remembers the number for that server. Thanks to @aegidius77 ([#160](https://github.com/junkerderprovinz/arrowloop/issues/160)).
- **On KDE Plasma the window has one set of buttons.** ArrowLoop asks the compositor at start whether it draws title bars itself and leaves its own out where it does. Thanks to @danpeig for the report ([#240](https://github.com/junkerderprovinz/arrowloop/issues/240)).
- **Paired instances in a container find each other on the local network,** where the local discovery used to close right after it started.
- **Dates, times and figures read right.** Dates follow the region of your phone or browser, times on the phone follow a new clock setting straight away, a run time reads "31 s" instead of 0:31, and a target that does not say how full it is shows no figure. Thanks to @danpeig ([#218](https://github.com/junkerderprovinz/arrowloop/issues/218), [#224](https://github.com/junkerderprovinz/arrowloop/issues/224)).
- **Smaller things on the phone and the web.** Every status badge starts with a capital, the folder picker says when it is still listing, the More menu shows its whole text, the Apprise address list takes a space as you type, a focused field keeps its box in the light theme, and an empty Targets page says how to connect the first target. Thanks to @danpeig ([#218](https://github.com/junkerderprovinz/arrowloop/issues/218), [#224](https://github.com/junkerderprovinz/arrowloop/issues/224)).

## 🌐 Translations

- **Two Icelandic help sentences about signing in read properly again.** They had lost the word for password.

## 2.7.0 - 2026-11-14

ArrowLoop moves into the fortress: one phrase for all your apps, a switch for everything they may do here, notifications on as many channels as you like, and a stack of phone fixes for the road.

## ✨ Added

- **ArrowLoop joins a fortress.** Type the fortress's phrase on the Pairing tile, on the web or on the phone, and ArrowLoop takes its seat next to your other apps. The instances you paired before come along with their approvals, so nobody pairs again.
- **Your other apps can lend a hand with your jobs.** In a fortress they can see your jobs and the targets a new job could write to, start a job and add one. Each of these has its own switch, so you decide who may do what, and an app only gets to try what it named when it joined.
- **A backup app can fetch ArrowLoop's settings and bring them back.** It takes the settings along with each job's state. Putting them back stays off until you switch it on, and before anything is replaced ArrowLoop keeps what it had as `before-import.tar` beside its settings.
- **The phrase lives in one card at the top.** Show it, change it or leave from the Fortress card. After your password the words come with a QR code, which also tells the phone app about a relay of your own. A new phrase reaches every app in reach, and apps that are away follow on their own once they're back, unless they stay away longer than 30 days. A newcomer still holding the old phrase finds nobody at all.
- **You can take another app out of the fortress.** Remove on its card asks first and then offers a new phrase on the spot, since the fortress takes no new app until the phrase changes. Until then a quiet line names who's out, and an app that tries to join is told it needs the new phrase.
- **As many notification channels as you like.** Discord, Slack, ntfy, Gotify, Matrix, mail, Apprise, a webhook of your own or Healthchecks.io, each with its own name, switch, "when" and test button. Your current settings come over as they are.
- **Read tokens for dashboards.** Homepage, Homarr and friends can read how ArrowLoop is doing with a token you make under Settings › Security, and that token opens nothing else.
- **Paired instances at home talk to each other directly.** On the same network they skip the relay, sealed and signed just the same, so a DNS filter that blocks the relay can't keep them apart anymore.
- **Open and edit a job on another instance.** The name of a job on another instance's card opens it with Pause, Edit, Run now and its runs. Save sends it over, and that instance checks it by its own rules.
- **Open any app of your fortress from anywhere.** **Open** on another app's card shows that app's own pages, directly at home and through the relay when you're out, without a single forwarded port. Each app has its own permission for it, and its own sign-in still guards the door. A plugin's pages sit behind Unraid's login, so a plugin opens as a window with its state, its work and its latest log lines.
- **Infomaniak kDrive and dosya.dev** join the clouds, through rclone 1.76.
- **The Apps tile offers the Flatpak** for x64 and ARM, and the phone app lists it too.
- **A container can keep an eye out for new versions.** Switch on Update automatically on the Info tile, and it asks GitHub once a day and names a newer release in the Version card. It stays off until you turn it on.

## 🎨 Design

- **The sign-in page names each field inside it.** Password and the other fields show their name in grey until you type.
- **A run's window can be dragged larger** and remembers that size for every run.
- **Every line of a job's files names both sides**, with an arrow pointing to where something happened.
- **ArrowLoop follows GlimStone 4.4.1.** Groups inside a card or a window carry their title in a badge on the top edge, servers and laptops get glyphs of their own, and the APK button's QR part simply says QR code.
- **The Pairing tile shows ParleyPort's new logo.**
- **Little things got tidier.** The sync directions carry arrows, the ARM downloads say ARM, Use this folder carries a check, and the label switches on the phone stay on one line.
- **Still learning and learned look different under any accent.** A ring still filling is yellow and a full one green. Thanks to @danpeig ([#152](https://github.com/junkerderprovinz/arrowloop/issues/152)).
- **Buy me a coffee, Export and Import line up with the buttons around them** on the phone. Thanks to @danpeig ([#152](https://github.com/junkerderprovinz/arrowloop/issues/152)).
- **The documentation has a new look** in dark and light, and a button right under the README's intro leads there.

## ⚡ Improved

- **Your pairing moves into the fortress with you.** An instance that was away follows once it's back. After 30 days the old pairing closes, and the Pairing tile names anyone who never came, so you can bring them in with the phrase or remove them.
- **The Pairing tile follows your group live.** An instance that arrives, waits, is approved or leaves shows up at once, on the web, on the desktop and on the phone.
- **Your group comes along unchanged.** An instance paired before the update keeps its phrase, its key and every approval, and still talks to instances that haven't updated yet.
- **An app taken out of the fortress stays out.** One that was away learns it on its next call, and on the phone the Pairing screen says so. The new phrase reaches each remaining app sealed for that app alone, so the one taken out can't read it.
- **A phrase change ArrowLoop missed asks for the new words.** If every app it still reaches has moved on and none can hand the new phrase over, the Fortress card says so, on the web and on the phone. Enter the new words there and ArrowLoop stays the member it was. An app that never said what it is shows up under its device's name, and after a change every app still on the old phrase is named with the device it runs on.
- **On Unraid, ArrowLoop goes by the server's name** in the pairing and the fortress instead of its container id, until you give it a name of your own.
- **ArrowLoop shows up with its own logo** in your other apps, and they find it on its server whatever name you give it.
- **An instance that can't be reached says Not reachable**, in every language, on the web and on the phone.
- **A busy button shows a turning ring** that follows your motion setting, and screen readers read every toast out.
- **A notification that doesn't get through is tried again**, three times with a pause, and a failed test says why in your language.
- **A job waits for its drive instead of failing.** While an external or network drive is away, the job shows "Waiting for drive" and runs by itself within a minute of the drive coming back.
- **A local side is read once instead of twice**, so large folders are done sooner.
- **A file left for later no longer turns a run orange.** The next run simply tries it again, and only if that run has to leave it too does the run fail.
- **A cloud file that couldn't be downloaded says so** on Windows, instead of showing the bare Windows error.
- **Choose a folder picks the folder for automatic backups**, on the web and on the phone. Putting a backup back goes through Import settings.
- **Installing covers Arch Linux and NixOS.** Thanks to @Revan335 for asking ([#145](https://github.com/junkerderprovinz/arrowloop/issues/145)).
- **Questions go to the support thread, bugs and ideas to issues.**

## 🐛 Fixed

- **The phone app asks Android's own folder picker first**, so OPPO phones with ColorOS see the folders other apps share. A folder added from another app also shows up right away. Thanks to @AlairEileen ([#140](https://github.com/junkerderprovinz/arrowloop/issues/140)).
- **The phone's folder picker and settings backup behave.** The picker stays above the keyboard and reaches Download and Documents, and the settings backup can go to any folder or come from any file. Thanks to @danpeig ([#142](https://github.com/junkerderprovinz/arrowloop/issues/142)).
- **The phone app keeps to its clock and explains itself.** Times follow the phone's 24-hour setting, the unlock screen stays calm behind the fingerprint prompt, Pause has an (i), and a failed connection says why. Thanks to @danpeig ([#142](https://github.com/junkerderprovinz/arrowloop/issues/142)).
- **A job's run list on the phone shows every run in full.** Thanks to @danpeig ([#142](https://github.com/junkerderprovinz/arrowloop/issues/142)).
- **The phone goes by its own name in your fortress**, the one you gave it in Android's settings, instead of localhost.
- **ArrowLoop says what it runs on.** Under Podman it counts as a container, as it does under Docker, and in a fortress the phone app shows up as a phone. Your other apps also show its version without a doubled v.
- **The phone restores its automatic backups.** Import takes them as well as an export, asks first and puts every job and setting back. Thanks to @danpeig ([#144](https://github.com/junkerderprovinz/arrowloop/issues/144)).
- **A job without a trash says deleted, not trashed**, in the history, the statistics and every notification. Thanks to @danpeig ([#152](https://github.com/junkerderprovinz/arrowloop/issues/152)).
- **A run that found both sides alike is marked Completed** on a job's page on the phone. Thanks to @danpeig ([#152](https://github.com/junkerderprovinz/arrowloop/issues/152)).
- **The Every box of a schedule can be emptied while you type**, so the 6 of every 6 hours can become a 3. Thanks to @danpeig ([#152](https://github.com/junkerderprovinz/arrowloop/issues/152)).
- **A run you stop is no failure.** Pause and Cancel the run record it as stopped, with no error badge, no failure message and no note about failing runs, and the next run picks up where it stopped. An after-command sees `ARROWLOOP_RESULT=stopped` for it. Thanks to @danpeig ([#158](https://github.com/junkerderprovinz/arrowloop/issues/158)).
- **A job waiting for another one says so.** With one job at a time, a job you start while another runs reads "Waiting for another job to finish" instead of claiming to compare both sides, on the web and on the phone. Thanks to @danpeig ([#158](https://github.com/junkerderprovinz/arrowloop/issues/158)).
- **Buttons on the phone don't stay tinted after a press**, Pause on a job's card among them. Thanks to @danpeig ([#158](https://github.com/junkerderprovinz/arrowloop/issues/158)).
- **Resume tells you why a paused job is still running:** you started it by hand, or it is winding down after Pause. Thanks to @danpeig ([#158](https://github.com/junkerderprovinz/arrowloop/issues/158)).
- **The Flatpak opens on a PC with an NVIDIA graphics card** under Wayland. Thanks to @RektalTk ([#143](https://github.com/junkerderprovinz/arrowloop/issues/143)).
- **An anomaly you allowed goes away as soon as its run starts**, not only once the whole run is done.
- **Check this job speaks your language**, findings and side names included.
- **On a Mac, a folder replaced under the same name stays watched.**
- **A switch that's on stands out again in the light theme**, on the web and on the phone, and picked buttons and tabs keep readable text.
- **Builds use Go 1.27.4**, which fixes a crash in Go's HTTP/1 server ([GO-2026-6859](https://pkg.go.dev/vuln/GO-2026-6859)).

## 🌐 Translations

- **Every new text is in all 42 languages,** and the uninstaller says in ArrowLoop's own words what stays.

## 2.6.0 - 2026-11-08

ArrowLoop opens on an Overview, pairs your instances with twelve words, backs up its settings on its own, imports FolderSync and luckyBackup setups, trusts the certificate authorities you install on Android and comes as a Flatpak.

## ✨ Added

- **The Overview shows how everything stands.** It is the first page in the sidebar and where the app opens: one sentence on how things are, the running, paused and failed jobs, open conflicts, findings and the trash as tiles across the full width that each open their page, your jobs in your own order with their last and next run and Run now, the latest runs, and a card for each paired instance with its jobs, their last and next run and its latest runs, or when it was last seen while it is away. The new Sidebar card in Settings › Look shows or hides the Overview, Targets and Instances. On the phone, Overview on the bar under Appearance does the same, and Settings takes its place on the bar. Thanks to Revan335 for asking in #127.
- **Your ArrowLoop instances can see each other.** Pair a server, the desktop app and the phone app with twelve words under Settings › Pairing, which looks and works as in BombVault and KnightLoader, with three animated steps. Instances then lists the jobs of the others with their last runs, their status, and Run now or Cancel the run. The instances approve each other before anything is shown, and Remove takes one out of the group everywhere, its key revoked for good. They meet on ParleyPort, the relay the project runs, on a relay of your own, or on one of your ArrowLoop servers that serves as the relay at `/relay/connect` for its own group only, and everything between them is encrypted end to end with a key made from the words, which never leave your instances. Thanks to Revan335 for asking in #127.
- **ArrowLoop backs up its settings on its own.** Every night at 03:00 the engine copies `arrowloop.json` into a `backups` folder beside it if anything has changed, and again right before an import, and it keeps the newest seven. The Automatic backups card under Settings › General, and the same card in the phone's Settings, lets you switch it off and choose the days between two copies, the time of day, how many to keep and the folder. A device that was off at that time makes the copy when it is back. The card shows when the latest copy was made, and Restore puts it back through the import. A copy carries what an export carries, the notification secrets included, so only the account running ArrowLoop can read it. Thanks to Revan335 for asking in #126.
- **Import takes a FolderSync export or a luckyBackup profile too.** The same Import button adds their jobs and targets beside yours, and first shows what comes along, what you still need to fill in and what stays behind. No password or token is carried over, and the new jobs arrive paused. An automatic backup of your setup is made just before. Thanks to Revan335 for asking in #125.
- **The phone app trusts the certificate authorities you install on Android.** A server with a certificate from your own authority, such as a self-hosted cloud at home, connects once that authority is installed under Security in Android's settings. ArrowLoop reads the installed authorities each time its engine starts and again when you come back to the app, so a new one counts right away. Certificate checks always stay on. `docs/troubleshooting.md` shows how to install one. Thanks to t4nki for asking in #129.
- **OxiCloud has a tile of its own under Clouds.** Its address field shows the WebDAV address OxiCloud documents, `https://your-server/webdav/`, and the password field says where OxiCloud makes the app password: Profile › App Passwords. Thanks to t4nki for asking in #129.
- **ArrowLoop comes as a Flatpak.** Each release carries `arrowloop-linux-amd64.flatpak` and `arrowloop-linux-arm64.flatpak`, which bring their own WebKitGTK and open straight in your software centre. The Flatpak reaches your home folder and your drives under `/media`, `/run/media` and `/mnt`, starts with the system through the desktop's Background portal, and leaves updating to Flatpak, which the General tile says in place of Update automatically. Thanks to Kasull-454 for asking in #131.

## 🎨 Design

- **Export settings and Import settings stand side by side** on the settings backup card, as in BombVault, and what the import takes is explained in its (i).
- **ArrowLoop follows GlimStone 4.2.8.** Moving a job, a settings tile or a column works as before, and the part that decides where it lands is the same one the other apps use. The phone app places a moved job with it too.

## 🐛 Fixed

- **The phone app's engine restarts quickly after you add or remove a certificate authority.** While a screen was open, the old engine waited ten seconds for it and then logged its exit as a failure. It ends the screen's live updates and stops right away, and a stop the app asked for is never logged as a failure.
- **A saved password in the phone app's target form shows its name again.** The row lost its label, the (i) sat on top of Saved and a wide empty space opened around it. It looks like the other fields: the name with its (i), and under it Saved and Change. The shared folders in the phone's settings keep their names readable beside Remove the same way.
- **The schedule choices in the phone app's job form keep their words whole.** At phone width Manual, Weekdays and Real time broke in the middle of the word. Each choice stays on one line, and the row wraps onto a second one where they don't fit side by side.
- **A Windows path typed into a phone folder no longer turns into a target.** Typing `C:/Program` on a side set to This phone made ArrowLoop read `C` as a target and show a third place called C. The side stays on the phone, and the field says there's no target called C and that folders on the phone start with `/`. A target's own name typed in front still moves the side to it.

## 🌐 Translations

- **Every new text is in all 42 languages,** with one word for instance, relay and pairing in each.

## 2.5.0 - 2026-11-08

Put your jobs in your own order and see them in a compact list, go true black on OLED screens and let the accent take your system's colour. The sign-in page has a new look, the lists sort, filter and search from their own headings, a backup of a folder people keep working in stays green, and previews against an FTP server on a phone work again.

## ✨ Added

- **You can put the jobs in your own order.** Each job has a small handle: drag it with the mouse and the other jobs make room, or press Alt and an arrow key on the job. On the phone, hold a job and drag it. The order is saved in `arrowloop.json`, new jobs go to the end, and the overview, the job list and the Job filter in History, Trash and Conflicts all follow it. Until you move a job, the jobs stay in alphabetical order and the file isn't touched. Thanks to leonp5 for asking in #122.
- **The job list has a compact view.** Choose between Cards and Compact under Job list in Settings › Look, and on the phone under Appearance in Settings. Compact shows one row per job with its colour, name, status, last run, Run now and More, and a click on the row opens the job. Each device remembers its choice, and moving jobs works in both views.
- **OLED puts the dark look on true black.** The switch sits under Design in Settings › Look, and on the phone under Appearance in Settings. It counts whenever the dark look shows, also when Design follows the system, so the screen goes black at night without another tap. Each browser and each phone keeps its own choice, since an OLED phone and an LCD laptop want different things. Thanks to leonp5 for asking in #123.
- **The accent can take your system's colour.** A swatch with a wand stands first in the accent row wherever the system has a colour of its own: Material You from Android 12 on the phone, the accent colour of Windows, macOS or Linux in the desktop app, and the system colour in Firefox and Safari. Chrome and the browsers built on it don't share it, so there the swatch isn't shown. The choice is saved as the system's colour rather than as a hex code, so each device paints its own, and ArrowLoop picks it up again when you come back from the system's settings. Thanks to leonp5 for asking in #124.
- **Other programs can add a job with `POST /api/jobs`.** Put a long random token in the new optional `ARROWLOOP_API_TOKEN` variable, in the advanced view of the Unraid template, and enter the same token in the other program, such as CannonCommander. It sends the token in the `X-ArrowLoop-Token` header. The token opens the job list and adding a job, never the settings or the trash, and a wrong token is always refused. A name that's taken gets a 409 and the existing job stays as it is. `before` and `after` are dropped, as with every save from the interface.
- **A job added this way runs on its schedule like any other,** and a mirror deletes at its destination, so keep the token as safe as the password. Without the variable nothing changes. Without a password, the job routes stay open to anyone who reaches the port, as they always were, so set one as well. `docs/installing.md` has an example.

## 🎨 Design

- **The lists in History, Trash, Conflicts and Anomalies sort, filter and search from their own headings.** A click on a heading sorts, the ▾ beside it filters, and typing in the list, or Ctrl+F, opens a search that floats over the list until Escape closes it. On a touch screen a magnifier at the end of the headings opens it. A filter or a search that narrows a list says so above it, with Show everything to undo it. A line under the headings explains all this on hover, and once by itself on the first visit. The Filter and Search buttons over History are gone.
- **A job's Files touched filters and searches from the head of its list too.**
- **Closed findings live in History,** as a third view beside Runs and Files with the findings closed in the last thirty days, filtered by severity and job from the headings. Anomalies shows only what is open, without the Open or closed selector, and leads to History when something was closed. The phone app does the same.
- **The columns in History and a job's Files touched can be moved and widened,** as in KnightLoader: drag a heading and the columns make room while you drag, drag the line at any column's edge to change its width, and double-click the line for the original width. Every line keeps to its column on one line, cut at the end. Each list keeps its arrangement in the browser.
- **A heading's filter opens under its ▾ over the dimmed and blurred page,** like every other window, and never over the sidebar or below the page. A long list of choices scrolls inside it and stands lower. Its choices stand side by side where they fit and under each other where not.
- **Trash and Conflicts count what they hold in tiles,** like Anomalies: the trash in three for all of it and each side, the conflicts in four for all of them and each kind. A tile shows its part alone, and the ▾ at the Job heading narrows the list to one job, however many jobs there are. The phone app has the same chips and the job filter in the list's head.
- **The three answers to a conflict stand in the order of the sides:** keep the left version, keep both, keep the right version, on the web and on the phone, and the answers for all of them under More follow the same order.
- **The phone app's History sorts and filters from the headings of its list.** A tap on a heading sorts, its ▾ opens the filter, and the magnifier at the end of the row opens the search. The Filter, Sort and Search buttons above it are gone.
- **Every button takes the accent when the pointer or the keyboard reaches it.** A grey button mixes a little of the accent into its ground and turns its symbol to the accent, while its words keep their colour. A button that is a symbol alone turns the symbol. On the phone a grey button does the same while your finger is on it. Under rainbow every button lights up in a colour of its own, counting through the palette in the order the buttons stand.
- **Each side of a job starts with where the folder is:** this phone or one of your targets, as buttons. Then you type or pick the folder inside it, and the folder picker stays within that target. Jobs are saved the same way as before.
- **Advanced in a job's settings is a button with a ground of its own,** like every other button with words, so it no longer reads as a heading.
- **The F-Droid button in Settings › Apps wears F-Droid's logo as GlimStone carries it,** flat in its own greens and blue, with the eyes still cut out.
- **Check for updates in Settings › Info wears the sync symbol,** as in KnightLoader. The cloud stays with fetching an update.
- **A finding on the Anomalies page has no coloured edge any more,** on the web and on the phone. Its badge says how bad it is.
- **Sizes stand at the start of their column,** with their heading, in History, a job's Files touched and the trash.
- **The duplicate search's buttons say what they do:** Find duplicates on the left side and Find duplicates on the right side.
- **The sign-in page has a new look,** the same as in the other apps: the ArrowLoop logo and name at the top, the labels above the fields and every button as wide as the card. The cursor is already in the password field, Sign in waits until you type, and a wrong password or code gives it a little shake while the card keeps its place. Passkeys, the second step and Forgot password? work as before. The button now says Sign in, and its partner in the menu Sign out.
- **ArrowLoop follows GlimStone 4.2.6.** While you hold a job, a settings tile or a column heading to move it, the others move a little so you can see they can be moved too: jobs tremble gently, tiles and headings wiggle. A dragged column heading changes places as soon as its front edge passes the middle of the next one, so even a wide column gets back to the front. Blue, Red, Purple, Orange and Magenta carry dark text and glyphs instead of white, which was hard to read on them, in the accent and in the rainbow alike. A colour you mix yourself gets text that stays readable on every card too. Under OLED the cards stand on black without a ring around them, and the OLED switch says why it waits while Light is chosen.

## ⚡ Improved

- **The README compares ArrowLoop with FolderSync and luckyBackup as well.** The same table is in `docs/comparison.md`.
- **The README's download buttons sit under Server, Desktop and Android titles,** and a new F-Droid button leads to ArrowLoop's listing there.
- **The web interface and the phone app are built with the latest minor releases of their dependencies,** and the phone app's build tools use glob 14 and minimatch 11, which close two advisories. Nothing of them ships in the app.

## 🐛 Fixed

- **A preview or run against an FTP server on a phone no longer fails with "Maximum login limit has been reached".** ArrowLoop opens at most 4 connections to an FTP target unless its concurrency setting says otherwise. When the server still turns a login away, ArrowLoop tries again with 2 and then 1 and remembers the number for that server. It keeps a job's transfers below that, logs out after a test, a preview or a run, and says in plain words when a server is out of logins. Thanks to antrixsamay for the report in #130.
- **The tabs of the phone app don't wait for a target that doesn't answer anymore.** The trash and conflict counts give up on such a target after a minute and read every job's conflicts side by side, and the app runs more requests to the engine at once, so switching tabs stays quick.
- **A second desktop copy started with its own `--config` opens on Linux every time.** Its single-instance name could start a part with a digit, which the session bus refuses, so about two starts in three failed.
- **A file that disappears from the source while a run is going no longer turns the run yellow.** A rotated log or a Git branch deleted meanwhile is gone by the next run anyway, so History lists it as disappeared before it was copied and the run carries on. A copy the destination refuses is still reported.
- **A file that is written to while it is copied no longer stops the run or warns about it.** A growing log, or a session file that gets a line while it is copied, is left for the next run without recording the pair, and the next run sends it again rather than taking the copy it left behind for a conflict. An edit made on the far side since is still one. Only a file that is caught like this in three runs in a row is reported, so one that never settles still shows. A pair that disagrees without having been touched still stops the run.
- **A mirror to a Windows folder replaces read-only files again.** Git writes its objects and commit graphs read-only, and a job that carries file attributes copies that along. The next change to such a file failed on every run with access denied, because Windows refuses to rename a new copy over a read-only file, so a backup of a Git working copy ended every run with a warning.
- **A job on the phone's folders asks for file access before it runs.** Without all-files access, Android shows ArrowLoop the phone's folders with every other app's files hidden, so a run found nothing to copy and still said it was done. Saving or starting such a job now explains this and opens the settings page. A run that can't read its folders, scheduled ones included, ends as an error that says why.
- **The phone app keeps the language you chose.** The engine refused to store it, so every start fell back to the phone's language. The app also waits for the stored language before it draws its screens, which stops a crash on some cold starts.
- **The hint that no cloud or server is connected shows again** when only Apps or Android/data are set up, since both live on the phone itself.
- **The keyboard doesn't cover the field you're typing in anymore.** ArrowLoop targets Android 16, so it's drawn edge to edge, and Android stopped shrinking the window for the keyboard. A field near the end of a page, like a new target's password, stayed hidden behind it. Every page now makes room for the keyboard and scrolls the field you tapped into view.
- **Two changes to the settings at the same moment both stick.** Each save reads the file, edits it and writes it back, so two at once could lose one of them. They wait for each other now.
- **Desktop and phone builds use Go 1.27.3, which fixes a crypto/x509 flaw (GO-2026-6809).**
- **The engine uses klauspost/compress 1.20.2, which fixes a crash on some two-block compressed frames (GO-2026-6865).**

## 🌐 Translations

- **Every new text is in all 42 languages.**

## 2.4.0 - 2026-10-30

## ✨ Added

- **The desktop app draws its own title bar on Windows and Linux.** It takes the colours, corners and accent of the look you chose and holds only Minimise, Maximise and Close, since the sidebar shows the logo and the name. Drag it to move the window, double-click it to maximise and pull any edge to resize. It stays clear while a dialog is open, and Close still hides to the notification area or quits as before. macOS keeps its own title bar.

## 🎨 Design

- **Every button has a symbol of its own,** so Settings › Look › Labels › Symbol leaves no word among the symbols. The answers to a conflict, Check for updates and its answer, and New in Settings › Info have one, on the phone too. Buttons that borrowed another meaning's symbol get their own: Import and Export, logging in with a password or a passkey, Forgot password, Done, Use this folder, Send a test, putting a file back, emptying and clearing out the trash, stopping a run, the password and two-factor authentication. Open in the tray menu shows the app's own mark.
- **Every choice under Settings › Look › Labels shows a symbol before its name,** as Design, Corners and Motion do. On a phone, and in a browser narrower than 600 pixels, these choices stand two to a row, so their names keep their words.
- **The welcome page shows the way to the first sync as a small scene.** Each step card has a picture, and a pointer walks through all three: it adds a target, sets up a job and runs the first sync, which ends in a badge and a burst of confetti. The three step numbers share the accent and pop in one after another, and a step done while the page is open draws a ring before its number turns into a tick. The whole card leads to its step, not only the title. The scene follows the Motion setting and your system's reduced motion.
- **The trash wears a bin,** in the sidebar, in a job's menu and on the phone.
- **The F-Droid button in Settings › Apps shows F-Droid's own logo in its colours,** with the eyes cut out so the button shows through them in every theme.
- **The two sides of a new job are called Device folder and Target folder.** They read On the device and A target before.
- **The schedule bar on the phone spans its card.** In a job and in the global sync settings, Manual, Every N, Every day, Weekdays, Real time and Cron stand under the Runs label across the whole card.
- **ArrowLoop follows GlimStone 3.8.0,** the design language these symbols come from.

## ⚡ Improved

- **Version numbers have no v,** 2.4.0 rather than v2.4.0, in Settings › Info, on the cards in Settings › Apps and in the messages about an update. Each number still opens its release.
- **A running job's progress bar costs the page less,** since nothing around it is laid out again at each step.
- **The engine and the desktop app are built with Go 1.27.2** and golang.org/x/net 0.62.0, which bring the latest fixes of the standard library and the network package.

## 🐛 Fixed

- **A job that reaches a server waits while the phone has no network.** A battery saver that turns wifi off at night made a nightly job fail three times, then wait for the next night, which was offline again. The job now stays due and runs with the first wake-up that has a network. Jobs between two folders on the phone run as before.
- **OpenCloud targets get past a file that differs only in its time.** OpenCloud accepts a new modification time and keeps the old one, so two files of the same size never matched and every run of the job stopped on them. ArrowLoop sends such a file again in full.
- **Check this job on the phone shows what it found.** The button asked the engine and showed nothing. The findings are listed under the buttons, and Check this job in a job card's menu opens the job and checks it there.
- **A preview that fails on the phone names the job and the reason.** It said the engine could not be reached even when the engine had answered.
- **A side without a trash folder no longer fills the engine log with errors.** Every run logged a missing trash as an error, although a side that never lost a file has none.
- **A folder that can't be read no longer stops the whole run.** A job failed with "a folder could not be read" when one folder below its root refused access, and with "directory not found" when a temporary folder vanished while it was being read. ArrowLoop leaves such a folder alone on both sides: nothing under it is copied, moved or deleted, not even by a mirror, and a two-way job doesn't take its files for deleted. The rest of the job syncs as usual. The run's details name each of these folders and the reason in an orange line, on the phone too. A side that disappears as a whole still stops the run.

## 🔒 Security

- **Marking a drive accepts only a drive ArrowLoop offers.** The request could name any folder the engine can write to and left a marker file there, which no job would ever find. A folder that is not one of the offered drives is refused.
- **Dependency updates close five open advisories.** The web interface's test tooling takes undici 8.12.3, the phone app takes zod 4.6.6 and node-forge 1.4.2, and the engine and the desktop app take chi 5.4.0.

## 🌐 Translations

- **Every new text is in all 42 languages.**

## 2.3.0 - 2026-10-26

## ✨ Added

- **A sign-in that opens several drives asks which one to use.** Testing a OneDrive target lists the drives its token opens and asks when there is more than one, so the drive ID no longer has to be looked up and typed. Zoho WorkDrive asks for its workspace the same way. With only one, it is taken without asking.
- **An S3 target can name its bucket.** A key that may open one bucket but not list the others, such as a Cloudflare R2 object token or a scoped AWS key, failed the connection test, which asked for the list of all buckets. With the bucket filled in, the test and the folder picker open that bucket, and a bucket that does not exist fails the test.

## 🎨 Design

- **A job's window reads the way the job runs.** The window is wide enough for two folder paths, and both sides stand next to each other with the direction between them, each with the logo of its target, its folder and a button to browse for another. Below them the settings sit in three cards, Schedule, Syncing and Exclusions, and the state file waits under Advanced. In a narrow window the sides stack and the arrow points down or up.
- **The schedule is picked right in its card.** Manual, Every N, Every day, Weekdays, Real time and Cron stand in one bar in the Runs row, and below it only the fields of the chosen one: the interval, the time, the days, or the settle time and backstop of real time. The global sync settings and the phone app pick the schedule the same way, and the separate schedule panel is gone.
- **Copy only, Mirror and Move stand in one bar.** In the Syncing card of a job the three modes share one bar in the Mode row, on the web and on the phone.
- **Fewer info bubbles in a job's window.** Name, the two sides, the direction, the schedule, Sync as soon as the program starts and Carry empty folders say what they do in their label, so their bubbles are gone. The trash bubble says what switching it off does, and One level up in the folder picker shows a back arrow.
- **Both ways shows both one-way arrows.** The mark for a job that syncs both ways is the arrow of Only to the right above the arrow of Only to the left, in the job list, on the job page, in the job's window, in the settings and on the phone.

## ⚡ Improved

- **A job without a schedule runs manually.** The job list, the job page and the exceptions said "on request" for such a job. They say it runs manually, to match Manual in the schedule.
- **One switch decides whether a job follows the global settings.** Use the global settings at the top of the window replaces the Override button on every row. While it is on, the global values show greyed out, and clicking one makes the switch wiggle. Turned off, every field is the job's own, starting from the values that apply now.
- **On-or-off settings of a target are switches.** Adding or editing a target used to show every setting as a text field, so a yes or no had to be typed as true or false. An FTP target asks once for its encryption, none, explicit TLS or implicit TLS on port 990, instead of two switches that rclone refuses to have both on.
- **An S3 target reads its region and bucket from the address you paste.** An endpoint that names its region, as the addresses of AWS, Backblaze B2, Hetzner, Scaleway, OVHcloud and Wasabi do, fills in an empty region, and a bucket's address as Cloudflare's R2 dashboard shows it is split into the endpoint and the bucket. The Garage form shows garage as the region its server expects.
- **Synology C2 and Enterprise File Fabric have marks of their own.** In the list of storage and clouds, Synology C2 shows its C2 icon instead of the general Synology logo, and Enterprise File Fabric the storage glyph instead of an empty tile. What's new points at both rows.

## 🐛 Fixed

- **iCloud Drive asks for the sign-in Apple wants.** The form asked for an app password, which Apple refuses, and left out the trust token and cookies rclone needs. It takes your Apple ID password and both session values, and the bubble beside them says how to get them with rclone config on a computer and that Apple asks again after 30 days.
- **Jottacloud takes the personal login token from its security page.** It used to want a ready OAuth token that only rclone's own setup can make. Testing or saving the target trades the login token for a lasting sign-in, once, as rclone config does.
- **ShareFile and Zoho keep what rclone authorize prints with the token.** Pasting the output of rclone authorize given a config blob fills in ShareFile's address and Zoho's region, and the ShareFile form asks for the address when the token came without it.
- **An AWS bucket outside us-east-1 works without a region typed in.** rclone signs for us-east-1 when it knows no region, and AWS refuses a bucket elsewhere. Testing or saving an AWS target that names its bucket asks AWS where the bucket is and saves that region, and the global endpoint s3.amazonaws.com is left out, so rclone can follow a bucket to its region by itself.
- **A bucket made in the folder picker lands in the target's region.** AWS puts a new bucket where its location constraint says, and with that left empty it asked for us-east-1, which a target set to any other region is refused. Making a folder at the top of an AWS target uses the target's region for the new bucket.
- **Testing a Box or Jottacloud target could sign it out.** These services hand out a new sign-in when the old one runs out and void the old one right away. The test in the form threw the new one away, so the target stopped working after the next restart. The new sign-in is now kept, for a saved target as soon as you test it and for a new one when you save it.
- **Mega and Proton Drive asked for a second two-factor code.** Testing the connection used up the code, so saving and the check after it were refused. One code is now enough: the session it opens is kept with the target, and the used code is not saved. Mega asks for the code with the other sign-in fields, on the phone too, and a fresh code in the edit form works with the saved password.
- **A target that jobs used could be deleted.** The jobs then failed on every run, and the target's password was gone with it. Deleting such a target is refused, on the web and on the phone, and the message names the jobs to point elsewhere or delete first. A target that only an encrypted folder or another target on top of it uses counts too.
- **An SMB server that does not list its shares failed the test.** The test looked at the top of the server, which is the list of its shares. An SMB target has a share field now: fill it in and the test opens that share, while jobs can still use every share on the server. A job side at the top of an SMB server, where it could write nothing, is refused when you save the job, with a hint to add the share.
- **SFTP targets did not check the server's key.** ArrowLoop connected to whichever server answered at the address. The connection test now shows the fingerprint of the server's key so you can compare it with the one your provider publishes, saving keeps that key, and a server that later shows a different one is refused with a message that says what to do if the change was expected. A target saved before is held to the key it shows at its next test.
- **The desktop app closed as soon as it opened on Windows build 26300.** The window framework let go of a system library it still needed for dark mode, and the first window crashed. ArrowLoop keeps that library loaded now, so the window opens as usual.

## 🌐 Translations

- **Every new text is in all 42 languages.**

## 2.2.0 - 2026-10-14

## ✨ Added

- **Folders that other apps share in Android's file picker can be synced, without root or Shizuku.** Some apps, the keyboard Fcitx5 for Android among them, keep their files in their own storage and offer them in the system file picker. That is how FolderSync reaches them, and ArrowLoop goes the same way. In Settings, This phone, Add a folder from an app opens the picker, and each folder you pick shows up in a target called Apps. The file picker cannot set a file's modification time, so ArrowLoop remembers the time it gave a file and reports it until the file changes. ([#66](https://github.com/junkerderprovinz/arrowloop/issues/66))
- **One card per release in What's new.** After an update the window lists every release since the one you had, newest first. Each card shows its release notes and the changes that release brought, each with Go there where a page shows it. A change that no page shows has its dot in the window only and counts as seen once you close it.
- **A job can let the newer version win a conflict.** When a file changed on both sides, or the two sides met with different files under one name, ArrowLoop keeps both versions and waits for a decision on the Conflicts page. With Let the newer version win a conflict switched on, the version saved last replaces the other on both sides, and the other goes to the trash. ArrowLoop goes by the modification times both sides report, so two versions saved within a couple of seconds of each other still keep both. The switch is on every job that syncs both ways, on the web and on the phone. ([#66](https://github.com/junkerderprovinz/arrowloop/issues/66))
- **A new installer for Windows, and one for Linux.** On Windows it opens in ArrowLoop's own look and lets you pick the folder. On a drive where everyone may change the top folder, as on many second drives, the daily update then runs under your own account instead of the system account. On Linux it installs ArrowLoop for you alone, adds it to the application menu and offers to uninstall it from there. An earlier installation is taken over, and your jobs, settings and history stay where they are.

## 🎨 Design

- **Page titles are larger, with ArrowLoop's mark before them on each tab's first page.** The first card sits closer under the title. The bottom bar names the tabs by glyph alone, so the title says where you are.
- **The bottom bar shows only glyphs unless you choose otherwise.** The words come back under Settings, Look, Bottom bar.
- **The Version card in the settings keeps its notes in info bubbles.** The rclone bubble says what rclone is and that every job runs through it.

## ⚡ Improved

- **Pause stops a run that is going.** It only held the schedule, so the run kept copying while the button already said Resume. Pause stops the run and holds the job until you resume it, on the web and on the phone. Run now still works on a paused job. ([#78](https://github.com/junkerderprovinz/arrowloop/issues/78))
- **A job's left side can be a folder from Apps.** The folder picker on the phone offered targets only for the right side, so a folder another app shares could not be picked for the left one. Both sides offer them. ([#66](https://github.com/junkerderprovinz/arrowloop/issues/66))
- **The phone asks for the port of an SMB share.** The port was only under More settings on the web, which the phone does not have, so a share behind a forwarded port could not be set up there. It is on the first screen now, on the web too. ([#66](https://github.com/junkerderprovinz/arrowloop/issues/66))
- **A compose file for Docker hosts other than Unraid.** `compose.yaml` in the repository starts the container with the same ports, folders and settings as the Unraid template, and the README links it next to the MOS Hub.
- **Files touched on a job's page has a filter and a search.** The filter keeps only copied, removed or troubled files, and the search narrows the list by path, the same as on the History page. ([#86](https://github.com/junkerderprovinz/arrowloop/issues/86))
- **The README links the ZimaOS and CasaOS store and the umbrelOS community app store** next to Unraid and the MOS Hub.
- **The store description says how the delete brake counts.** A run that would delete more than half of your files stops, but ten deletions or fewer always go through, so a small folder is not held up by its own arithmetic. Both numbers are settings, and the description now says so.
- **The store description names root and Shizuku.** They are only used for Android/data, where apps keep their own files, and only asked for when you switch Android/data on: root reads and writes, Shizuku only reads.

## 🐛 Fixed

- **Cancel the run stops a run within seconds, also over SFTP.** Once a file is across, the SFTP server works out its checksum with md5sum, which reads the whole file and cannot be interrupted, so on a large video the stop waited minutes for it. The run ends a few seconds after the stop and leaves the command to finish on its own. Until the run has ended, the button says Stopping the run. ([#78](https://github.com/junkerderprovinz/arrowloop/issues/78))
- **A stopped run is recorded as stopped.** It showed up in the history as an ordinary run with the interrupted file skipped. ([#78](https://github.com/junkerderprovinz/arrowloop/issues/78))
- **Run now shows the run straight away** on a job's page and on the Jobs page, also while the run waits for another job to finish. Until it had its turn, the page heard nothing and kept offering Run now. ([#78](https://github.com/junkerderprovinz/arrowloop/issues/78))
- **Long paths in a job's Files touched list stay on their own row.** Each row is as tall as its path needs. The list has a fixed height, which squeezed the rows to one line, so a wrapped path ran over the ones below. ([#78](https://github.com/junkerderprovinz/arrowloop/issues/78))
- **A target that could not be deleted says why on its row**, for example that a password has to be set first. The reason used to appear for a few seconds in a corner while the target stayed in the list. ([#78](https://github.com/junkerderprovinz/arrowloop/issues/78))
- **Enter starts a new line in a job's exclusions, on the web and on the phone, and in a shared list.** The field dropped an empty line as soon as Enter made one, so the cursor stayed on the last pattern. ([#78](https://github.com/junkerderprovinz/arrowloop/issues/78))
- **The Windows installer closes a running ArrowLoop and starts the new version.** It put the new program in place but left the old one running, so `/S /relaunch` only brought back the old window, and the update waited until somebody quit ArrowLoop by hand. The installer asks the running copy to quit, as Quit in the tray menu would, which lets a sync under way stop cleanly, and starts the new version once it is installed. A copy that sat in the tray comes back there, without opening its window. Coming from 2.1.0, the window opens this one time.
- **Targets on the internet keep working on the phone after it leaves the Wi-Fi.** The app told the engine the phone's DNS servers once, when it started. After a switch to mobile data the engine kept asking the router at home, so every target reached by name ran out after 30 seconds. The engine asks the servers of the network the phone is on, and when one of them does not answer, it tries the next one. ([#66](https://github.com/junkerderprovinz/arrowloop/issues/66))
- **A job over a whole OneDrive gets past the Personal Vault.** OneDrive shows the Personal Vault as a folder but lets no app open it, so the preview stopped with "ObjectHandle is Invalid". ArrowLoop leaves the vault out on both sides and lists it under skipped, with the reason. If the record already holds files from a folder that stops opening this way, the run stops instead, so none of them reads as deleted. ([#86](https://github.com/junkerderprovinz/arrowloop/issues/86))
- **OneDrive's Personal Vault no longer counts as left for later.** Every run counted the vault as work for the next run, so the job kept asking for a look. The preview lists it under Left out for good, and runs leave it out of their count. ([#86](https://github.com/junkerderprovinz/arrowloop/issues/86))
- **A run names the files it left for later.** Files set aside while the run was planned, such as two names the other side cannot tell apart, were counted but not listed, so the run's window said it found nothing to do. They are in the run's list. ([#86](https://github.com/junkerderprovinz/arrowloop/issues/86))
- **Exclusions with umlauts, accents or other non-Latin letters match.** A pattern such as `Persönlicher Tresor/**` never matched anything, because it was read byte by byte. Patterns and names are also compared in the same Unicode form, so a name typed on a Mac matches the one a service stores. ([#86](https://github.com/junkerderprovinz/arrowloop/issues/86))
- **Google Docs files no longer stop a sync.** Google Drive reports no size for a Docs, Sheets or Slides file it exports on the fly, so the check after copying one saw two different files and ended the whole run. Such a file is now compared by its modification time, and the rest of the job carries on.
- **The settings backup had a German file name whatever the language.** Export settings on the phone wrote `arrowloop-einstellungen.json` to Downloads even with the app in English. It is `arrowloop-settings.json` now, and restoring without picking a file still finds a backup saved under the old name.

## 🌐 Translations

- **Every new text is in all 42 languages.**

## 2.1.0 - 2026-10-14

## ✨ Added

- **The phone app can sync the folders in Android/data**, which Android 11 and later keep from every app but the one each folder belongs to. Switch on Android/data under This phone, and they show up as a target called Android. Through root ArrowLoop reads and writes them and hands each new file to the app that owns the folder; through Shizuku it only reads them. You pick root or Shizuku yourself, and a way the phone cannot offer is dimmed, with a line that says why. The su command field takes the name or path of su for root managers that rename or move it, Request root brings up the root manager's prompt again, Ask Shizuku asks Shizuku for access, and Get Shizuku opens its download page while it is not installed.

## 🎨 Design

- **The phone's Appearance card puts Labels and Bottom bar before the colours.** Colour Rotation and the colour palette appear only while Rainbow Mode is on, instead of standing there dimmed.
- **Global sync settings is one wide button** on the phone's Sync card, in place of a row with an Open button.
- **The store shows eight screenshots instead of six**, now with the Overview and Conflicts, and the store and README pictures show the 2.0 interface.

## ⚡ Improved

- **The phone app leaves the notification services to the server and the desktop.** Global sync settings on the phone no longer shows Matrix, email, Apprise, Healthchecks.io or the webhook, and the phone tells you about runs through Android's own notifications. A channel set up there before sends nothing from the phone, but its settings stay in the configuration untouched. The hint under Report a held job says the message comes as a notification on this phone.

## 🐛 Fixed

- **The first job card on the Jobs page shows its whole badge.** The card comes after its name button, so the rule that leaves room above the first card never reached it, and the badge was cut off at the top of the page.
- **A running job's card on the phone shows its progress bar.** The bar's track took no width in the card's column, so the fill had nothing to fill.
- **The phone app builds with JDK 17 to 21.** The build accepted only JDK 17, and F-Droid's build server runs Java 21. JDKs past 21 are still turned away, since React Native's CMake step fails on them.

## 🌐 Translations

- **Every new text is in all 42 languages.**

## 2.0.0 - 2026-10-13

## ✨ Added

- **The settings tiles can go in an order of your own.** Hold a tile, or drag it with the mouse, and move it along the column; Alt and an arrow key move the tile that has the focus. This browser keeps the order, and Reset under Look puts it back.
- **A new install opens on a welcome page** that says what ArrowLoop found and lists three steps to the first sync. Restore settings brings back the jobs from a backup file.
- **After an update, green dots mark what changed.** A click hides a dot. New in the Version card on the Info tile opens one window with two tabs, the notes of the running version and the list of changes: on the changes while something is unseen, on the notes after that. New counts what you have not seen, and one button at the top of the list marks everything as seen or shows it all again. After the next update the window opens by itself on the release notes. A browser that never had an older version open starts with every change seen.
- **The Info tile** shows the versions of ArrowLoop, GlimStone and rclone, each linked to its release, and checks GitHub for a newer one. It links to the manual and downloads a bug report: one file with the versions, the settings and jobs without passwords or keys, the last 100 runs and the open anomalies. Nothing is sent.
- **The anomaly notes can be switched off.** The switch sits in the Anomalies card on Safety net, beside its settings. Off, the Anomalies page leaves the sidebar and the phone, and no note about a failing or overdue job is made. The brakes keep holding, and a held job is answered on its own page.
- **ArrowLoop learns what a job's runs usually do and notes a run far outside it.** From a job's last fifty successful runs it learns how many files a run deletes and copies and how long it takes, and once a job has ten runs behind it, a run far past the usual (six median deviations and a floor of its own) gets a note such as Files deleted: 412, usually 0 to 6. The note holds nothing and closes with the next usual run. Rings on the Anomalies page show how far each job has learned, the job's page shows its usual ranges, and Report unusual runs on Safety net switches it off.
- **Notifications go to more places, as in BombVault.** Beside Matrix, a webhook speaks plain JSON, Discord, Slack, Gotify or ntfy, and ArrowLoop sends email, posts to an Apprise API server you run and pings Healthchecks.io when a run starts and ends, with a check of its own per job if you want one. Send a message chooses Never, When a run fails or After every run, every channel has a switch that turns it off and keeps its settings, and Send a test tries one channel and says why it failed. Passwords, tokens and addresses with a key in them stay on the server and never reach the log. The phone has the same channels under Global sync settings. A configuration with a Matrix room and a webhook keeps working as it is. Unraid's own notifications are not offered, since a container cannot run Unraid's notify script; see the manual.
- **A job's own brakes are set on its page**, in the Brakes card, on the web and in the phone's job screen.
- **The Apps tile offers the phone app on F-Droid**, and the Help card's manual button is the README's own, its book opening under the pointer, on focus and under a finger.
- **The phone app has a bar with Overview, Jobs, Conflicts, History and More**, and More holds Anomalies, Trash, Targets and Settings.
- **The phone opens on a new Overview.** Tiles count the open conflicts, the findings and the trash and lead to them. Below them stand the running jobs with their direction, progress and up to three files at work, the next scheduled runs, the last run with its changes, and how full each target is. Without file access, a notice above the tiles leads to the setting that grants it. With no jobs yet, it offers to add the first one.
- **The phone's settings are one column in a fixed order.** A Synchronisation card under the language shows the default direction and schedule and opens the Sync page. This phone gathers file access, notifications, background activity and the lock. Problems? copies a short report without paths, names or addresses, and the Danger zone removes every job and storage location while the files stay where they are.

## 🎨 Design

- **ArrowLoop follows GlimStone 3.5.** Warnings are orange, text comes in five sizes, a pressed button gives way a little, and Design offers System beside Dark and Light. Settings pages use the whole width of the window, and a one-line field or a dropdown stands beside its name, as a switch does, on Settings, in the Security cards, in the job editor and in the forms for a target and a drive. In the schedule editor the boxes stand at the end of their rows too. On the phone a number or a time stands beside its name, and a choice whose segments do not fit there, such as Mode or the kind of schedule, becomes a dropdown. In the job editor the state file moves below the two sides, since it is the field changed least.
- **The sidebar holds Jobs, Conflicts, Anomalies, Trash and History.** Sign out sits above Settings once a password is set. Targets is a tile under Settings, and Also show in the sidebar puts it back; while it is there, the tile shows only that switch, how many targets and drives are saved, and Open. Every page has an address of its own, and an old one leads to where the page is now.
- **Settings is a column of eight tiles: General, Look, Sync, Safety net, Targets, Security, Apps and Info.** Each tile shows all its cards one under the other, and below 1024 pixels the tiles show only their glyphs. Below 768 pixels and in a phone's browser they stand in a strip above the cards, which then get the whole width; the open tile shows its name and the others their glyph. What Engine held is now under General, Sync and Safety net, and App is called Apps. A search comes up when you scroll up once more at the top of a page, or with / or Ctrl+K, and it finds the old names too. The selectors in Settings are as low as a field and take the width of their row, and a tile is no taller than one of BombVault's.
- **Every job is a card of its own.** On the left it shows the job's sides and when it runs; on the right its last fourteen runs stand as a strip with its one status right after it, and More, Pause and Run now under them. The two halves are centred on each other. More holds everything else the job's page offers, Edit, Duplicate, Preview, Check this job, Find duplicates, Open this job's trash and Remove, so a job need not be opened first; on the phone it holds Open, Edit, Duplicate, Preview, Check this job, the trash of either side and Delete. A held run, a waiting conflict or a note shows in orange and is never shown as synced. A click on the card opens the job.
- **Every job has a page of its own**, with a back button to the jobs, its runs, the files it touched, the preview, the check, the duplicate search and its brakes, each in a card. The job editor opens in a window, and Files touched has no search of its own, since History searches across every job.
- **Every finding on Anomalies is a card of its own**, as in BombVault: what happened, since when and its answers, Run anyway, Take back, Acknowledge and Open job. Every card starts at the same height, and Show more opens the figures, the engine's words and the files a brake counted (the first ten, then how many more) in place. Nothing opens over the page, on the web or on the phone. The tiles that count the findings are as tall as BombVault's and say how many are open. The card listing jobs with nothing open is gone.
- **Every conflict says what it is about.** It names the file with its full path, says in one sentence whether both sides changed it since the last sync or it turned up on both sides before they were ever synced, and shows for each side the size, the time of the last change spelled out, which version is newer and the name it sits under now. The answers say what they do: Keep both files, Keep the left version, trash the right, and on the phone Keep the version on this phone, trash the other. The answer for all of them only appears from two conflicts up.
- **History has Filter and Search in its card, beside Files and Runs. Conflicts, Trash and Anomalies have none**, since a card per job says enough; a link from a job's page narrows them to that job, shown as a chip that undoes it. Runs open in a window instead of folding out, and in a narrow window that window comes up from the bottom.
- **Empty the trash is the filled button in the Trash corner, and Delete old entries stands beside it** as a button of its own. A More menu that would hold one action is now that action's button, on the web and on the phone.
- **Connect storage and clouds and Register a drive float at the bottom right of the window** on the Targets tile too, in the same place as Add a job on Jobs, instead of standing a little higher than on the other pages.
- **A narrow window gets a bar along the bottom** with Jobs, Conflicts, History, Settings and More.
- **Every card is titled with a noun for what it holds.** What gets carried is now Contents and Back up your settings is Settings backup; a job's page has Check, Duplicates, Held run and Usual run. On the phone The connection became Network and After a failure became Retries. The settings search still finds the old names and opens the card.
- **A job shows each setting it takes from the global sync settings with the value in force, locked.** Override gives the job a value of its own, starting from the one it had, and Use the default gives it back after asking. This replaces Use the global sync settings, which switched five settings at once and hid what they were set to. A job's brakes work the same way, on the web and on the phone.
- **Exceptions on the Sync tile lists the jobs with values of their own**, each with those values and Use the default, and is not there while every job follows the defaults. Safety net has the same card for brakes, and the phone shows it under Global sync settings.
- **A schedule reads as a sentence on a button**, such as Daily at 03:00, and a click opens its editor beside it, on the phone in a sheet. The default schedule on Sync works the same way instead of being a raw cron field, and Cron in the editor still takes an expression typed by hand.

## ⚡ Improved

- **The phone's overview names the sides in the last run's changes** the way the history does: Copied to music-b and Deleted in music-a between two folders or two targets, and Uploaded to or Deleted locally only where one side is a target and the other is not. Until a run reports its first progress, the line under its bar says it is starting and comparing both sides, on the phone and on the job's page, where it used to borrow the preview's sentence.
- **Every kind of storage rclone ships has a name and a group in Connect storage and clouds**, which was called Add storage or cloud. The 21 that stood at the end under their rclone names are sorted in: 1Fichier, Drime, Enterprise File Fabric, FileLu, premiumize.me and Shade under Clouds, Azure Files, ImageKit, QingStor, Sia and Tardigrade under Object storage, and DOI with the kinds built on another target (Alias, Archive files, Cache, Checksums, Combined targets, Compressed, In memory, Merged targets, Split into pieces) under Servers & shares. Logos come from Dashboard Icons (premiumize.me), Simple Icons (DOI) and the brands' own sites and repositories (1Fichier, Drime, FileLu, ImageKit, Shade, Sia and QingCloud's mark for QingStor); Azure Files and Tardigrade wear Azure's and Storj's marks. Every field of the form has a name in plain words, and its (i) ends with rclone's own name for it.
- **Connect storage and clouds has a search at the top right.** It narrows all three groups as you type, by the name shown or by rclone's own name, and ignores accents, so uloz finds Ulož.to. Escape empties it. The phone's target picker has the same search.
- **A target's Test connection button shows its own answer**: green with Connected, or red with Not connected and the reason under the name, in your language where ArrowLoop knows the failure. The separate badge beside the name is gone.
- **A stored password, key or token shows as Saved with Change** in a target's form, on the web and on the phone, as the notification secrets do. The field only appears while you change it, and saving without touching it keeps what is stored.
- **A failed run says why in your language.** Finding cards, run rows, the run window, the tray's list and the phone say the failures the engine knows in words, with the figures written your way: "Am Ziel (rechts) sind 16 KB frei, dieser Auftrag würde mindestens 29 GB schreiben." That covers a destination too full, a drive not plugged in, a server that does not answer, a refused sign-in, denied access, a missing folder, a full quota, a service asking for a pause, a stopped run and a failed command before or after the run. Anything else shows the engine's English under The engine reported:. Trash and Conflicts say the same way why a side or a job could not be read. The phone's notification about a failed run says it in English or German.
- **The backup card says what its buttons do to everything.** Its rows read Back up all jobs and all settings and Restore all jobs and all settings, on the web and on the phone, and the phone asks before a restore as the web does.
- **Forgot password? is a full-width button at the foot of the login**, and the reset form appears once the code is in the log. The code field's (i) says where the log is, how long the code lasts and who else can read it. The new password is typed twice. A refused code is wrong or has expired, and the log gets a new one only when Forgot password? is pressed again after the ten minutes. The page after the reset lists what it removed and points to Settings, Security.
- **The phone's Docker button swells once when its command is copied**, as Copy report does.
- **A target shows how full it is as a bar under its name** once it is connected. Its end sloshes, as does the phone's bar, as lively as the motion setting allows and still at Off or when the system asks for less motion.
- **Ctrl+F opens History's search.** Escape empties it, and a second Escape turns it back into the button.
- **The passkey card names the certificate** when a host name is served over a connection the browser does not trust.
- **The phone's job editor has three cards instead of one per setting**: the job, its runs and what gets carried. A refused Save shakes, says why under the field it concerns and scrolls there.
- **Windows keep Tab inside, close on Escape and give the focus back** to the button that opened them, confirmations included, and a job card opens from the keyboard through a button with its name.
- **Every control on the phone answers a press.** It dims while a finger holds it and gives way a little, selector segments and the floating button included.
- **On the phone, dropdowns and card menus open inside the screen in right-to-left languages.**

## 🐛 Fixed

- **Two accounts on one server are two places.** A job between two Nextcloud users, or between two access keys on one S3 endpoint, looked like a job pointing at itself, and ArrowLoop refused to start. A job whose two sides really are one place now stops alone and says why in its history, while the other jobs keep running.
- **A job that sets its own direction no longer takes the default's mode.** With mirror as the default, a job set to run right to left mirrored that way too, and a job set to mirror changed sides when the default direction changed. Direction and mode now go together, as the editor shows them: a job with a direction and no mode copies, and a mirror or move without a direction of its own stops and says it needs one.
- **A watched folder deleted and made again, or a stick plugged back under the same letter, is watched again** from the next minute. Until then the job ran only on its schedule.
- **A held run you allow is no unusual run.** Run anyway and Take back no longer leave a note about the deletions you just allowed, and the job does not learn from that run what it usually does.
- **Healthchecks.io hears nothing while a job's drive is unplugged**, also for a job with a command before the run. Such a job reported a failed run at every turn.
- **A job whose schedule was missed no longer makes the page ask for the findings without end.** Reading the findings confirmed the overdue note, the engine reported that as a change, and the page read the findings again, tens of thousands of times until the browser gave up or the job ran. The engine now reports only a real change, and the page asks at most once a second.
- **The duplicate search names its sides in whole words.** German read "linksn Seite", and several other languages declined the side word wrongly.
- **Enterprise File Fabric no longer wears Nasuni's mark.** Its own logo is gone, so the target picker shows the storage glyph.
- **A control carries one What's new dot.** On a narrow screen a changed strip and the link inside it, such as the bottom bar and More, each drew one on the same corner.
- **The file log and the run list no longer cut their words.** A long kind such as "Conflict, both versions kept" and a long path wrap instead.
- **Two folders with the same name are told apart.** Two folders called Musik both read as Musik, so the last changes said "Copied to Musik" twice; they now go by as many parent folders as it takes, such as "Handy/Musik" and "Ablage/Musik".
- **A job set to run only when asked stays that way when a default schedule is set.** Its empty schedule was taken as no schedule at all, so the default ran it on the clock. A job without a schedule of its own still follows the default.
- **The Cron field keeps the spaces you type**, and switching to Cron writes out the schedule already set instead of an empty field.
- **Overdue after says what it counts.** The setting was called Days without a run, which read wrong for a job that runs once a week. It counts the days from the scheduled run that was missed, and its (i) gives the weekly example.
- **A saved Matrix token or mail password goes only to the server it was saved for.** After changing the server, type it again. Send a test needs a password when the engine listens on the network, and a failed test names only the status the server answered.
- **Notifications and Healthchecks pings leave out passwords from a run's error**, as the bug report does: the parameters of a connection string such as `:sftp,host=...,pass=...:` and what a failed command before or after the run printed.
- **The bug report says only whether a mail address, a mail server or a Matrix room is set**, instead of naming them.

## 🌐 Translations

- **Every new text is in all 42 languages**, the failure reasons and the What's new list included.

## 1.9.0 - 2026-10-13

## ✨ Added

- **A job that missed its turn because its drive was away runs once the drive is back.** On a computer or in a container it used to wait for the next scheduled turn. Now it runs within a minute of the drive coming back, if a turn passed meanwhile, and a job that watches for changes starts watching the drive again. The phone already caught up at its next wake-up.
- **Groundwork for Android/data.** `arrowloop serve-data`, started as root or from the adb shell, opens the per-app folders Android keeps from other apps and hands them to the engine as a target called Android. As root it gives each new file to the app whose folder it lands in; from the adb shell it only reads. The phone app does not start it yet.

## ⚡ Improved

- **A reset code goes into the log once per ten minutes.** Asking again while a code is valid writes nothing, so the log does not fill up and the code you are typing stays good. The code stands on its own between the other lines, in yellow, and wrong codes show up in the log as a count at most once a minute.
- **A password reset or change ends whatever was under way.** A passkey being registered, a second factor being set up or a sign-in that started before the reset no longer survives it.

## 🐛 Fixed

- **A locked-out address can no longer keep guessing the reset code.** After five wrong codes the address waits a minute before any code is checked, the right one included. Behind a reverse proxy without `ARROWLOOP_TRUSTED_PROXIES` that wait applies to everyone, you as well.
- **Secrets stay on the server whatever case the configuration file spells its keys in.** The Matrix token, the webhook address and a job's commands reached the settings page when the file said `Notify` or `Jobs` instead of `notify` or `jobs`.
- **Forgetting a job's state is refused while another job's record cannot be checked**, for example on a share that is not mounted, since it might be the same file.
- **On Windows a change made just as a job starts watching is no longer missed.** Windows records changes for a folder only from the moment it is first asked, so a file saved in that instant waited for the next change or the next scheduled run.

## 1.8.0 - 2026-10-11

## ✨ Added

- **A forgotten password can be reset with a code from the log.** Forgot the password? on the login page has ArrowLoop write a one-time code into its log, valid for ten minutes. The new password takes two-factor authentication, every passkey and every other session with it, and the page lists what went. Whoever can read the container's log can do this, which the installation guide spells out; a password from `ARROWLOOP_PASSWORD_HASH` is not reset this way.

## ⚡ Improved

- **Every install has a key of its own.** It comes from `ARROWLOOP_APP_KEY`, or is drawn once into `app.key` beside the configuration. The password is stored as Argon2id peppered with it, and the authenticator secret is sealed with it, so a copy of `security.json` alone opens nothing. A password stored the older way works as before and is stored again the new way at the next login.
- **Without a password, a container refuses what a stranger on the network should never do.** Downloading or restoring the settings backup, deleting from the trash for good, forgetting a job's state and deleting a target answer that a password has to be set first. The phone app and the desktop window are not asked.
- **The Matrix token and the webhook address stay on the server.** The settings show them as dots, and saving without touching them keeps them.
- **Emptying or pruning the trash takes exactly what was shown.** A file binned after the confirmation came up stops the emptying instead of going with it.
- **A change has to arrive as JSON.** A page on another site can send a form to the port without the browser asking first; that is refused. A script that starts a run with curl adds `-H 'Content-Type: application/json'`.
- **An older ArrowLoop refuses data a newer one wrote**, for the run history, the job records and the login settings, instead of misreading them.

## 🐛 Fixed

- **A run cut off by quitting, a restart or a crash no longer vanishes from the history.** Quitting ArrowLoop stops a running job and waits until the run is recorded. When the program is killed instead, the run shows up at the next start as interrupted, with everything it had done. The files it finished stay settled, so the next run picks up where it ended.
- **Two changes to the password at once can no longer both win.** A change is written only if the password is still the one that was checked.
- **A flood of addresses can no longer lift a login lockout.** When the table of failed logins is full, the addresses that are not locked out go first.
- **A job whose two sides are one folder is refused also when the folder is reached through a symlink or spelled in another case.** Forgetting a job's state is refused when another job keeps its record in the same file.
- **`arrowloop hash-password` takes `-config`**, since the hash is made under that install's key, and refuses where no configuration is found.

## 1.7.0 - 2026-10-11

## ✨ Added

- **A run a safety brake refuses holds its job, and the app asks what to do.** Until now the run failed, the retries repeated it, and nothing let it through short of switching the brake off. The job is listed under Anomalies with the figures and the files the brake counted. Run anyway lets exactly that change through; if more has happened since, the job is held again with the new figures. Take back undoes the change where it was made: files one side lost are copied back from the other, and nothing is deleted. A finding whose cause goes away, such as a share that was not mounted, closes by itself.
- **A second brake holds a run that would overwrite most of the files.** That is what a folder looks like after something encrypted it in place. It is fifty percent by default, like the mass-delete brake, and shares its floor. A run that overwrites in bulk on your word keeps the content it replaces as a version, even on a job that keeps none.
- **Two notes say a job keeps failing or has missed its schedule.** Three failed runs in a row make the first, two days without a scheduled run the second. Neither holds anything, and an acknowledged note stays away until its cause has gone and come back.
- **A held job is reported.** The desktop app shows a notification of the system, the phone posts one on a channel of its own, and Matrix and the webhook get the message where they are set up. The notes are reported only when that is switched on.
- **Each job can have its own brakes.** They are set under Monitoring on the job's card on the Anomalies page, for a download folder that is emptied often or an archive where nothing should ever go.
- **A job can sync into one folder on a drive, picked rather than typed.** In the folder picker a plugged-in drive opens like any folder, and a new folder can be made on it. The job keeps the drive's identity, so it finds the folder again after the drive comes back under another letter.

## 🎨 Design

- **The phone's overview card for what waits is called Action centre** and lists the anomalies beside the conflicts and the bin.
- **The desktop app's notification has a sound of its own.** An arrow that whizzes in and hits a metal shield, made for ArrowLoop. Windows lets an installed program's notification play only its built-in sounds, so there the notification stays silent and ArrowLoop plays the sound itself, unless do not disturb is on or its notifications are switched off. On Linux the notification asks for the warning sound of the desktop's sound theme.
- **Adding a drive shows the name the system gives it.** The list reads "F:\ · Samsung T7" instead of just the letter, and that name fills the name field until you type your own.
- **The activity window's badge says only what happened to a file.** Replaced, Copied, Moved, Deleted and the like, without the folder: the paths underneath say where, and with a music folder synced into another music folder the folder's name told nothing.
- **ArrowLoop's own folder is hidden on Windows.** The `.arrowloop` folder that holds the bin and the kept versions gets the hidden attribute on every side that is a folder, a drive or a share, also where it is already there. On macOS and Linux its leading dot already hides it.
- **The file list under History says only what happened, too.** Replaced, Copied, Deleted and the like, as in the activity window; the arrow and the path beside it say where.
- **A job's card names a drive by its label.** A side on a registered drive read as `volume:` and a long identity; it reads as the drive's name and the folder on it, such as "externe_festplatte/opencloud".

## 🐛 Fixed

- **A folder kept by a cloud client that fetches files on demand is synced on Windows.** OpenCloud, OneDrive and Nextcloud mark such folders in a way that the engine took for a junction, so a job over them copied nothing from inside them and reported them as left out. They are ordinary folders again, and a real junction is still left alone and reported as a link. Files the client has not downloaded yet are fetched by it while the job reads them.

## 1.6.0 - 2026-10-03

## 🎨 Design

- **The download buttons name the system first.** The ARM64 builds read Windows or Linux over ARM64, in the App tab and in the phone app, like the x64 builds beside them.
- **The README shows the Android app as wide as the desktop app and the container,** with three phones in front of the clouds and servers ArrowLoop syncs with.
- **The Save button has a new floppy.** It is Material Design Icons' `content-save` (Apache 2.0), the same drawing GlimStone 3.1.6 uses. The old one came from Vecteezy under a licence that is not open, which F-Droid counts as a non-free asset.
- **The README's download buttons come in groups.** The server comes first, then the desktop apps, then the Android app, with more room between the groups. The screenshots are in the same order.
- **How it compares is back in the README.** The table that sets ArrowLoop against GoodSync, FreeFileSync, Syncthing and five other tools sits between What it does and Getting started.
- **The phone app draws a job's direction as arrows between its two folders.** The job form stacks the two sides, so "only to the right" and "only to the left" meant nothing there. The switch sits between the two folder fields with an arrow down, an arrow up and one for both ways, and a line under it names the side files come from and the side they go to. The job list and the global sync settings use the same arrows.
- **The phone app calls a side by its name.** The trash, the conflicts and the reading stage on the overview said left and right, like the direction did. They now say "On the device" or the target's name, and two folders on the device go by their last folder. A file in transfer shows an upload or a download mark instead of an arrow to the side, and the history drops the arrow, since each row already names the place.
- **One answer for several conflicts names a side only when they share it.** If the chosen conflicts come from jobs with different sides, the phone offers "Keep both" for all of them and leaves the rest to each card.

## ⚡ Improved

- **The Unraid buttons lead to ArrowLoop's entry in Community Applications.** In the App tab and in the phone app they said it was coming; the README has an Unraid button of its own, and the installation guide starts with the entry.
- **The phone app has a Save button for a new job.** Before, the form wrote the job as soon as it had a name and both sides, so it could start running before you had set its direction and schedule. A new job is written when you press Save, and Cancel leaves without one. An existing job still saves each change as you make it.

## 🐛 Fixed

- **Taking a job off the global sync settings on the phone keeps what it ran with.** The form used to reset it to both ways, sync and no schedule instead of starting from the global values.
- **A timed run on the phone waits when Android has cut the app off the network.** Android 16 takes the network from an app without the battery exemption a few seconds after it leaves the screen, while the engine keeps running for a while. A run its clock started in that time failed on the first lookup with "operation not permitted". Such a run is held and goes with the next wake-up, at most fifteen minutes later, when Android lets the app onto the network again. With battery optimisation switched off for ArrowLoop, as the settings suggest, runs stay on time.
- **A run started by hand on the phone keeps its network after the app is left.** Android 16 blocks an app without the battery exemption a few seconds after it leaves the screen, so a run that took longer than that lost its connection. A run in progress moves into the foreground service as the app goes away, shown by the ArrowLoop notification, and the service ends with the run.
- **Android's own bin is left out of a sync.** A file deleted in Android's file manager stays in its folder for thirty days under a name starting with `.trashed-`, and a download still being written starts with `.pending-`. Both were synced like any file, so emptying the bin on the phone looked like a mass deletion and tripped the brake. They are excluded by default, like the half-written files of other programs.
- **The number fields of the phone's sync settings can be emptied to type a new value.** The mass-delete brake, the files at once and the retry fields refilled themselves with the default the moment the last digit was deleted.

## 1.5.0 - 2026-09-29

## ✨ Added

- **The desktop app for Linux on ARM64.** The release has `arrowloop-linux-arm64` next to `arrowloop-linux-amd64`, the README and the App tab link to it, and it updates itself like the other builds. It needs WebKitGTK 4.1, as the amd64 build does.
- **`ARROWLOOP_TRUSTED_PROXIES`** names the reverse proxies whose `X-Forwarded-For` the login lockout may believe, so one stranger behind the proxy can no longer lock everybody out. See "Behind a reverse proxy" in the installation guide.
- **`ARROWLOOP_HOSTS`** adds names an installation without a password answers on, besides IP addresses and local names such as `nas.fritz.box`.

## 🎨 Design

- **New pictures on Google Play and F-Droid.** The first one shows the clouds and servers ArrowLoop syncs with, under the line "Sync it everywhere."; five dark screenshots of the app in a drawn phone follow, each under a short caption, in German and English. The feature graphic and the README banner use the same line.
- **A shorter README with pictures.** It shows the desktop app, the container and the Android app in the style of the store pictures, and the call for Android testers sits at the top where nobody can miss it. The long explanations are in the documentation.
- **The buttons in the phone's settings fill their card.** Each row shares the card's width between its buttons, and the desktop card has one row per system, so each ARM64 build sits next to its own.

## ⚡ Improved

- **The Android app is `arrowloop.halleluja.design`.** The same pattern as the other apps. Android treats a new package name as a different app, so this version installs next to an older one instead of replacing it. To keep your jobs and targets, export them under Settings, Back up and restore settings in the old app, import the file in the new one, then uninstall the old app.
- **The documentation covers everything the README explained.** New pages describe the interface, the comparison with other tools and the tests, and the fields `mode`, `retry` and `historyKeep` are documented for the first time.
- **F-Droid can build ArrowLoop from source.** F-Droid builds every app itself and refuses a source tree with prebuilt binaries in it. The Android project keeps its release version in `mobile/app.json`, where F-Droid reads it, and the engine can be compiled after the Android project is generated. The store listings call the app just ArrowLoop.
- **The Android app is about 5 MB smaller.** The release build runs R8, which drops the code and resources the app never uses, and the app carries no web view: Buy Me a Coffee opens in the browser, like PayPal.
- Wails is updated to 3.0.0-beta.27 and the SQLite driver to 1.60.1.

## 🐛 Fixed

### Your files

- **Copy only and Move never delete on the destination.** A file or folder deleted on the source was removed on the destination too, although these modes promise to remove nothing. Only Mirror carries a deletion across.
- **Mirror counts its own deletions against the safety brake.** Switching a job to Mirror, or a first Mirror run onto a full destination, stops when it would remove more than half of the files, and a Mirror whose source lists nothing is refused.
- **Move mode keeps an archived file when a name comes back.** A phone that reuses a name such as `IMG_0001.jpg` no longer overwrites the copy moved earlier; the old one is kept beside it as a conflict copy.
- **A folder that cannot be read stops the run** instead of counting as empty, which made its files look deleted on the other side. Folders the job excludes, such as `System Volume Information` on a drive root, are not opened at all.
- **Default excludes starting with `**/` also cover folders at the top of a job**, so a `.git` or `node_modules` right in the job's folder is left out like one further down.
- **A file changed during a run is left for the next run** instead of being overwritten or put in the trash. This also covers the losing side of a conflict you decided and the new name of a rename.
- **Names that differ only in case or Unicode form stay one file**, and exclude patterns on such jobs no longer bring deleted files back.
- **One-way jobs** forget a file gone from both sides, and a rename on the destination no longer repeats on every run.
- **A file dated in the future** syncs instead of waiting until its date.
- **Preview runs exactly what it showed.** A ticked row whose action changed in the meantime is skipped and logged.

### Security

- **The Android app's engine only answers the app.** Other apps on the phone could use its API on port 8422 and reach your files and saved cloud logins. The engine now requires a token that only ArrowLoop holds and proves itself before the app sends it.
- **Web pages you visit cannot drive ArrowLoop.** Requests started by another site are refused, and an installation without a password only answers on an IP address, a local name or a name in `ARROWLOOP_HOSTS`.
- **The login lockout holds under parallel tries**, so the second factor can no longer be guessed.
- **A connection test uses a saved password only when nothing else in the form changed.**
- **Adding a passkey asks for the password**, and a new password, in Settings or through `ARROWLOOP_PASSWORD_HASH`, removes all passkeys.
- **Before and after commands can only be set in `arrowloop.json`**, however the interface spells the keys.
- **Saved targets no longer show their secrets in the interface.** What counts as secret comes from rclone's own marking of each option.

### Targets

- **Targets go where `RCLONE_CONFIG` points.** The engine is meant to follow rclone's `RCLONE_CONFIG` variable, but kept its targets in rclone's default file instead, which on a computer is the user's own `rclone.conf`. It uses the file the variable names.

### Encrypted targets

- **The second crypt password (the salt) is stored the way rclone expects.** Targets saved by an earlier version keep working as they are. Typing the salt in again changes it, so copy the old `password2` line from `rclone.conf` first if files depend on it.

### Running jobs

- **A failed run is tried again on a computer and in a container.** The **After a failure** setting under Settings, Engine only took effect in the Android app. Elsewhere a failed job waited for its next scheduled time.
- **`arrowloop daemon` keeps run records as long as `historyKeep` says.** At start it trimmed the log to ninety days whatever the configuration asked for, even with `"0"`, which keeps every record.
- **Saving a job no longer stops the runs of other jobs.** Removing or pausing a job stops or skips its own waiting run, and an edited job runs as edited.
- **Folders under a watched job can be renamed on Windows again.**
- **A before or after command that leaves a process behind** no longer holds the run past its timeout or Cancel.
- **A before command can mount the job's drive**, and the after command runs when the drive is still missing afterwards.
- **Notification targets and Jobs at once apply on save.** The run log path says that it applies at the next start.
- **Shadow copies left by a crashed run are removed at the next start.**
- **A file another program has open for writing is copied** when Windows allows reading it.

### Desktop

- **The desktop window no longer opens by itself while ArrowLoop sits in the notification area.** Every start opened the main window, including the one after an update and the one at sign-in. Starting with the session keeps ArrowLoop in the notification area, and so does a start after something outside ended it while the window was there, as an update does. Starting it by hand still opens the window.
- **The update folder under ProgramData belongs to administrators only**, and uninstalling deletes only the files the installer put there.
- **The scheduled update no longer fails** while an older copy is still running.
- **macOS:** a program path with `&` or `<` no longer breaks start at login.

### Web interface

- **Adding a job before the list has loaded** can no longer save a list that holds only the new job.
- **A new target with a name that is taken** is refused instead of replacing the old one.
- **Pause and Remove change only that job.** Removing a job above an open form no longer blanks the page, and a failed job stays red until it succeeds again.
- **An expired session returns to the login**, the "engine unreachable" banner clears again, and failed actions say why.

### Android

- **The Android app no longer closes itself a few seconds after opening when disco is on.** The walking rainbow redrew the whole app ten times a second at the highest priority, and once a screen took longer than that to draw, the redraws piled up until the app stopped. A full overview after a large run was enough. The colours now move at a priority that a slow screen can skip.
- **A scheduled sync no longer crashes the Android app when Android's daily limit for background sync is used up.** Android 15 allows six hours of it a day and refuses more until the app is opened again. The wake-up is now skipped quietly, and a run that reaches the limit halfway stops cleanly and reports itself as failed.
- **A fresh install on Android points out missing file access.** Nothing asked for the permission before, so a job with a folder on the phone found nothing to read. The overview lists File access under Waiting for you until it is granted, and a tap opens Android's page for it.
- **The Android app starts on x86_64 devices.** On emulators and Chromebooks the engine stopped the moment it opened its first database, and the app only showed its error screen. The SQLite library makes file system calls that Android forbids on x86_64 and kills the process for; the engine hands SQLite versions of those calls that Android allows. Phones with arm64 were never affected.
- **The open envelope on the Email button keeps its tip.** Pressing the button cut off the top of the flap.
- **Background syncs no longer crash on Android 12 and later** without the battery exemption.
- **Only on Wi-Fi, only while charging and the battery floor are checked before a run starts.**
- **A second wake-up no longer stops a long run**, and a wake-up no longer stops the engine under the open app.
- **New photos keep triggering a sync**, and "Start the engine" on the trouble screen starts it.

### Container

- **The arm64 image is started and health-checked** before a release is published, like the amd64 one.

## 1.4.0 - 2026-09-27

## 🎨 Design

- **The providers you pick a new target from are README buttons**, on the web and on the phone: the logo at the start, the name beside it, three to a row in the dialog so every name stands at full size, and one or two per row on a phone. A button lights up in its brand's colour under the pointer, on keyboard focus or under a finger, and a name too long for its button gets smaller instead of being cut off. On the dark theme the glyphs of SFTP, SMB and the other protocols turn dark on a lit button instead of staying light grey.
- **The sidebar shudders properly after the logo's easter egg.** Each row is shoved sideways by the level's amount and swings back three times, smaller each time, as KnightLoader's does, instead of a quick tremble that was barely visible.
- **The two tray switches are named for what they do:** Close to the notification area and Minimise to the notification area, in every language.
- **The small window at the tray icon can be resized.** Drag any edge or corner; it keeps the size you leave it at, also after a restart, and does not get smaller than 300 by 360.
- **The closed envelope on the About card's mail button sits in the middle of the button**, as GlimStone 3.0.1 draws it. It stood a little too low.
- **Every target says whether it is connected.** On the Targets page and on the phone's overview and Targets tab, each target shows Connected or Not connected as soon as it appears, from the same check as the Test connection button. A target that is only a folder on this device shows none, since it has nothing to connect to. The phone used to read it from the storage figures, which many services give without connecting.
- **Test connection shows its answer on the button.** In the target form the button turns green with Connected and a check when the test passes, and red with Not connected and a cross when it fails, as on the phone; a failure also shakes it and names the reason above the buttons.
- **Each target is a card on its group's card.** On the Targets page every cloud, bucket, server and drive stands on a surface of its own instead of in rows divided by lines.
- **The small window at the tray icon keeps the logo in its gold.** Only the tray icon itself changes colour with what runs, and the two buttons at the bottom take the app's colours.
- **The small window at the tray icon shows every job once.** Runs lists each job with its latest run and how often it ran today, so a job that runs on every change no longer pushes one that runs once a day out of the list.
- **Each file change in the small window says when and from where to where.** It shows the time and the full path the file came from and went to, cut at the start when it is long so the file's name stays readable.
- **Buy Me a Coffee opens in a window on the phone.** The About card shows the same window as the desktop, with the appeal and Buy Me a Coffee's own page in it, so you give without leaving the app. PayPal still opens in the browser, because its wallet login needs a window an embedded page does not open reliably.
- **The phone offers ArrowLoop's other forms.** Settings has a card for the desktop app, with Windows, macOS and Linux, and one for servers, with Unraid marked as coming until its entry is listed, the Docker command to copy and the source code, the same README buttons as the web's Apps page. Every download is the newest release.

## 🐛 Fixed

- **Background activity on the phone is granted with one tap.** The switch opens Android's own prompt to let ArrowLoop run in the background, where it used to open the list of optimised apps. Some manufacturers have a background switch of their own that does not exempt the app from battery optimisation, which left the switch off although that one was on.
- **A WebDAV address with nothing at it fails the connection check.** A login that worked against the wrong path, such as OpenCloud's /dav/ where its files are under /remote.php/webdav/, passed the check in the form and then showed as unreachable on the target's card. The check says the login works but nothing is at that address.
- **The phone's folder picker opens a target.** Tapping a cloud or server in the list chose its top level at once, so no folder on it could be picked. It opens like any folder, you can go into its folders, make one there and choose it, and a job whose side already points into a target opens the picker in that folder.
- **The phone's About card names the release it runs.** It read ArrowLoop dev, because the engine inside the app was built without its version; it carries the same version as the desktop and the container.

## 1.3.0 - 2026-09-27

## ✨ Added

- **Conflicts has a tab of its own, with a count on the sidebar.** Every open conflict of every job stands there with both versions, their size and time and which one is newer, and Keep left, Keep right or Keep both decides one row or all the chosen ones, with the same outcome as choosing before a run. A decided conflict, or one whose set-aside copy is gone, drops off as runs end, and the phone opens the list from the overview.
- **Trash has a tab of its own, with a count on the sidebar.** It shows every job's trash on both sides with sizes and dates, puts files back, and deletes one file, one side or everything listed for good after asking with the count and size. The job editor links to it narrowed to that job, and the phone opens it from the overview.
- **The job card shows how fast a run moves.** Beside the progress line it reads the transfer speed, such as 12.4 MB/s, in your language's number format. The engine takes it from rclone's own count of the bytes moved, so a file that finishes between two updates still counts, and it shows only while bytes move. The phone's running card shows it too, and the files-a-second figure next to it uses your number format as well.
- **A job's history and the History tab fill in while the run goes.** New lines appear within a second as files are copied, moved or deleted, and History lists the running run with what it has done so far. Once the run is stored, both show exactly what a reload shows: no line twice, and search, filters and scrolling for more work as before.
- **The small window at the tray icon switches between Runs and Files.** Files lists the latest changes across all jobs in the same words as the history and adds new ones while a run goes. The window remembers the choice.

## 🎨 Design

- **The look follows GlimStone 3.0.0.** The folder picker blurs and darkens the page behind it like every other window, and on the phone the page behind a window is a little darker on the dark theme than on the light one.
- **Every tile in the target dialogs lights up, from the keyboard as well.** Tab through the providers when you add a target, and the focused tile fills with the brand's colour as it does under the pointer, its name and mark in white or near-black, whichever reads on that colour. A protocol such as SFTP or SMB has no brand and lights up in the accent instead of turning a darker grey. On the phone a tile fills the same way while your finger is on it, and so does a coin in the crypto window.
- **Dark marks stand out on the dark theme.** A provider mark that reached less than 3:1 against its tile is drawn lighter in the same hue, just far enough to reach 3:1, as GlimStone asks of a graphic, so it stays close to the brand's colour: Dropbox's blue becomes #2d7dff, Nextcloud's blue #0089d3. That newly covers 14 providers, among them Azure Blob Storage, Backblaze B2, Box and MinIO, and marks that were drawn much lighter, such as ownCloud and Scaleway, move back towards their own colour. Under the pointer the tile still fills with the brand's own colour.
- **Every line of the history says what happened to the file.** No line reads "did" any more. A conflict says whether both versions were kept or which one, a copy over an existing file reads "Replaced in …", a rename reads "Renamed in …" with the old name beside it, a file sent to the other side reads "Moved to …", and a deletion says when it went into the trash. Runs recorded before this version keep the general wording, such as "Copied to …" or "Deleted in …", since the finer difference was not written down then.
- **The job card's Activity is called History**, like the History tab, and has a close button of its own; Escape closes it too, and Options, History still opens and closes it. The phone uses the same name.
- **The History tab switches between Runs and Files with a selector above its card**, the same control as in the tray window.
- **Adding a job is a floating button in the window's bottom corner.** It stays put while the list scrolls, and the list leaves room under its last card so no button hides behind it.
- **Pages end on the sidebar's bottom line.** The History card, and any page scrolled to its end, stops level with the bottom of the sidebar, as the first row already stands level with its top.
- **Browse targets sits at the end of its path field** in the job editor, as tall as the field, and drops under it when the window is narrow.
- **Each mode explains itself.** Copy only, Mirror and Move carry an (i) in their own segment, in the job editor, in the global sync settings and on the phone. Clicking it opens the explanation and leaves the mode as it is.
- **"Transfer immediately" is called Real time**, in the schedule, on the job card and in the global sync settings.

## ⚡ Improved

- **The Windows installer puts ArrowLoop under Program Files for everyone on the computer** and asks for an administrator once, while it installs. It removes an installation under AppData\Local\Programs with its shortcuts and leaves your settings in `%APPDATA%\ArrowLoop` alone.
- **The installed app updates in the background, open or not.** A scheduled task called ArrowLoop Update runs once a day and after each start of the computer, as the system account, since nobody else may write to Program Files. Update automatically under Settings, General still switches it off, its log is `%ProgramData%\ArrowLoop\update.log`, and uninstalling removes the task.

## 🐛 Fixed

- **Deciding a conflict after the run changes the files.** The choices in an opened run in History started a new run, which found no conflict left, since the first run had already kept both versions, so nothing happened. The run now counts the conflicts it kept both versions of and links to Conflicts, where the choice takes effect.
- **A job's trash can be reached in the browser again.** Its list sat in a part of the job card that never showed; the Trash tab replaces it.
- **The history lists only what a run did to files.** A file both sides already held got a line of its own that read "did", which on a first run over a full folder buried the few real copies under thousands of lines. Those files now count as unchanged in the run's numbers and leave no line, and runs stored before this version drop those lines from the history, the job card and the tray window too.
- **Both lists in the tray window scroll.** It asked for only the last 5 runs or 12 files, so there was nothing to scroll to. It now starts with 10 runs or 20 files and loads more as you scroll to the end, like the History tab.
- **Check this job and Find duplicates can be opened.** Both sat in the same hidden part of the card. They are in the card's Options menu now and open under the card with a close button, like its history.
- **A renamed file's line in the history shows its size.** The size was read under the new name on the side still waiting for the rename, where there was nothing yet, so it came out as nothing.

## 1.2.0 - 2026-09-27

## ✨ Added

- **A run shows how far it has got before the first file moves.** Reading a large share can take minutes, and until now the job card showed a bar that ran back and forth next to "Starting", which looked like a hang. The card, on the desktop and on the phone, names each stage: reading the left side, checking it for links, the same for the right side, then comparing. Next to the bar it counts the files. While a side is read, the count is measured against the last run's record and reads "of about", since this run may find more. Speed and time left start afresh for each stage.
- **A job can follow the global sync settings, or leave them.** The job editor has a switch for it. While it is on, direction and schedule show the global values, greyed out. Turning it off writes the values the job runs with at that moment, so nothing changes until you edit one.
- **The folder picker walks your targets.** "Browse target" opens a configured cloud or server as a folder tree instead of taking its top level at once, and New folder creates the folder on the target.
- **The SMB form offers the shares Windows is connected to.** One click fills in server, user and domain. The folder picker shows a mapped drive's share next to its letter, such as `W: \\server\backup`.
- **A click on the icon in the notification area opens a small window at the icon**, the way OneDrive and the Nextcloud client do. It shows what is running now and the last five runs, with buttons to pause, to sync everything and to open ArrowLoop. A second click, a click elsewhere or Escape closes it, and a double click on the icon opens the main window.
- **The icon's menu is Open, Force sync, Pause sync or Resume sync, and Quit**, in the language the interface shows. Force sync starts every job straight away as if you had started each one by hand, so neither a pause nor the battery setting holds it back.
- **Sync can be paused from the notification area.** A pause holds every scheduled and watching run until you resume, stops the runs already going, and stays in place after a restart. The icon turns grey with a pause badge while it lasts.
- **The Windows installer asks about the shortcuts.** A page offers a Start menu entry and a desktop shortcut, both ticked, in German or English depending on the system. The next install, silent or not, starts from the last choice and removes a shortcut you left out.
- **The Windows installer installs for you alone**, under AppData\Local\Programs, so installing and updating need no administrator. An older installation for all users is removed on the way; that step asks for an administrator once. Run with `/S /relaunch`, it installs silently and starts ArrowLoop again afterwards, which is what an updater needs.
- **The desktop app keeps itself up to date.** Once a day it downloads a newer release in the background, checks it against the release's `checksums.txt` and starts it the next time you start ArrowLoop, with a note in the window once it is ready. An installed copy and a portable one both update where they are; Update automatically under Settings, General turns it off.
- **Every release lists the SHA-256 of its files in `checksums.txt`.** Windows also gets a portable `.exe` and macOS a `.zip` of the app, the files the desktop app updates itself from.

## 🎨 Design

- **The job card holds the full path and three buttons.** Pause, Run now and Options sit in one row with both sides' paths, which wrap instead of being cut short. Activity, Edit, Duplicate, Remove and Preview are in the Options menu. In a narrow window the buttons move under the path, and below 640 pixels the sidebar becomes a bar across the top.
- **The job editor lines up.** Settle time, fallback schedule and quiet hours stand under each other with fields of one width. The name stands over the left side and the state file over the right, and the direction button is larger and says the direction in words.
- **"What happens to the rest" is called Mode.** It is a selector in the job editor, as in the global sync settings, and its info bubble explains all three modes side by side, since two of them delete files.
- **Every page starts on the sidebar's top line.** The Settings tabs, the Jobs page's buttons and the card that opens Targets and History stood lower than the sidebar beside them; a card's title badge now meets that line.
- **The window options say what they do.** "Keep running in the notification area when closed" replaces "The close button hides the window", with a note on how to quit, and minimising reads "Minimised to the notification area".
- **The logo's easter egg is drawn anew.** Five quick presses on the logo, or one long press, send the arrows along the gap in the rings into the middle, where they curl into a ring. The ring spins the way the heads point, faster and faster, tightens, and throws the arrows out through the gap they came in by. A shock wave runs over the rings, the whole rail shudders from top to bottom, and two new arrows strike home and quiver. Every frame is computed, so the shafts bend smoothly, and the desktop app on macOS and Linux shows the bend too. The motion setting sets its pace and how hard the rail shakes; with motion off, or with reduced motion outside the storm, it does not play.
- **The look follows GlimStone 2.15.0.** The App tab and the About card use the README's download buttons, every selector spans its card, and cards, tabs and buttons get animations of their own.
- **The App tab offers each download as a README button.** At rest it is grey with the brand's mark. Under the pointer it takes the brand's colour, and a second line such as "x64" or "Universal" appears under the name. Windows on ARM hangs on the Windows button, and the APK's QR code hangs on the APK button, where it opens in a small window over the button. The Docker button copies the command that starts the container and says "Copied" for a moment. The source archive reads "Source code" over "ZIP archive", and Google Play and Unraid say "Soon" until their listings exist.
- **The About card gives and reports with the same buttons.** Buy Me a Coffee's button wears the vendor's own cup and lettering, the Email button's envelope opens under the pointer, and the give buttons stand a blank line apart from the sentences around them.
- **Every selector spans the width of its card**, including the weekday strip and the exclude sets. In the PayPal window the free amount stands under the presets.
- **The language picker opens the Look tab.** The General and App tabs have glyphs of their own, so the cog means Settings and nothing else.
- **More of the interface moves when something happens.** A tab's cards and new rows arrive one after another, a settings tab slides in from its side, the corners morph to a new shape, and a change of the rainbow wipes across the page. A copy button draws a check and pulses, the export pulses as well, a refused import or login shakes its message, and a run's file list fades in once it has loaded. The motion setting decides how much of this plays.
- **The crypto window's coin tiles light up in the coin's own colour** under the pointer, with the coin shown reversed.
- **On the phone, the About card has the same README buttons**, lit in the brand's colour while pressed, and the language card comes first in the settings.
- **On the phone, a button swells once when its work lands**: the copy button in the crypto window, and Export and Import on the settings page. The motion setting decides how far and for how long; at Off nothing moves.
- **A new install starts with motion at Gentle**, the middle level, as the other GlimStone apps do. Wild is one tap away, and a level somebody already chose stays as it is.

## ⚡ Improved

- **The desktop app runs on Wails v3.** It brings the notification area icon of its own that the small window needs, and the icon no longer depends on a separate library. The downloads keep their names.
- **Switching the icon off or on in Settings applies at once**, without a restart. On Windows and macOS the icon keeps its place in the notification area when it comes back.

## 🐛 Fixed

- **A job between two local folders or a mapped network drive no longer reads every file on every run.** The comparison asked each file for its checksum before looking at its size, and on a local disk that means reading the file to its end. The first run of a job over a full music library read both sides whole, the settled record read them again, and a run every few minutes started over before it finished, so it never did. A checksum that costs a full read is now fetched only where size and time cannot decide: a file whose time moved while its size did not, two edits of one file since the last run, or a job that insists on checksums. A copied file is still checked after the transfer.
- **Minimising and closing to the notification area work, and the icon answers reliably.** The icon was started so that it blocked the program's start: the watch that sends a minimised window to the notification area never began, and the icon's own window ran on no fixed thread, so clicks and redraws went missing now and then. The icon now belongs to Wails itself and stays in place however often the window hides and comes back.
- **The desktop window follows a run live.** On Windows the job card stayed on "Starting" until the run was over, because the window never received the run's progress: the webview hands a response over only once it is complete, and the live stream never completes. The app now sends each event into its windows directly, including the reading stages, and keeps only the newest progress per job so a run over many small files does not flood the window.
- **A stopped run shows up in the history.** Its record was written with the run's own stop signal still set, so it never arrived, and a run stopped from the Jobs page left no trace.
- **A new install starts without an example job.** The desktop app and the server wrote a disabled job called "example" on their first start, which then had to be deleted before the list was your own.
- **Stopping a run works while it compares files.** A checksum being read ignored the stop, so a stopped run went on reading the whole tree. The walk that looks for links on a local side ignored it too.
- **The "Add server or share" dialog speaks your language.** Its tile hints and names such as "SMB / Windows share" were English in every language.
- **A two-way job starts when the global mode is mirror or move.** It inherited that mode, which needs a source side, and the engine refused to run it.
- **The folder picker covers the whole window** instead of only the card it was opened from.
- **The phone draws the storage providers' marks the way the web interface does.** Proton Drive's mark was missing, and on the light theme several marks were darkened that the web interface shows in their own colours.

## 1.1.0 - 2026-09-25

## ✨ Added

- **A privacy policy**, `PRIVACY.md`: what ArrowLoop keeps on the device, what leaves it and where to, and what each Android permission is for.
- **The Google Play listing**, under `fastlane/`: the texts in English and German, the icon, the feature graphic and the screenshots. A release also builds the app bundle Play takes, signed with the release key.

## 🎨 Design

- **Give without leaving the app.** In the web interface and the desktop app, the coffee and PayPal buttons on the About card open a window instead of a browser tab. The coffee window holds Buy Me a Coffee's own form; the PayPal window asks how often and how much, then offers PayPal's button and a card button for anyone without a PayPal account, and gives monthly and yearly donations as well as one-off ones. Nothing from either service loads until its window opens. The Android app keeps its links. On macOS and Linux the desktop app's PayPal button opens PayPal's donation page in the browser instead, because the window's login needs a popup the app cannot open there.
- **The App tab offers each way to get ArrowLoop as a tile**, the same shape as in KnightLoader. The phone card has Google Play, marked "soon" until the listing is live, and the APK with the Android mark, with a Download button and a QR code button beside it that turns the tile into a code to scan. The app's version stands in the card's corner, linked to its release.
- **The second card offers what you are not already running.** In the container it offers the desktop app for Windows, Windows on ARM, macOS and Linux; in the desktop app it offers a server instead: Unraid's Community Applications, marked "soon" until the listing is live, the Docker image, whose tile copies the command that starts it, and the source code as Source code.zip, named in the reader's language.
- **Windows gets one download per processor, the installer.** The portable exe kept its settings under AppData like the installed program, so all it spared was the installation, and a Windows service belongs in a folder only administrators can change. `arrowloop service` says so too, since the service also runs the jobs' before and after commands as LocalSystem.
- **The README's download buttons sit right under the description**, before the donation text, and start with a Docs button for the manual.
- **The README's download rows gain Windows on ARM, a source button and a second one for the phone**: Google Play, drawn without a link until the listing is live, beside the APK.
- **The look follows GlimStone 2.11.0**, whose App tab this is: the tiles and their marks come from the design language, so every app offers its downloads the same way. The page behind a window is blurred and a little darker. In the round shape every button, tab, badge and switch is a true pill, a fresh install starts on soft corners, and a fourth shape hides behind square for whoever keeps clicking it.

## ⚡ Improved

- **The Android app no longer asks for the one-tap battery exemption.** Its switch opens the battery optimisation list instead, where ArrowLoop is set to not optimised. The prompt needs a permission Google Play grants to few kinds of app.
- **The Android app's data stays out of Android's cloud backup**, since it holds the access details of your storage targets. The settings backup in the app is the way to move a setup to another phone.

## 🐛 Fixed

- **The phone's settings page is titled "Settings"**, not "Settings section", which is the name of the web interface's section picker.
- **A file keeps its capitals in the preview and the history.** Where one side ignores case, as a phone's shared storage does, the preview listed "garden plan.pdf" and the history logged a deletion, a conflict or an unchanged file the same way. Both show the name as the side holding the file spells it.
- **Counts and times no longer read "1 files" or "1 minutes ago".** The phone's overview shows how many files moved as a number and a run's length as minutes and seconds, and the phone shows when something happened as a date and time. In the web interface "5 minutes ago" comes from the browser, with the right plural in every language. The statistics' run count and the unhashed-file note put the number after a colon.
- **With the theme on System, a light desktop shows the Sunflower accent**, as Light picked by hand does. It showed an olive one.
- **A dropdown answers the mouse wheel only after it has been clicked or reached with Tab.** Scrolling the page with the pointer over one no longer changes its value.
- **Links out of the desktop app open in the default browser.** On macOS and Linux the GitHub and email buttons and the version numbers on the About card did nothing, and so did the downloads and the version link on the App tab, because the app's window cannot open a second one. On Windows they opened a bare window with no address bar. They now go to the default browser or mail program on every platform.

## 1.0.0 - 2026-09-25

The first release of ArrowLoop: two-way sync between any two places rclone reaches, run on a schedule, in real time or by hand, with every change shown before it happens and a record of what both sides last agreed on. It runs as a container, a desktop app on Windows, macOS and Linux, and an Android app.

## ✨ Added

- **Two-way sync decided against a record.** Each run compares the left side now, the right side now and what the two agreed on last time, so "here but not there" is never a guess. An edit beats a deletion, and an edit on both sides keeps both versions under the plain name and a `.conflict-` name, on both sides, and the job still converges.
- **Every target rclone has**, built in as a library: local folders, SMB, SFTP, WebDAV (Nextcloud, OpenCloud), S3-compatible storage, OneDrive, Google Drive, Dropbox and the rest. A cloud that signs in through a browser takes a token made once.
- **One-way jobs, a mirror and a move mode**, besides two-way sync. A one-way job restores its destination instead of skipping what changed there.
- **Nothing is deleted outright.** A deletion moves the file into the side's own trash, which the interface lists and restores from. A run that would delete more than half the known files stops, and a side that suddenly lists nothing is not believed.
- **A record is written only when both sides really agree.** The engine re-reads both sides after every action, a crash at any step leaves a state that is smaller than reality but never wrong, and a consistency check finds a record that went wrong some other way.
- **Names that differ only by Unicode form or by case** are matched as one file where either side cannot tell them apart, and a renamed folder is moved instead of copied again.
- **Half-written files wait.** A file has to sit unchanged for a quiet period before it travels, and the names programs use while still writing never travel at all.
- **Files another program holds open** are postponed with that as the reason, and on Windows with administrator rights, as `arrowloop service` has, a plain copy of one is read from a shadow copy of its volume instead.
- **Schedules, real time and runs at start.** A job runs on a cron schedule, when a local side changes, once when the program starts, or when somebody presses the button. A job never overlaps itself, and a failed scheduled run is tried again a few times before it waits for the clock.
- **Commands before and after a run**, to write a database dump or stop a service first and start it again afterwards. They can only be written in `arrowloop.json`, since anybody who can reach the interface could otherwise run anything on the machine.
- **Every change can be reviewed first.** A preview lists what a run would do, single changes can be dropped from it, and a conflict can be decided by hand.
- **Every run is written down**, with a line per file that says what happened and where: uploaded, downloaded, deleted locally or in the cloud, copied to a drive. Notifications go to Matrix or a webhook, for failures only unless asked for more.
- **A web interface** for jobs, targets, the history, the trash and every setting, protected by a password, two-factor authentication and passkeys. The whole setup exports to one file and imports back.
- **A desktop app** for Windows (also on ARM), macOS and Linux, with the same interface in its own window, a tray icon and start at sign-in. Nothing listens on the network.
- **An Android app** that runs the engine on the phone, so the phone's own photos and folders can take part in a job, with the jobs, the history and the settings of the web interface.
- **A container image** for amd64 and arm64, with an Unraid template, and a single binary with a command line for scripts: `sync`, `run`, `daemon`, `jobs`, `history` and `service`.
- **Encryption at the destination**, a bandwidth limit with a timetable, versions kept of overwritten files, and a check for free room before a scheduled run starts.

## 🎨 Design

- **The look is GlimStone 2.9.0**, the design language shared with BombVault, KnightLoader and TrickWork: light and dark themes, corner shapes, an accent colour of your own or a rainbow palette, and a hidden Disco mode.
- **Labels as text, symbols or both**, set separately for buttons, the sidebar and tabs, without the layout moving when they change.
- **Three motion levels and a hidden fourth**, from off to wild and storm, in the browser and on the phone, where cards fly in on every tab and a page springs back at its edges. Asking the system for reduced motion stills the three levels you can pick.
- **42 languages**, the same in the interface and the phone app, set in Noto Sans.
