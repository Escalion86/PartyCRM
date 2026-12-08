import mongoose from 'mongoose'

const { ObjectId } = mongoose.Types

export const normalizePartyOrderTypeTitle = (title) =>
  String(title || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('ru')

const getLegacyTypes = (settings) => {
  const entries = Array.isArray(settings?.orderTypes) ? settings.orderTypes : []
  const types = new Map()
  for (const entry of entries) {
    const rawTitle = typeof entry === 'string' ? entry : entry?.title
    const title = typeof rawTitle === 'string' ? rawTitle.trim() : ''
    const normalizedTitle = normalizePartyOrderTypeTitle(title)
    if (!normalizedTitle || types.has(normalizedTitle)) continue
    const id = String(entry?._id || '')
    types.set(normalizedTitle, {
      title,
      normalizedTitle,
      active: entry?.active !== false && entry?.status !== 'archived',
      ...(ObjectId.isValid(id) ? { _id: new ObjectId(id) } : {}),
    })
  }
  return types
}

export const hasUnreconciledPartyOrderTypes = (settings) => {
  if (!Array.isArray(settings?.orderTypesReconciled)) return true
  const reconciled = new Set(settings.orderTypesReconciled)
  return [...getLegacyTypes(settings).keys()].some(
    (key) => !reconciled.has(key)
  )
}

export const reconcileLegacyPartyOrderTypes = async ({
  db,
  company,
  apply,
}) => {
  const types = db.collection('orderTypes')
  const orders = db.collection('orders')
  const tenantId = company._id
  const dictionary = getLegacyTypes(company.settings)
  const reconciled = new Set(
    Array.isArray(company.settings?.orderTypesReconciled)
      ? company.settings.orderTypesReconciled
      : []
  )
  const canonical = await types.find({ tenantId }).toArray()
  const byId = new Map(canonical.map((entry) => [String(entry._id), entry]))
  const byName = new Map()
  for (const entry of canonical) {
    const key =
      entry.normalizedTitle || normalizePartyOrderTypeTitle(entry.title)
    if (byName.has(key))
      throw Error('В справочнике есть одноимённые типы заказа')
    byName.set(key, entry)
  }

  const unseen = [...dictionary.keys()].filter((key) => !reconciled.has(key))
  const aliases = new Map()
  if (
    [...dictionary.keys()].some((key) => !byName.has(key)) &&
    canonical.length
  ) {
    const snapshots = await orders
      .aggregate([
        {
          $match: {
            tenantId,
            orderTypeId: { $in: canonical.map((entry) => entry._id) },
            orderTypeSnapshot: { $type: 'string' },
          },
        },
        {
          $group: { _id: { id: '$orderTypeId', title: '$orderTypeSnapshot' } },
        },
      ])
      .toArray()
    for (const {
      _id: { id, title },
    } of snapshots) {
      const key = normalizePartyOrderTypeTitle(title)
      if (!dictionary.has(key) || byName.has(key)) continue
      const previous = aliases.get(key)
      if (previous !== null)
        aliases.set(
          key,
          previous && String(previous._id) !== String(id)
            ? null
            : byId.get(String(id))
        )
    }
  }
  for (const [key, entry] of aliases) {
    if (entry) byName.set(key, entry)
  }

  let created = 0
  for (const key of unseen) {
    const legacy = dictionary.get(key)
    const known = byId.get(String(legacy._id)) || byName.get(key)
    if (known) byName.set(key, known)
    else {
      const entry = {
        _id: new ObjectId(),
        tenantId,
        ...legacy,
        revision: 0,
        invitationTemplateId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }
      if (apply) {
        let result
        try {
          result = await types.updateOne(
            { tenantId, normalizedTitle: key },
            { $setOnInsert: entry },
            { upsert: true }
          )
        } catch (error) {
          if (error.code !== 11000) throw error
        }
        const saved = await types.findOne({ tenantId, normalizedTitle: key })
        if (!saved) throw Error('Идентификатор прежнего типа уже используется')
        byName.set(key, saved)
        created += result?.upsertedCount || 0
      } else {
        byName.set(key, entry)
        created++
      }
    }
    reconciled.add(key)
  }

  if (apply && hasUnreconciledPartyOrderTypes(company.settings)) {
    await db.collection('companies').updateOne(
      { _id: tenantId },
      {
        $set: { 'settings.orderTypesMigrated': true },
        $addToSet: {
          'settings.orderTypesReconciled': { $each: [...reconciled] },
        },
      }
    )
  }
  return { created, byName }
}
