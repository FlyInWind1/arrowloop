// The window for giving from a crypto wallet.
//
// Every network a donor can pick carries its own address, so a chain the
// recipient cannot receive on cannot be offered: one 0x address listed under
// "Tether" beside Tron would lose the money of anyone who picked Tron. The donor
// picks the coin first and the chain second, each in its own row. The address
// sits above the picker, since it is what the window is opened for.
//
// The component holds no state and touches no `document`; the app owns the
// selection, Escape, the portal and the toast. The window draws the address as
// a QR code and a coin's mark from the core's set by itself; `renderQr` and
// `renderMark` let an app draw its own instead.
import type { CSSProperties, ReactNode, Ref } from "react";
import { coinTile, qrCode, type CryptoCoin, type CryptoNetwork, type TileMark } from "@glimstone/core";
import { CRYPTO_MARKS } from "@glimstone/core/cryptoMarks";
import { hueVars } from "../appearance.ts";
import { Button } from "./Button.tsx";
import { IconClose } from "./glyphs.tsx";
import { BrandMark } from "./ReadmeButton.tsx";
import { useLabelMode } from "./useLabelMode.ts";
import { WindowLead } from "./WindowLead.tsx";

export type { CryptoCoin, CryptoNetwork } from "@glimstone/core";

export interface CryptoDonateDialogProps {
  /** The coins on offer. See the rule at the top of this file. */
  coins: CryptoCoin[];
  /** What is shown right now. The app owns this, so it can remember it. */
  coin: CryptoCoin;
  network: CryptoNetwork;
  /** Picking a coin lands on that coin's first network rather than keeping the
   *  previous chain, which the donor never checked against the new coin. */
  onPick: (coin: CryptoCoin, network: CryptoNetwork) => void;
  text: {
    title: string;
    /** The app's appeal, the same in every giving window. */
    appeal: string;
    /** One sentence saying what to do: pick a currency and a network, then scan
     *  or copy. */
    intro: string;
    /** The label over the chain row ("Networks"). */
    networks: string;
    copyLabel: string;
    closeLabel: string;
  };
  /** Draws the address in place of the window's own QR code. */
  renderQr?: (value: string) => ReactNode;
  /** Draws a coin's mark in place of the core's. */
  renderMark?: (coin: CryptoCoin) => ReactNode;
  /** Copy the address and say so in a toast, in the app's own words. */
  onCopy: (coin: CryptoCoin, network: CryptoNetwork) => void;
  onClose: () => void;
  /** The window's own card, for the app's Escape handling and focus trap. */
  ref?: Ref<HTMLDivElement>;
}

const MARKS: Record<string, TileMark | undefined> = CRYPTO_MARKS;

// A camera reads dark modules on a light ground, so these two colours stay put in every theme.
function AddressQr({ value }: { value: string }) {
  const code = qrCode(value);
  const side = code.size + 8;
  return (
    <svg className="glim-give-qr" aria-hidden="true" viewBox={`-4 -4 ${side} ${side}`} shapeRendering="crispEdges">
      <rect x={-4} y={-4} width={side} height={side} fill="#ffffff" />
      <path d={code.path} fill="#161616" />
    </svg>
  );
}

function CoinMark({ coin, renderMark }: { coin: CryptoCoin; renderMark?: (coin: CryptoCoin) => ReactNode }) {
  if (renderMark) return renderMark(coin);
  const mark = MARKS[coin.id];
  return mark ? <BrandMark svg={mark.svg} hover={mark.hover} /> : null;
}

// The chosen coin at the head of the window, on a band in its own colour.
function CoinLogo({ coin, tile, renderMark }: { coin: CryptoCoin; tile: CryptoCoin["tile"]; renderMark?: (coin: CryptoCoin) => ReactNode }) {
  return (
    <span className="glim-window-logo" style={tile && ({ "--tile": tile.color, "--tile-ink": tile.ink } as CSSProperties)}>
      <CoinMark coin={coin} renderMark={renderMark} />
    </span>
  );
}

