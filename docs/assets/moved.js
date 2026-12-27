// Addresses from before the manual was split into smaller pages. Links in old issues still lead to them.
{
  const moved = {
    "configuration/": {
      "": "reference/job-file/",
      "per-job": "reference/job-file/#fields",
      "whole-file": "reference/job-file/#global",
      "files-without-permission": "jobs/files/#no-access",
      "checking-both-sides-after-a-run": "jobs/transfer/#check",
      "when-the-connection-drops": "jobs/transfer/#connection",
      "copy-only-mirror-or-move": "jobs/modes/#choose",
      "waiting-until-a-file-is-old-enough": "jobs/modes/#hold-back",
      "exclude-patterns": "jobs/files/#exclude",
      "include-patterns": "jobs/files/#include",
      "shared-lists": "jobs/files/#shared-lists",
      "lists-from-files": "jobs/files/#shared-lists",
      "keeping-old-versions": "jobs/trash/#versions",
      "upper-and-lower-case": "jobs/conflicts/#case",
      "comparing-files": "jobs/transfer/#compare",
      "watching": "jobs/schedule/#watch",
      "running-at-start": "jobs/schedule/#start",
      "only-when-it-is-due": "jobs/schedule/#start",
      "one-job-after-another": "jobs/schedule/#chain",
      "groups": "jobs/list/#groups",
      "a-job-never-overlaps-itself": "jobs/schedule/#overlap",
      "after-a-failure": "jobs/schedule/#failure",
      "anomalies": "safety/#findings",
      "commands-before-and-after-a-run": "reference/commands/",
      "through-a-vpn": "storage/vpn/#set-up",
      "wifi-without-vpn": "storage/vpn/#wifi",
      "every-run-is-written-down": "jobs/history/#keep",
      "notifications": "settings/notifications/",
      "status-for-dashboards": "reference/other-programs/#status",
      "the-settings-tiles": "settings/look/",
      "backup-and-restore": "settings/backup/#export",
      "automatic-backups": "settings/backup/#automatic",
      "moving-over-from-foldersync-or-luckybackup": "settings/backup/#import",
      "services-that-sign-in-through-a-browser": "storage/targets/#browser-sign-in"
    },
    "interface/": {
      "": "jobs/list/",
      "finding-your-way": "settings/look/#sidebar",
      "the-overview": "jobs/list/#overview",
      "the-first-start": "first-job/",
      "sort-filter-and-search": "jobs/history/#lists",
      "a-jobs-page": "jobs/list/#page",
      "the-preview": "jobs/preview/",
      "making-and-editing-jobs": "jobs/modes/#choose",
      "targets": "storage/targets/#add",
      "rclone-flags": "storage/targets/#flags",
      "through-tor-or-another-socks-proxy": "storage/vpn/#tor",
      "targets-built-on-another-target": "storage/layers/",
      "drives": "storage/drives/",
      "new-jobs-drafts-and-held-jobs": "jobs/list/#status",
      "building-a-schedule": "jobs/schedule/#set",
      "what-is-running-now": "jobs/list/#run",
      "direction": "jobs/modes/#choose",
      "conflicts": "jobs/conflicts/",
      "trash": "jobs/trash/",
      "history": "jobs/history/",
      "anomalies": "safety/#findings",
      "settings": "settings/look/",
      "pairing": "devices/pairing/#words",
      "the-fortress": "devices/pairing/#fortress",
      "info": "installing/#updates",
      "whats-new": "settings/look/#whats-new",
      "the-look": "settings/look/#design",
      "on-the-phone": "devices/phone/",
      "tasker-and-macrodroid": "devices/phone/#tasker",
      "who-can-reach-it": "settings/security/#proxy"
    },
    "cli/": {
      "": "reference/cli/",
      "sync": "reference/cli/#sync",
      "jobs": "reference/cli/#jobs",
      "web-and-daemon": "reference/cli/#web",
      "run-due": "reference/cli/#run-due",
      "from-the-desktop-app": "reference/cli/#where",
      "on-a-timer": "reference/cli/#run-due",
      "service": "reference/cli/#service",
      "hash-password": "reference/cli/#hash-password",
      "allow-host": "reference/cli/#allow-host",
      "unseal": "reference/cli/#unseal"
    },
    "decisions/": {
      "": "reference/decisions/",
      "renames": "reference/decisions/#renames",
      "when-two-names-are-one-file": "reference/decisions/#names",
      "what-it-will-not-carry": "reference/decisions/#not-carried",
      "empty-directories": "reference/decisions/#not-carried"
    },
    "testing/": {
      "": "reference/testing/"
    },
    "installing/": {
      "as-a-container": "installing/docker/#compose",
      "permissions-of-copied-files": "installing/docker/#permissions",
      "a-password-for-the-interface": "settings/security/#password",
      "what-the-password-encrypts": "settings/security/#encryption",
      "a-forgotten-password": "settings/security/#forgot",
      "the-environment-variable": "installing/docker/#password",
      "behind-a-reverse-proxy": "settings/security/#proxy",
      "opening-it-under-a-name-of-your-own": "settings/security/#names",
      "jobs-from-other-programs": "reference/other-programs/#jobs",
      "on-unraid": "installing/docker/#unraid",
      "on-truenas": "installing/docker/#truenas",
      "as-a-desktop-application": "installing/desktop/",
      "as-a-flatpak": "installing/desktop/#flatpak",
      "as-an-appimage": "installing/desktop/#linux",
      "on-arch-linux-and-nixos": "installing/desktop/#arch-nixos",
      "starting-with-the-system": "installing/desktop/#autostart",
      "the-notification-area": "installing/desktop/#tray",
      "why-the-task-runs-as-system": "installing/#updates",
      "uninstalling": "installing/desktop/#windows",
      "trying-it-locally": "installing/#binary",
      "on-android": "installing/android/",
      "from-the-phone-to-a-computer": "storage/targets/#nas",
      "between-paired-devices": "devices/pairing/#share",
      "as-a-single-binary": "installing/#binary",
      "syncing-between-two-places-over-the-internet": "devices/pairing/#relay"
    },
    "safety/": {
      "nothing-is-deleted-outright-unless-you-said-so": "safety/#protects",
      "confirming-deletions": "safety/#confirm",
      "the-brakes-are-yours-to-switch-on": "safety/#brakes",
      "the-mass-delete-brake": "safety/#brakes",
      "the-mass-change-brake": "safety/#brakes",
      "the-guard-against-an-empty-side": "safety/#brakes",
      "a-refused-run-holds-the-job": "safety/#held",
      "unusual-runs": "safety/#findings",
      "half-written-files": "safety/#protects",
      "excluding-never-deletes": "jobs/files/#exclude",
      "a-record-is-only-written-when-both-sides-really-agree": "safety/#interrupted",
      "one-file-failing-does-not-stop-the-run": "safety/#interrupted",
      "room-is-checked-before-an-automatic-run-starts": "safety/#protects",
      "the-first-run-merges": "jobs/modes/#choose",
      "a-consistency-check-for-the-failure-nothing-else-can-see": "jobs/list/#page",
      "a-crash-is-survivable-at-every-step": "safety/#interrupted"
    },
    "troubleshooting/": {
      "the-run-was-refused-and-nothing-happened": "troubleshooting/#held",
      "an-ftp-server-says-its-login-limit-is-reached": "troubleshooting/#ftp",
      "the-destination-does-not-exist-yet": "troubleshooting/#missing",
      "a-server-with-its-own-certificate-is-refused": "troubleshooting/#certificate",
      "files-keep-copying-back-and-forth": "troubleshooting/#again",
      "a-file-never-syncs-and-is-not-reported-as-an-error": "troubleshooting/#never",
      "a-run-fails-because-a-file-was-left-for-later-twice": "troubleshooting/#left-twice",
      "the-job-has-not-run-for-days": "troubleshooting/#idle",
      "the-container-restarts-over-and-over": "troubleshooting/#restarts",
      "arrowloop-asks-for-the-password-of-your-targets": "troubleshooting/#rclone-password",
      "the-interface-is-empty": "troubleshooting/#empty",
      "where-the-state-lives-and-what-happens-without-it": "troubleshooting/#start-over",
      "still-stuck": "troubleshooting/#report"
    }
  };

  const home = new URL('../', document.currentScript.src).href;

  function follow() {
    const pages = moved[location.href.split(/[?#]/)[0].slice(home.length)];
    const anchor = decodeURIComponent(location.hash.slice(1));
    if (!pages || document.getElementById(anchor)) return;
    const to = pages[anchor] ?? pages[''];
    if (to) location.replace(home + to);
  }

  follow();
  addEventListener('hashchange', follow);
}
