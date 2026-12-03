export const platformUserStatus = user => {
  if (user.suspended_at) return user.email_verified_at ? 'Suspended' : 'Suspended · Unverified'
  return user.email_verified_at ? 'Active' : 'Unverified'
}

export const matchesPlatformUserStatus = (user, filter) => {
  if (filter === 'active') return Boolean(user.email_verified_at) && !user.suspended_at
  if (filter === 'suspended') return Boolean(user.suspended_at)
  if (filter === 'unverified' || filter === 'pending') return !user.email_verified_at
  if (filter === 'verified') return Boolean(user.email_verified_at)
  return true
}
