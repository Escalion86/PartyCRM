import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getPartyServiceMinimumPrice,
  normalizePartyServiceConfiguration,
} from './partyServiceConfiguration.js'

const minimumPrice = (price, configuration) =>
  getPartyServiceMinimumPrice({ price, duration: 60, configuration: normalizePartyServiceConfiguration(configuration) })

const participants = { id: 'people', title: 'Участники', required: true }

test('gets the catalog minimum from inclusive adjustment ranges', () => {
  assert.equal(minimumPrice(77000, { fields: [{
    ...participants,
    type: 'ranges',
    unit: 'чел.',
    tiers: [
      { min: 11, max: 20, price: 0, includedUnits: 11, pricePerUnit: 7000 },
      { min: 21, max: 30, price: 58800, includedUnits: 20, pricePerUnit: 6790 },
      { min: 31, max: 150, price: 122500, includedUnits: 30, pricePerUnit: 6650 },
    ],
  }] }), 77000)
})

test('checks the minimum and each reachable discount threshold', () => {
  const field = {
    ...participants,
    type: 'participantPricing',
    min: 11,
    pricePerParticipant: 7000,
    discountTiers: [{ min: 21, percent: 3 }, { min: 31, percent: 5 }],
  }
  assert.equal(minimumPrice(0, { fields: [field] }), 77000)
  assert.equal(minimumPrice(0, { fields: [{
    ...field, max: 25, discountTiers: [{ min: 21, percent: 60 }, { min: 31, percent: 100 }],
  }] }), 58800)
})

test('keeps discounts and the cheapest required choice and omits optional surcharges', () => {
  assert.equal(minimumPrice(100, { fields: [
    { id: 'units', title: 'Единицы', type: 'number', unit: 'шт.', max: 2.5, allowDecimal: true, pricePerUnit: -2 },
    { id: 'extra', title: 'Доплата', type: 'number', unit: 'шт.', min: 10, pricePerUnit: 10 },
    { id: 'addons', title: 'Дополнения', type: 'checkboxes', options: [
      { id: 'a', title: 'A', priceDelta: -10 },
      { id: 'b', title: 'Б', priceDelta: -20 },
      { id: 'c', title: 'В', priceDelta: 5 },
    ] },
    { id: 'format', title: 'Формат', type: 'select', required: true, options: [
      { id: 'a', title: 'A', priceDelta: 10 },
      { id: 'b', title: 'Б', priceDelta: 20 },
    ] },
  ] }), 75)
})

test('compares precise range prices and rounds only the total', () => {
  assert.equal(minimumPrice(100, { fields: [
    { id: 'weight', title: 'Вес', type: 'ranges', unit: 'кг', required: true, allowDecimal: true, tiers: [
      { min: 0.02, max: 0.02, includedUnits: 0, pricePerUnit: 0.2 },
      { min: 0.05, max: 0.05, includedUnits: 0.04, pricePerUnit: 0.1 },
    ] },
    { id: 'units', title: 'Ширина', type: 'number', unit: 'м', min: 0.01, required: true, allowDecimal: true, pricePerUnit: 0.2 },
  ] }), 100)
})

test('supports the legacy tariff, option and add-on representation', () => {
  assert.equal(minimumPrice(1000, {
    participantTiers: [
      { min: 11, max: 20 },
      { min: 21, price: 2000, maxPrice: 800 },
    ],
    addons: [{ id: 'discount', title: 'Скидка', priceDelta: -50 }],
    optionGroups: [{ id: 'format', title: 'Формат', required: true, options: [
      { id: 'a', title: 'A', priceDelta: 10 },
      { id: 'b', title: 'Б', priceDelta: 20 },
    ] }],
  }), 760)
})

test('omits a minimum when the cheapest combination fails booking validation', () => {
  assert.equal(minimumPrice(100, { fields: [{
    id: 'discount', title: 'Скидка', type: 'number', unit: 'шт.', max: 2, pricePerUnit: -100,
  }] }), null)
})
