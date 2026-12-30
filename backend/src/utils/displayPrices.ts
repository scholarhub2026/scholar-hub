import ClassesModel from '../models/Classes'

const idOf = (ref: any): string => String(ref?._id ?? ref ?? '')

/**
 * Replace a mentor's stored prices with the ones a student would be billed, by
 * the same rule as `resolveRateCard`: the class list prices, unless an admin
 * switched the mentor's custom fees on. A class or subject that is no longer in
 * the class list keeps its stored price. Takes plain objects, returns copies.
 */
export const withBilledPrices = async <T extends Record<string, any>>(
  mentors: T[]
): Promise<T[]> => {
  const usesClassPrices = (m: T) => !m.custom_fee_enabled
  const classIds = mentors
    .filter(usesClassPrices)
    .flatMap((m) => (m.selected_class ?? []).map((c: any) => idOf(c.class_id)))
    .filter(Boolean)
  if (!classIds.length) return mentors

  const catalog = await ClassesModel.find({ _id: { $in: classIds } })
    .select('basePrice subjects')
    .lean()
  const byId = new Map(catalog.map((c) => [String(c._id), c]))

  return mentors.map((m) => {
    if (!usesClassPrices(m)) return m
    return {
      ...m,
      selected_class: (m.selected_class ?? []).map((entry: any) => {
        const cls = byId.get(idOf(entry.class_id))
        if (!cls) return entry
        const basePrice = parseFloat(cls.basePrice)
        return {
          ...entry,
          price: Number.isFinite(basePrice) ? basePrice : entry.price,
          subject: (entry.subject ?? []).map((s: any) => ({
            ...s,
            subject_price:
              cls.subjects.find((c) => idOf(c.subjectId) === idOf(s.subject_id))
                ?.price ?? s.subject_price,
          })),
        }
      }),
    }
  })
}
