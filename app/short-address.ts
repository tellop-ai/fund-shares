/** A wallet address shortened for reading: its first and last four characters. The whole address stays in a `title`. */
export function shortAddress(address: string): string {
  return address.length <= 12 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}
