import type { FastifyInstance } from 'fastify'
import {
  DEFAULT_HOUSE_ID,
  HOUSE_CATALOG,
  isHouseOwnedByDefault,
  isHouseSkinId,
  listShopHouseSkins,
} from '@rune-race/shared'
import { requireAuthUser } from '../lib/auth'
import { getStorage } from '../storage'

function ownedHouseIds(playerId: string): string[] {
  const owned = new Set<string>([DEFAULT_HOUSE_ID])
  for (const cosmeticId of getStorage().getOwnedCosmeticIds(playerId)) {
    if (isHouseSkinId(cosmeticId)) owned.add(cosmeticId)
  }
  return [...owned]
}

function equippedHouseId(stored: string): string {
  return isHouseSkinId(stored) ? stored : DEFAULT_HOUSE_ID
}

function playerOwnsHouse(playerId: string, houseId: string): boolean {
  if (isHouseOwnedByDefault(houseId as typeof DEFAULT_HOUSE_ID)) return true
  return getStorage().ownsCosmetic(playerId, houseId)
}

export function registerShopRoutes(fastify: FastifyInstance): void {
  fastify.get('/api/shop/catalog', async () => ({
    houses: listShopHouseSkins(),
  }))

  fastify.get('/api/players/:id/cosmetics', async (request) => {
    const { id } = request.params as { id: string }
    const profile = getStorage().getProfile(id)
    return { equippedHouseId: profile ? equippedHouseId(profile.equipped_house_id) : DEFAULT_HOUSE_ID }
  })

  fastify.get('/api/shop/inventory', async (request, reply) => {
    const user = await requireAuthUser(request, reply)
    if (!user) return

    const profile = getStorage().getProfile(user.id)
    if (!profile) {
      return reply.status(404).send({ error: 'Profile not found' })
    }

    return {
      coins: profile.coins,
      equippedHouseId: equippedHouseId(profile.equipped_house_id),
      ownedHouseIds: ownedHouseIds(user.id),
    }
  })

  fastify.post('/api/shop/purchase', async (request, reply) => {
    const user = await requireAuthUser(request, reply)
    if (!user) return

    const body = (request.body ?? {}) as { houseId?: string }
    const houseId = typeof body.houseId === 'string' ? body.houseId.trim() : ''
    if (!isHouseSkinId(houseId)) {
      return reply.status(400).send({ error: 'Invalid houseId' })
    }
    if (isHouseOwnedByDefault(houseId)) {
      return reply.status(400).send({ error: 'Default house is free and already owned' })
    }

    const catalog = HOUSE_CATALOG[houseId]
    const result = getStorage().purchaseCosmetic(user.id, houseId, catalog.price)

    if (!result.ok) {
      switch (result.reason) {
        case 'already_owned':
          return reply.status(409).send({ error: 'Already owned' })
        case 'insufficient_coins':
          return reply.status(402).send({
            error: 'Insufficient coins',
            required: catalog.price,
            balance: result.balance,
          })
        case 'no_profile':
          return reply.status(404).send({ error: 'Profile not found' })
      }
    }

    return {
      coins: result.profile.coins,
      equippedHouseId: equippedHouseId(result.profile.equipped_house_id),
      ownedHouseIds: ownedHouseIds(user.id),
      purchasedHouseId: houseId,
    }
  })

  fastify.patch('/api/shop/equip', async (request, reply) => {
    const user = await requireAuthUser(request, reply)
    if (!user) return

    const body = (request.body ?? {}) as { houseId?: string }
    const houseId = typeof body.houseId === 'string' ? body.houseId.trim() : ''
    if (!isHouseSkinId(houseId)) {
      return reply.status(400).send({ error: 'Invalid houseId' })
    }

    if (!playerOwnsHouse(user.id, houseId)) {
      return reply.status(403).send({ error: 'House not owned' })
    }

    const profile = getStorage().setEquippedHouse(user.id, houseId)
    if (!profile) {
      return reply.status(404).send({ error: 'Profile not found' })
    }

    return {
      coins: profile.coins,
      equippedHouseId: houseId,
      ownedHouseIds: ownedHouseIds(user.id),
    }
  })
}
