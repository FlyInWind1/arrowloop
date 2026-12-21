import assert from "node:assert/strict";
import { test } from "node:test";
import { relayAddressError, relayLimitLine, relayRoutes, relaySaid, relayState, relayUsageLine, relayViaBadges, relayWayLines } from "@glimstone/core/relayCard";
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
  ]);
  assert.equal(relayUsageShown({ follows: "Cellar", usage: { used: 340_000_000, daily: 2_000_000_000 } }), undefined);
  assert.deepEqual(relayUsageShown({ usage: { used: 1, daily: 2 } }), { used: 1, daily: 2 });
  assert.equal(relayLimitLine("project", ["relay"], undefined, words, "en").text, en["relay.noLimitOwn"]);
  assert.equal(relayRoutes("project", words)[1], en["relay.routeYggdrasilInstance"]);
  assert.equal(relayRoutes("own", words)[1], en["relay.routeYggdrasilInstance"]);
});

test("a self-hosted ParleyPort taken over from another instance names the instance it came from", () => {
  const words = relayText(translator(en), "", "Cellar");
  assert.equal(
    relaySaid("own", "ok", "wss://relay.example.org/relay/connect", words),
    "Your instances reach each other through your ParleyPort at relay.example.org, which Cellar entered for the group.",
  );
  assert.deepEqual(relayWayLines("own", words), [
    "Cellar entered this ParleyPort for the whole group, and every instance follows it.",
  ]);
  assert.equal(relayText(translator(en)).ownSentence, en["relay.ownSentence"]);
});

test("the Yggdrasil step names the relay's limit on ParleyPort alone", () => {
  const words = relayText(translator(de));
  assert.equal(relayRoutes("project", words)[1], de["relay.routeYggdrasil"]);
  assert.equal(relayRoutes("own", words)[1], de["relay.routeYggdrasilOwn"]);
  assert.ok(!relayRoutes("own", words).some((step) => step.includes("Limit")));
});

test("ParleyPort counts today against its limit while a member goes through the relay, and says no limit when all go directly", () => {
  const words = relayText(translator(en));
  const usage = { used: 340_000_000, daily: 2_000_000_000 };
  assert.deepEqual(relayLimitLine("project", ["lan", "relay"], usage, words, "en"), { text: "Transferred today: 340 MB of 2 GB. Everyone shares the project's relay, so what it passes on has a daily limit.", value: 0.17 });
  assert.equal(relayLimitLine("project", ["lan"], usage, words, "en").text, en["relay.noLimitLan"]);
  assert.equal(relayLimitLine("project", ["yggdrasil"], usage, words, "en").text, en["relay.noLimitYggdrasil"]);
  assert.equal(relayLimitLine("own", ["relay"], usage, words, "en").text, en["relay.noLimitOwn"]);
});
