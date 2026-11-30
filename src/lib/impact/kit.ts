// Equipment & Kit (migration 245): an inventory item's state from its count and minimum.
export type KitStatus = 'in-stock' | 'running-low' | 'to-order' | 'repair'
export const KIT_STATUS: { value: KitStatus; label: string }[] = [
  { value: 'in-stock', label: 'In stock' }, { value: 'running-low', label: 'Running low' }, { value: 'to-order', label: 'To order' }, { value: 'repair', label: 'Needs repair' },
]
/** At or below its minimum counts as running low, whatever was chosen; none left, to order; repair stays repair. */
export const kitState = (i: { quantity: number; min_quantity: number | null; status: KitStatus }): KitStatus =>
  i.status === 'repair' ? 'repair' : i.quantity === 0 ? 'to-order' : i.min_quantity != null && i.quantity <= i.min_quantity && i.status === 'in-stock' ? 'running-low' : i.status
