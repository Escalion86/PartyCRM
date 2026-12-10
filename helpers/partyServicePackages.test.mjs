import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyPartyServicePackageBindings,
  getPartyServicePackageBindingFields,
  instantiatePartyServicePackage,
  normalizePartyServicePackage,
  normalizePartyServicePackageValues,
  resolvePartyServicePackageSelection,
  validatePartyServicePackageBindingValues,
} from './partyServicePackages.js'
import { calculatePartyServiceConfiguration, normalizePartyServiceConfiguration } from './partyServiceConfiguration.js'

const game = {
  title: 'Квест',
  price: 6000,
  duration: 60,
  configuration: normalizePartyServiceConfiguration({
    participantTiers: [{ min: 1, max: 40 }],
    addons: [{ id: 'photo', title: 'Фото', priceDelta: 1000 }],
    optionGroups: [{ id: 'mode', title: 'Формат', required: true, options: [{ id: 'guided', title: 'С ведущим' }] }],
  }),
}

const workshop = {
  title: 'Мастер-класс',
  price: 0,
  duration: 40,
  repeatable: true,
  maxQuantity: 3,
  configuration: normalizePartyServiceConfiguration({ fields: [
    { id: 'materials', title: 'Наборы', type: 'number', unit: 'шт.', required: true, min: 1, pricePerUnit: 200 },
    { id: 'room', title: 'Помещение', type: 'select', required: true, options: [{ id: 'garden', title: 'Сад' }] },
  ] }),
}

const services = new Map([
  ['quest', game], ['workshop', workshop], ['host', { title: 'Ведущий', price: 5000, duration: 30 }],
])
const template = {
  title: ' День рождения ',
  variables: [{ id: 'guests', title: 'Количество участников', unit: 'чел.', defaultValue: '21' }],
  entries: [
    { id: 'game-line', serviceId: 'quest', parameters: { participants: '18', addonIds: ['photo'], optionIds: { mode: 'guided' } },
      bindings: [{ fieldId: 'participants', variableId: 'guests' }] },
    { id: 'material-line', serviceId: 'workshop', quantity: 2, parameters: { values: { materials: '12', room: '' } },
      bindings: [{ fieldId: 'materials', variableId: 'guests' }] },
    { id: 'host-line', serviceId: 'host' },
  ],
}
const normalized = () => normalizePartyServicePackage(template, services)

test('one package input populates modern numeric parameters and legacy participants', () => {
  const definition = normalized()
  assert.equal(definition.title, 'День рождения')
  assert.deepEqual(definition.entries[0].parameters, { addonIds: ['photo'], optionIds: { mode: 'guided' } })
  assert.equal(definition.entries[1].parameters, undefined)
  const [quest, masterclass, host] = instantiatePartyServicePackage(definition, {}, services)
  assert.deepEqual(quest, {
    serviceId: 'quest', packageEntryId: 'game-line', quantity: 1,
    parameters: { participants: 21, addonIds: ['photo'], optionIds: { mode: 'guided' } },
  })
  assert.deepEqual(masterclass, {
    serviceId: 'workshop', packageEntryId: 'material-line', quantity: 2, parameters: { values: { materials: 21 } },
  })
  assert.deepEqual(host, { serviceId: 'host', packageEntryId: 'host-line', quantity: 1 })
  assert.equal(calculatePartyServiceConfiguration(game, quest.parameters).unitPrice, 7000)
  assert.equal(calculatePartyServiceConfiguration(workshop, { values: { ...masterclass.parameters.values, room: 'garden' } }).unitPrice, 4200)
})

test('an explicit blank stays blank in a draft and enforces a required value on completion', () => {
  const definition = normalized()
  assert.deepEqual(normalizePartyServicePackageValues(definition, {}), { guests: 21 })
  assert.deepEqual(normalizePartyServicePackageValues(definition, { guests: '' }, { allowIncomplete: true }), { guests: null })
  assert.throws(() => normalizePartyServicePackageValues(definition, { guests: '' }), {
    status: 400, code: 'partycrm_invalid_service_package', field: 'values.guests',
  })
  assert.throws(() => normalizePartyServicePackageValues(definition, { guests: '2,5' }), { field: 'values.guests' })
  assert.throws(() => normalizePartyServicePackageValues(definition, { unknown: 15 }), { status: 400 })
})

