/** A profile belongs to a registered account (has a username and password) rather than a guest. */
export function isRegisteredAccount(isAnon: boolean): boolean {
  return !isAnon
}
