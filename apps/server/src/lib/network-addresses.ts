import os from 'node:os'

export type LanUrl = {
  url: string
  /** Host-only / virtual adapters (WSL, Hyper-V, VirtualBox, Docker...) other devices usually cannot reach. */
  virtual: boolean
}

const VIRTUAL_INTERFACE = /vethernet|virtualbox|vmware|vmnet|hyper-v|wsl|docker|veth|br-|virbr|loopback|bluetooth/i

/** MAC prefixes of VirtualBox, VMware, Hyper-V, Parallels, QEMU/KVM and Docker adapters (the name alone is often just "Ethernet 3"). */
const VIRTUAL_MAC_PREFIX = /^(08:00:27|0a:00:27|00:50:56|00:0c:29|00:05:69|00:15:5d|00:1c:42|52:54:00|02:42)/i

/**
 * IPv4 URLs other devices can try to reach this server on, e.g. `http://192.168.1.20:3000`.
 * Real network adapters come first; virtual ones are kept (a VPN such as Tailscale can look virtual) but flagged.
 */
export function listLanUrls(
  port: number,
  interfaces: ReturnType<typeof os.networkInterfaces> = os.networkInterfaces(),
): LanUrl[] {
  const urls: LanUrl[] = []
  for (const [name, addresses] of Object.entries(interfaces)) {
    for (const address of addresses ?? []) {
      // Node reports the family as 'IPv4' (older) or 4 (newer).
      const isV4 = address.family === 'IPv4' || (address.family as unknown) === 4
      if (isV4 && !address.internal) {
        urls.push({
          url: `http://${address.address}:${port}`,
          virtual: VIRTUAL_INTERFACE.test(name) || VIRTUAL_MAC_PREFIX.test(address.mac ?? ''),
        })
      }
    }
  }
  // Array.prototype.sort is stable, so adapters keep their original order within each group.
  return urls.sort((a, b) => Number(a.virtual) - Number(b.virtual))
}