test('application overwrites linked inputs and preserves explicit detached and unrelated inputs', () => {
  const definition = normalized()
  const instance = { id: 'birthday', definition, values: { guests: '32' } }
  const orderLine = {
    serviceId: 'workshop', quantity: 2, packageInstanceId: 'birthday', packageEntryId: 'material-line',
    parameters: { values: { materials: 20, room: 'garden' } },
  }
  const linked = resolvePartyServicePackageSelection(orderLine, [instance], workshop.configuration)
  assert.deepEqual(linked.parameters, { values: { materials: '32', room: 'garden' } })
  assert.equal(calculatePartyServiceConfiguration(workshop, linked.parameters).unitPrice, 6400)
  const detachedLine = { ...orderLine, detachedFieldIds: ['materials'] }
  assert.deepEqual(resolvePartyServicePackageSelection(detachedLine, [instance], workshop.configuration), detachedLine)
  assert.throws(() => resolvePartyServicePackageSelection(
    { ...orderLine, detachedFieldIds: ['room'] }, [instance], workshop.configuration,
  ), { status: 400 })
  assert.throws(() => resolvePartyServicePackageSelection(orderLine, [{ ...instance, id: 'other' }], workshop.configuration), { status: 400 })
  assert.throws(() => resolvePartyServicePackageSelection({ ...orderLine, serviceId: 'quest' }, [instance], workshop.configuration), { status: 400 })
  assert.throws(() => resolvePartyServicePackageSelection(orderLine, [instance], { fields: [workshop.configuration.fields[1]] }), { status: 400 })
  assert.deepEqual(orderLine.parameters, { values: { materials: 20, room: 'garden' } })
})

test('authoring validates company services, numeric targets, quantities and preset choices', () => {
  const configure = (edit) => {
    const input = structuredClone(template)
    edit(input)
    return () => normalizePartyServicePackage(input, services)
  }
  assert.throws(configure((input) => { input.entries[0].serviceId = 'unknown' }), /доступные услуги/)
  assert.throws(configure((input) => { input.entries[1].serviceId = 'quest' }), /количество её выполнений/)
  assert.throws(configure((input) => { input.entries[1].quantity = 4 }), /не более 3/)
  assert.throws(configure((input) => { input.entries[1].quantity = true }), /целое количество/)
  assert.throws(configure((input) => { input.entries[1].bindings[0].fieldId = 'room' }), /Проверьте связи/)
  assert.throws(configure((input) => { input.entries[1].bindings[0].variableId = 'deleted' }), /Проверьте связи/)
  assert.throws(configure((input) => { input.variables[0].allowDecimal = true }), /целочисленный параметр/)
  assert.throws(configure((input) => { input.variables[0].defaultValue = 41 }), /Количеств.*участников.*Квест/)
  assert.throws(configure((input) => { input.entries[1].parameters.values.room = 'missing' }), /Проверьте варианты/)
  assert.throws(configure((input) => { input.entries[0].parameters.optionIds.hidden = 'x' }), /Проверьте параметры/)
  assert.throws(configure((input) => { input.variables[0].id = '__proto__' }), /идентификаторы/)
})

test('package bindings support a participant pricing field in a service configuration', () => {
  const configuration = { fields: [{ id: 'count', title: 'Участники', unit: 'чел.', type: 'participantPricing', min: 1 }] }
  assert.deepEqual(getPartyServicePackageBindingFields(configuration).map(({ id, allowDecimal, min }) => ({ id, allowDecimal, min })), [
    { id: 'count', allowDecimal: false, min: 1 },
  ])
  assert.deepEqual(applyPartyServicePackageBindings(undefined, {
    bindings: [{ fieldId: 'count', variableId: 'guests' }],
  }, { guests: 32 }, configuration), { values: { count: 32 } })
})

test('package preview validates linked service limits before separate fields are filled', () => {
  const [gameEntry, workshopEntry] = normalized().entries
  assert.throws(() => validatePartyServicePackageBindingValues(gameEntry, { guests: '41' }, game), {
    status: 400,
    field: 'values.guests',
  })
  assert.doesNotThrow(() => validatePartyServicePackageBindingValues(workshopEntry, { guests: '32' }, workshop))
})
