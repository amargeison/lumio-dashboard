// Where a venue is, written the same way everywhere: "12 Park Road, Hartley, HT1 2AB".
// The town is its own field (migration 243); it's skipped when the address already says it,
// and the postcode is shown in capitals. Blanks and "—" are left out.

export interface VenuePlaceParts { address?: string | null; town?: string | null; postcode?: string | null }

export function venuePlace(v: VenuePlaceParts | null | undefined, sep = ', '): string {
  if (!v) return ''
  const out: string[] = []
  for (const raw of [v.address, v.town, v.postcode ? v.postcode.toUpperCase() : null]) {
    const t = (raw ?? '').trim().replace(/[,\s]+$/, '')
    if (!t || t === '—') continue
    if (out.some(p => p.toLowerCase().includes(t.toLowerCase()))) continue
    out.push(t)
  }
  return out.join(sep)
}

/** "Venue, Town, POSTCODE" — the newsletter's venue list line (no street address). */
export const venueNameTown = (name: string, v: VenuePlaceParts) => [name, venuePlace({ town: v.town, postcode: v.postcode })].filter(Boolean).join(', ')