// A coin's rainbow position and its own colour, which its tile and its chosen chain both wear.
function coinColour(tile: CryptoCoin["tile"], index: number): CSSProperties {
  return { ...hueVars(index), ...(tile && { "--tile": tile.color, "--tile-ink": tile.ink }) } as CSSProperties;
}

export function CryptoDonateDialog({
  coins,
  coin,
  network,
  onPick,
  text,
  renderQr,
  renderMark,
  onCopy,
  onClose,
  ref,
}: CryptoDonateDialogProps) {
  // `reactive` shows both mark and ticker here: somebody searching a grid of
  // coins should not have to hover every tile to find USDT.
  const mode = useLabelMode("buttons");
  const showMark = mode !== "text";
  const showTicker = mode !== "glyph";
  const coinIndex = coins.findIndex((c) => c.id === coin.id);
  const tile = coinTile(coins, coin);
  return (
    <div
      className="glim-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-glim="CryptoDonateDialog"
        data-glim-title={text.title}
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cryptodonate-title"
        className="glim-modal-card glim-window glim-window--picture"
      >
        <WindowLead
          id="cryptodonate-title"
          picture={<CoinLogo coin={coin} tile={tile} renderMark={renderMark} />}
          title={text.title}
          sub={text.appeal}
          hint={text.intro}
        />

        <div className="glim-give-body glim-give-body--scroll">
          <div className="glim-give-well">
            {renderQr ? renderQr(network.address) : <AddressQr value={network.address} />}
            {/* Never shortened, since an address is checked by eye before
                sending. `dir="ltr"` keeps it left-to-right in a right-to-left
                interface. */}
            <p dir="ltr" className="glim-give-address">
              {network.address}
            </p>
            {/* The chain row sits directly under the address it changes, and
                shows even for a coin with one chain because it also says which
                network the address belongs to. Chain names stay words in every
                label mode. The chosen chain wears its coin's colour, or its
                coin's rainbow position, since another hue would name another
                coin. */}
            <div className="glim-give-networks" role="listbox" aria-label={text.networks}>
              {coin.networks.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  role="option"
                  aria-selected={n.id === network.id}
                  onClick={() => onPick(coin, n)}
                  style={coinColour(tile, coinIndex)}
                  className={`glim-give-network glim-hue${
                    n.id === network.id ? (tile ? " glim-active glim-give-network--own" : " glim-active") : ""
                  }`}
                >
                  {n.name}
                </button>
              ))}
            </div>
            {network.note && <p className="glim-give-note">{network.note}</p>}
            {/* Takes the coin's rainbow position, so in rainbow mode it matches
                the tile the address came from. */}
            <Button
              label={text.copyLabel}
              labelKey="common.copy"
              tone="accent"
              hueIndex={coinIndex}
              onClick={() => onCopy(coin, network)}
            />
          </div>

          {/* `.glim-hue-icon` lights the mark in the coin's hue when the tile is
              reached while the ticker is shown, and is dropped in glyph mode, where
              only the fill of an icon-only tile carries colour. */}
          <div className="glim-give-coins" role="listbox" aria-label={text.title}>
            {coins.map((c, i) => {
              const picked = c.id === coin.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="option"
                  aria-selected={picked}
                  aria-label={`${c.symbol}, ${c.name}`}
                  title={c.name}
                  onClick={() => onPick(c, c.networks[0]!)}
                  style={coinColour(c.tile, i)}
                  className={`glim-give-coin ${showTicker ? "glim-hue glim-hue-icon" : "glim-hue"} ${
                    picked ? (c.tile ? "glim-active glim-give-coin--own" : "glim-active") : c.tile ? "glim-brand-tile" : ""
                  }`}
                >
                  {showMark && <CoinMark coin={c} renderMark={renderMark} />}
                  {showTicker && <span className="glim-give-ticker">{c.symbol}</span>}
                </button>
              );
            })}
          </div>

        </div>

        <div className="glim-modal-foot">
          <Button label={text.closeLabel} labelKey="common.close" glyph={<IconClose />} tone="neutral" onClick={onClose} />
        </div>
      </div>
    </div>
  );
}
