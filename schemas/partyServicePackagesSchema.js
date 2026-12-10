import { Schema } from 'mongoose'

const bindingSchema = new Schema({
  variableId: { type: String, required: true },
  fieldId: { type: String, required: true },
}, { _id: false })

const packageEntrySchema = new Schema({
  id: { type: String, required: true },
  serviceId: { type: Schema.Types.ObjectId, ref: 'Service', required: true },
  quantity: { type: Number, required: true, min: 1 },
  parameters: { type: Schema.Types.Mixed, default: undefined },
  bindings: { type: [bindingSchema], default: [] },
}, { _id: false })

const packageVariableSchema = new Schema({
  id: { type: String, required: true },
  title: { type: String, required: true },
  unit: String,
  allowDecimal: Boolean,
  defaultValue: Number,
  min: Number,
  max: Number,
}, { _id: false })

const partyServicePackagesSchema = {
  tenantId: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
  title: { type: String, required: true },
  version: { type: Number, required: true, default: 1, min: 1 },
  status: { type: String, enum: ['active', 'archived'], default: 'active' },
  variables: { type: [packageVariableSchema], default: [] },
  entries: { type: [packageEntrySchema], required: true },
}

export default partyServicePackagesSchema
