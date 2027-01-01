const UUID_V4_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isUuidLike(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_V4_LIKE.test(value)
}
