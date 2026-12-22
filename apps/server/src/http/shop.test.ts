import Fastify, { type FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStorage, SqliteStorage } from '../storage'
import { registerShopRoutes } from './shop'

const ALICE = '11111111-1111-4111-8111-111111111111'

vi.mock('../lib/auth', () => ({
  requireAuthUser: async () => ({
    id: '11111111-1111-4111-8111-111111111111',
    isAnon: false,
    displayName: 'Alice',
    fullName: null,
    phone: null,
  }),
}))

let app: FastifyInstance
let storage: SqliteStorage

beforeEach(async () => {
  storage = new SqliteStorage(':memory:')
  storage.upsertUser({ id: ALICE, isAnon: false })
  setStorage(storage)
  app = Fastify()
  registerShopRoutes(app)
  await app.ready()
})

afterEach(async () => {
  await app.close()
  setStorage(null)
  storage.close()
})

function giveCoins(amount: number) {
  storage.recordGameResult(`seed-${amount}`, [
    { playerId: ALICE, outcome: 'win', captureCoins: 0, finishCoins: amount, totalCoins: amount },
  ])
}

describe('shop routes', () => {
  it('returns 402 with the balance when coins are insufficient, and keeps state unchanged', async () => {
    giveCoins(500)
    const res = await app.inject({
      method: 'POST',
      url: '/api/shop/purchase',
      payload: { houseId: 'house_cottage' },
    })
    expect(res.statusCode).toBe(402)
    expect(res.json()).toEqual({ error: 'Insufficient coins', required: 1000, balance: 500 })
    expect(storage.getProfile(ALICE)?.coins).toBe(500)
    expect(storage.getOwnedCosmeticIds(ALICE)).toEqual([])
  })

  it('buys, then returns 409 for a repeat purchase without charging again', async () => {
    giveCoins(1500)
    const first = await app.inject({
      method: 'POST',
      url: '/api/shop/purchase',
      payload: { houseId: 'house_cottage' },
    })
    expect(first.statusCode).toBe(200)
    expect(first.json()).toMatchObject({
      coins: 500,
      purchasedHouseId: 'house_cottage',
      ownedHouseIds: ['house_default', 'house_cottage'],
    })

    const second = await app.inject({
      method: 'POST',
      url: '/api/shop/purchase',
      payload: { houseId: 'house_cottage' },
    })
    expect(second.statusCode).toBe(409)
    expect(storage.getProfile(ALICE)?.coins).toBe(500)
  })

  it('equips only owned houses and reports them in the inventory', async () => {
    giveCoins(1000)
    const denied = await app.inject({
      method: 'PATCH',
      url: '/api/shop/equip',
      payload: { houseId: 'house_cottage' },
    })
    expect(denied.statusCode).toBe(403)

    await app.inject({ method: 'POST', url: '/api/shop/purchase', payload: { houseId: 'house_cottage' } })
    const equipped = await app.inject({
      method: 'PATCH',
      url: '/api/shop/equip',
      payload: { houseId: 'house_cottage' },
    })
    expect(equipped.statusCode).toBe(200)

    const inventory = await app.inject({ method: 'GET', url: '/api/shop/inventory' })
    expect(inventory.json()).toEqual({
      coins: 0,
      equippedHouseId: 'house_cottage',
      ownedHouseIds: ['house_default', 'house_cottage'],
    })

    const publicView = await app.inject({ method: 'GET', url: `/api/players/${ALICE}/cosmetics` })
    expect(publicView.json()).toEqual({ equippedHouseId: 'house_cottage' })
  })

  it('rejects the free default house and unknown ids', async () => {
    const free = await app.inject({
      method: 'POST',
      url: '/api/shop/purchase',
      payload: { houseId: 'house_default' },
    })
    expect(free.statusCode).toBe(400)
    const unknown = await app.inject({
      method: 'POST',
      url: '/api/shop/purchase',
      payload: { houseId: 'house_nope' },
    })
    expect(unknown.statusCode).toBe(400)
  })
})
