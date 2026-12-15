/**
 * The example the statement shows before the fund is published: figures that
 * need no network, so the app explains itself in Tellop's preview with no
 * wallet and no published contract. The page marks it as an example.
 *
 * The wallets are short stand-ins, never whole addresses: nobody owns them.
 * The share's name and symbol are words (`fund.exampleName`,
 * `fund.exampleSymbol` in `lib/i18n/locales/`).
 */

export type ExampleHolder = {
  /** A shortened stand-in for a wallet's address. */
  readonly wallet: string;
  readonly approved: boolean;
  readonly shares: bigint;
};

/** `BigInt(...)`, not a literal: the kit targets ES2017. */
export const EXAMPLE_LIMIT = BigInt(1000000);

/** Two approved wallets that hold shares, and one wallet the manager has not approved. */
export const EXAMPLE_HOLDERS: readonly ExampleHolder[] = Object.freeze([
  Object.freeze({ wallet: 'GAB2…K7QF', approved: true, shares: BigInt(180000) }),
  Object.freeze({ wallet: 'GCY5…M3LD', approved: true, shares: BigInt(70000) }),
  Object.freeze({ wallet: 'GDT6…W4HX', approved: false, shares: BigInt(0) }),
]);

/** Every share the example's holders have: what the example fund has issued. */
export const EXAMPLE_ISSUED = EXAMPLE_HOLDERS.reduce((sum, holder) => sum + holder.shares, BigInt(0));

/** A shortened stand-in for the fund manager's wallet. */
export const EXAMPLE_MANAGER = 'GBFM…Q5MG';
