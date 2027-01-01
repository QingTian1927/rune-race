import { describe, expect, it } from 'vitest'
import { listLanUrls } from './network-addresses'

type Interfaces = Parameters<typeof listLanUrls>[1]

const net = (address: string, family: 'IPv4' | 'IPv6' | 4, internal = false, mac = '') =>
  ({ address, family, internal, netmask: '', mac, cidr: null }) as never

describe('listLanUrls', () => {
  it('lists external IPv4 addresses only', () => {
    const interfaces = {
      lo: [net('127.0.0.1', 'IPv4', true)],
      eth0: [net('192.168.1.20', 'IPv4'), net('fe80::1', 'IPv6')],
      wlan0: [net('10.0.0.5', 4)],
    } as Interfaces
    expect(listLanUrls(3000, interfaces)).toEqual([
      { url: 'http://192.168.1.20:3000', virtual: false },
      { url: 'http://10.0.0.5:3000', virtual: false },
    ])
  })

  it('puts real adapters before virtual ones and flags the virtual ones', () => {
    const interfaces = {
      'vEthernet (WSL)': [net('172.17.64.1', 'IPv4')],
      'VirtualBox Host-Only Network': [net('192.168.56.1', 'IPv4')],
      'Wi-Fi': [net('192.168.1.165', 'IPv4')],
    } as Interfaces
    expect(listLanUrls(3000, interfaces)).toEqual([
      { url: 'http://192.168.1.165:3000', virtual: false },
      { url: 'http://172.17.64.1:3000', virtual: true },
      { url: 'http://192.168.56.1:3000', virtual: true },
    ])
  })

  it('recognises virtual adapters by MAC prefix when the name says nothing', () => {
    const interfaces = {
      'Ethernet 3': [net('192.168.56.1', 'IPv4', false, '0a:00:27:00:00:0f')],
      'Ethernet': [net('192.168.1.165', 'IPv4', false, '3c:7c:3f:11:22:33')],
    } as Interfaces
    expect(listLanUrls(3000, interfaces)).toEqual([
      { url: 'http://192.168.1.165:3000', virtual: false },
      { url: 'http://192.168.56.1:3000', virtual: true },
    ])
  })

  it('returns an empty list when offline', () => {
    expect(listLanUrls(3000, {} as Interfaces)).toEqual([])
  })
})
