import assert from "node:assert/strict";
import { test } from "node:test";
import { learnTargets } from "../../web/src/lib/targetLabels.ts";
import { crumbsOf, fallbackFor, pickView } from "./pickView.ts";

const silent = { id: "eb7ff8a8837b", path: "eb7ff8a8837b:Photos" };

test("a target that did not answer keeps the picker on it rather than on an empty top", () => {
  learnTargets([{ name: "eb7ff8a8837b", label: "deadnas" }]);
  assert.deepEqual(pickView({ at: "", opening: null, silent, busy: false, entries: 0 }), {
    place: "deadnas: Photos",
    list: false,
  });
  learnTargets([]);
});

test("the picker does not ask a silent target a second time for its top", () => {
  assert.equal(fallbackFor("eb7ff8a8837b:Photos", "eb7ff8a8837b:", "eb7ff8a8837b"), undefined);
});

test("a folder that could not be read on a target that answered falls back to the target's top", () => {
  assert.equal(fallbackFor("eb7ff8a8837b:Gone", "eb7ff8a8837b:", undefined), "eb7ff8a8837b:");
});

test("a silent target named from the phone's side falls back to the phone's folders", () => {
  assert.equal(fallbackFor("eb7ff8a8837b:Photos", "", "eb7ff8a8837b"), "");
  const view = pickView({ at: "", opening: null, silent, busy: false, entries: 3 });
  assert.deepEqual(view, { place: "", list: true });
});

test("a folder inside a target keeps its listing when a subfolder does not answer", () => {
  const view = pickView({ at: "eb7ff8a8837b:Photos", opening: null, silent: { ...silent, path: "eb7ff8a8837b:Photos/2026" }, busy: false, entries: 2 });
  assert.equal(view.list, true);
});

test("the folder being opened heads the picker while it is listed", () => {
  learnTargets([{ name: "eb7ff8a8837b", label: "deadnas" }]);
  assert.deepEqual(pickView({ at: "", opening: "eb7ff8a8837b:Photos", silent: null, busy: true, entries: 0 }), {
    place: "deadnas: Photos",
    list: true,
  });
  learnTargets([]);
});

test("the way to a folder on the phone is one step per folder", () => {
  assert.deepEqual(crumbsOf("/storage/emulated/0/Download", "/storage/emulated/0/Download"), [
    { label: "/", path: "/" },
    { label: "storage", path: "/storage" },
    { label: "emulated", path: "/storage/emulated" },
    { label: "0", path: "/storage/emulated/0" },
    { label: "Download", path: "/storage/emulated/0/Download" },
  ]);
});

test("a target heads the way under the name the picker shows for it", () => {
  assert.deepEqual(crumbsOf("eb7ff8a8837b:Photos/2026", "Home NAS: Photos/2026"), [
    { label: "Home NAS:", path: "eb7ff8a8837b:" },
    { label: "Photos", path: "eb7ff8a8837b:Photos" },
    { label: "2026", path: "eb7ff8a8837b:Photos/2026" },
  ]);
  assert.deepEqual(crumbsOf("", ""), []);
});

test("a way from the server's root keeps its slash", () => {
  assert.deepEqual(crumbsOf("eb7ff8a8837b:/", "Home NAS: /"), [{ label: "Home NAS: /", path: "eb7ff8a8837b:/" }]);
  assert.deepEqual(crumbsOf("eb7ff8a8837b:/srv/media", "Home NAS: /srv/media"), [
    { label: "Home NAS: /", path: "eb7ff8a8837b:/" },
    { label: "srv", path: "eb7ff8a8837b:/srv" },
    { label: "media", path: "eb7ff8a8837b:/srv/media" },
  ]);
});
