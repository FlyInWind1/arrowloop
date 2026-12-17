import assert from "node:assert/strict";
import { test } from "node:test";
import { relayAddressError, relaySaid, relayState, relayUsageLine, relayViaBadges, relayWayLines } from "@glimstone/core/relayCard";
import { de, en } from "../../web/src/lib/i18n.data.ts";
import { memberRoutes, relayText, relayUsageShown } from "../../web/src/lib/relayText.ts";
import { translator } from "./translate.ts";

test("the relay card counts today's traffic against the daily limit in the reader's language", () => {
  assert.equal(relayUsageLine({ used: 340_000_000, daily: 2_000_000_000 }, relayText(translator(de)), "de"), "Heute übertragen: 340 MB von 2 GB");
});

test("a relay without a daily limit is counted without one", () => {
  assert.equal(relayUsageLine({ used: 1_200_000_000, daily: 0 }, relayText(translator(en)), "en"), "Transferred today: 1.2 GB");
});

test("a self-hosted ParleyPort that answers is named by its host", () => {
  const words = relayText(translator(en));
  const state = relayState({ form: "own", connected: true, address: "wss://relay.example.org/relay/connect" }, words);
  assert.equal(state.word, "Connected");
  assert.equal(relaySaid("own", state.status, "wss://relay.example.org/relay/connect", words), "Your instances reach each other through your ParleyPort at relay.example.org.");
});

test("a self-hosted ParleyPort without an address says no connection in its badge and the missing address at its field", () => {
  const words = relayText(translator(en));
  assert.equal(relayState({ form: "own", connected: false, address: "  " }, words).word, words.notConnected);
  assert.equal(relayAddressError("", undefined, words), words.addressMissing);
  assert.equal(relayAddressError("wss://relay.example.org", undefined, words), undefined);
  assert.equal(relayAddressError("", "Not a relay address", words), "Not a relay address", "a refusal outranks the missing address");
});

test("the relay card names each way the approved members take once, in the words of the pairing bars", () => {
  const words = relayText(translator(en));
  const routes = memberRoutes([
    { approved: true, route: "relay" },
    { approved: true, route: "lan" },
    { approved: true, route: "lan" },
    { approved: false, route: "yggdrasil" },
    { approved: true },
  ]);
  assert.deepEqual(
    relayViaBadges(routes, words).map((via) => via.word),
    [en["pairing.routeLan"], en["pairing.routeRelay"]],
  );
  assert.deepEqual(memberRoutes([{ approved: false, route: "relay" }]), []);
});

test("an instance that follows the relay another one serves names it, without ParleyPort's limits or count", () => {
  const words = relayText(translator(en), "Cellar");
  assert.equal(relaySaid("project", "ok", "", words), "Your instances reach each other through your instance Cellar.");
  assert.equal(relaySaid("own", "ok", "wss://relay.example.org", words), "Your instances reach each other through your instance Cellar.");
  assert.deepEqual(relayWayLines("project", words), [
    "Your instance Cellar serves your group as its relay. The others switch to it on their own.",
    "Your own relay has no daily limit.",
  ]);
  assert.equal(relayUsageShown({ follows: "Cellar", usage: { used: 340_000_000, daily: 2_000_000_000 } }), undefined);
  assert.deepEqual(relayUsageShown({ usage: { used: 1, daily: 2 } }), { used: 1, daily: 2 });
});
