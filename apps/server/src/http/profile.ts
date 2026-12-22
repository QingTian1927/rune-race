import type { FastifyInstance } from 'fastify'
import { isAllowedProfileEmoji, isRegisteredAccount } from '@rune-race/shared'
import { isRegisteredUser, requireAuthUser } from '../lib/auth'
import { getStorage, type ProfilePatch, type ProfileRow } from '../storage'

export type { ProfileRow } from '../storage'

export type ProfileResponse = ProfileRow & {
  display_name: string | null
}

export type PublicProfileResponse = Omit<ProfileRow, 'is_anon' | 'phone' | 'stored_display_name'> & {
  display_name: string | null
}

const MAX_BIO_LENGTH = 200

function toProfileResponse(row: ProfileRow): ProfileResponse {
  return { ...row, display_name: row.stored_display_name }
}

export function registerProfileRoutes(fastify: FastifyInstance): void {
  fastify.get('/api/profile', async (request, reply) => {
    const user = await requireAuthUser(request, reply)
    if (!user) return

    const row = getStorage().getProfile(user.id)
    if (!row) {
      return reply.status(404).send({ error: 'Profile not found' })
    }

    return toProfileResponse(row)
  })

  fastify.get('/api/profile/:id', async (request, reply) => {
    const { id } = request.params as { id: string }

    const row = getStorage().getProfile(id)
    if (!row || !isRegisteredAccount(row.is_anon)) {
      return reply.status(404).send({ error: 'Profile not found' })
    }

    const { phone: _phone, is_anon: _isAnon, stored_display_name: _stored, ...publicRow } = row
    const response: PublicProfileResponse = { ...publicRow, display_name: row.stored_display_name }
    return response
  })

  fastify.patch('/api/profile', async (request, reply) => {
    const user = await requireAuthUser(request, reply)
    if (!user) return

    const body = (request.body ?? {}) as {
      bio?: string
      avatarEmoji?: string
      phone?: string
      displayName?: string
    }

    const isAnon = !isRegisteredUser(user)

    if (isAnon) {
      if (
        typeof body.bio === 'string' ||
        typeof body.avatarEmoji === 'string' ||
        typeof body.phone === 'string'
      ) {
        return reply.status(403).send({ error: 'Registered account required to edit this field' })
      }
      if (typeof body.displayName !== 'string') {
        return reply.status(400).send({ error: 'No changes' })
      }
    } else if (
      typeof body.displayName !== 'string' &&
      typeof body.bio !== 'string' &&
      typeof body.avatarEmoji !== 'string' &&
      typeof body.phone !== 'string'
    ) {
      return reply.status(400).send({ error: 'No changes' })
    }

    const patch: ProfilePatch = {}
    if (typeof body.displayName === 'string') {
      const displayName = body.displayName.trim()
      if (!displayName) {
        return reply.status(400).send({ error: 'displayName cannot be empty' })
      }
      patch.displayName = displayName
    }
    if (typeof body.bio === 'string') {
      const bio = body.bio.trim()
      if (bio.length > MAX_BIO_LENGTH) {
        return reply.status(400).send({ error: 'Bio too long' })
      }
      patch.bio = bio || null
    }
    if (typeof body.avatarEmoji === 'string') {
      const avatar = body.avatarEmoji.trim()
      if (avatar && !isAllowedProfileEmoji(avatar)) {
        return reply.status(400).send({ error: 'Invalid avatar' })
      }
      patch.avatarEmoji = avatar || null
    }
    if (typeof body.phone === 'string') {
      patch.phone = body.phone.trim() || null
    }

    const row = getStorage().updateProfile(user.id, patch)
    if (!row) {
      return reply.status(404).send({ error: 'Profile not found' })
    }

    return toProfileResponse(row)
  })
}
