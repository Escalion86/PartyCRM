import { Schema } from 'mongoose'

const partyPerformerReportFileSchema = new Schema(
  {
    name: { type: String, trim: true, default: '', maxlength: 240 },
    url: { type: String, trim: true, default: '', maxlength: 1000 },
    comment: { type: String, trim: true, default: '', maxlength: 500 },
  },
  { _id: true }
)

const partyPerformerReportSchema = new Schema(
  {
    status: {
      type: String,
      enum: ['draft', 'submitted', 'accepted', 'revision_requested'],
      default: 'draft',
    },
    text: {
      type: String,
      trim: true,
      default: '',
      maxlength: 4000,
    },
    files: {
      type: [partyPerformerReportFileSchema],
      default: [],
    },
    submittedAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    reviewedByStaffId: {
      type: Schema.Types.ObjectId,
      ref: 'Staff',
      default: null,
    },
    reviewComment: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1000,
    },
  },
  { _id: false }
)

const assignedStaffSchema = new Schema(
  {
    placeId: { type: String, maxlength: 64, default: undefined },
    staffId: {
      type: Schema.Types.ObjectId,
      ref: 'Staff',
      required: true,
    },
    role: {
      type: String,
      enum: ['performer', 'admin', 'assistant'],
      default: 'performer',
    },
    payoutAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    payoutStatus: {
      type: String,
      enum: ['planned', 'ready', 'paid', 'canceled'],
      default: 'planned',
    },
    confirmationStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'declined', 'done'],
      default: 'pending',
    },
    report: {
      type: partyPerformerReportSchema,
      default: () => ({}),
    },
    performerGoogleCalendarEventId: { type: String, default: '' },
    performerGoogleCalendarCalendarId: { type: String, default: '' },
    performerCalendarSyncedAt: { type: Date, default: null },
    performerCalendarSyncError: {
      type: String,
      enum: ['', 'calendar_sync_unavailable', 'calendar_sync_failed'],
      default: '',
    },
  },
  { _id: false }
)

const partyOrderTransactionSchema = new Schema(
  {
    amount: {
      type: Number,
      default: 0,
      min: 0,
    },
    type: {
      type: String,
      enum: ['income', 'expense'],
      default: 'income',
    },
    category: {
      type: String,
      enum: [
        'deposit',
        'final_payment',
        'client_payment',
        'payout',
        'refund',
        'taxes',
        'materials',
        'travel',
        'other',
      ],
      default: 'deposit',
    },
    staffId: {
      type: Schema.Types.ObjectId,
      ref: 'Staff',
      default: null,
    },
    date: {
      type: Date,
      default: null,
    },
    comment: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1000,
    },
    paymentMethod: {
      type: String,
      enum: ['transfer', 'account', 'cash', 'barter'],
      default: 'transfer',
    },
  },
  { _id: true }
)

const partyOrderAdditionalEventSchema = new Schema(
  {
    title: { type: String, trim: true, default: '', maxlength: 180 },
    description: { type: String, trim: true, default: '', maxlength: 1000 },
    date: { type: Date, default: null },
    done: { type: Boolean, default: false },
    doneAt: { type: Date, default: null },
    responsibleStaffId: {
      type: Schema.Types.ObjectId,
      ref: 'Staff',
      default: null,
    },
    googleCalendarEventId: { type: String, default: '' },
  },
  { _id: true }
)

const partyOrderOtherContactSchema = new Schema(
  {
    clientId: {
      type: Schema.Types.ObjectId,
      ref: 'Client',
      default: null,
    },
    comment: { type: String, trim: true, default: '', maxlength: 180 },
  },
  { _id: false }
)

const partyOrderPreparationItemSchema = new Schema({
  title: { type: String, trim: true, required: true, maxlength: 240 },
  status: { type: String, enum: ['pending', 'done'], default: 'pending' },
  responsibleStaffId: { type: Schema.Types.ObjectId, ref: 'Staff', default: null },
  dueAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  completedByStaffId: { type: Schema.Types.ObjectId, ref: 'Staff', default: null },
  note: { type: String, trim: true, default: '', maxlength: 1000 },
}, { _id: true })

const partyOrderAddressAcknowledgementSchema = new Schema({
  staffId: { type: Schema.Types.ObjectId, ref: 'Staff', required: true },
  acknowledgedAt: { type: Date, required: true },
}, { _id: false })

const partyOrderPreparationSchema = new Schema({
  enabled: { type: Boolean, default: false },
  revision: { type: Number, default: 0, min: 0 },
  items: { type: [partyOrderPreparationItemSchema], default: [] },
  clientCheck: {
    status: { type: String, enum: ['waiting', 'message_received', 'call_completed', 'not_required'], default: 'waiting' },
    checkedAt: { type: Date, default: null },
    checkedByStaffId: { type: Schema.Types.ObjectId, ref: 'Staff', default: null },
    note: { type: String, trim: true, default: '', maxlength: 1000 },
  },
  assembly: {
    status: { type: String, enum: ['not_started', 'planned', 'in_progress', 'ready'], default: 'not_started' },
    plannedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    completedByStaffId: { type: Schema.Types.ObjectId, ref: 'Staff', default: null },
    note: { type: String, trim: true, default: '', maxlength: 1000 },
  },
  addressChange: {
    before: { type: String, trim: true, default: '', maxlength: 1000 },
    after: { type: String, trim: true, default: '', maxlength: 1000 },
    changedAt: { type: Date, default: null },
    changedByStaffId: { type: Schema.Types.ObjectId, ref: 'Staff', default: null },
    acknowledgements: { type: [partyOrderAddressAcknowledgementSchema], default: [] },
  },
  updatedAt: { type: Date, default: null },
  updatedByStaffId: { type: Schema.Types.ObjectId, ref: 'Staff', default: null },
}, { _id: false })

const partyOrderEventBriefSchema = new Schema(
  {
    customAnswers: { type: Schema.Types.Mixed, default: {} },
    archivedAnswers: { type: [Schema.Types.Mixed], default: [] },
    templateSnapshot: { type: Schema.Types.Mixed, default: null },
    occasion: { type: String, trim: true, default: '', maxlength: 180 },
    celebrantName: { type: String, trim: true, default: '', maxlength: 160 },
    celebrantAge: { type: Number, default: null, min: 0, max: 120 },
    guestCount: { type: Number, default: null, min: 0, max: 10000 },
    guestAgeRange: { type: String, trim: true, default: '', maxlength: 180 },
    interests: { type: String, trim: true, default: '', maxlength: 2000 },
    previousPrograms: {
      type: String,
      trim: true,
      default: '',
      maxlength: 2000,
    },
    characters: { type: String, trim: true, default: '', maxlength: 2000 },
    costumeOptions: { type: String, trim: true, default: '', maxlength: 2000 },
    eventFormat: { type: String, trim: true, default: '', maxlength: 1000 },
    venueConditions: { type: String, trim: true, default: '', maxlength: 2000 },
    cakeAndGifts: { type: String, trim: true, default: '', maxlength: 2000 },
    wishes: { type: String, trim: true, default: '', maxlength: 4000 },
    restrictions: { type: String, trim: true, default: '', maxlength: 4000 },
  },
  { _id: false, strict: false }
)

const partyOrderItemSchema = new Schema(
  {
    serviceId: { type: Schema.Types.ObjectId, ref: 'Service', default: null },
    lineId: { type: String, maxlength: 64, default: undefined },
    packageInstanceId: { type: String, maxlength: 64, default: undefined },
    packageEntryId: { type: String, maxlength: 64, default: undefined },
    detachedFieldIds: { type: [String], default: undefined },
    placeId: { type: String, maxlength: 64, default: undefined },
    eventDate: { type: Date, default: undefined },
    dateEnd: { type: Date, default: undefined },
    title: { type: String, trim: true, required: true, maxlength: 240 },
    description: { type: String, trim: true, default: '', maxlength: 1000 },
    quantity: { type: Number, default: 1, min: 0.01, max: 100000 },
    unit: { type: String, trim: true, default: 'услуга', maxlength: 40 },
    durationMinutes: { type: Number, default: null, min: 1, max: 10080 },
    includedRentalMinutes: { type: Number, default: 0, min: 0 },
    serviceConfiguration: { type: Schema.Types.Mixed, default: undefined },
    unitPrice: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    total: { type: Number, default: 0, min: 0 },
  },
  // An empty values object records that all optional service parameters were left blank.
  { _id: false, minimize: false }
)

const partyOrderServicePackageSchema = new Schema(
  {
    id: { type: String, maxlength: 64, required: true },
    packageId: { type: String, maxlength: 24, required: true },
    version: { type: Number, min: 1, required: true },
    definition: { type: Schema.Types.Mixed, required: true },
    values: { type: Schema.Types.Mixed, required: true },
  },
  { _id: false, minimize: false }
)

const partyOrderPlaceSchema = new Schema(
  {
    id: { type: String, required: true, maxlength: 64 },
    locationId: { type: Schema.Types.ObjectId, ref: 'Location', required: true },
    locationTitle: { type: String, default: '', maxlength: 180 },
    locationAddress: { type: String, default: '', maxlength: 500 },
    timeZone: { type: String, default: '', maxlength: 80 },
    guestCount: { type: Number, default: null, min: 1, max: 100000 },
    eventDate: { type: Date, default: null },
    dateEnd: { type: Date, default: null },
    durationMinutes: { type: Number, default: 0, min: 0, max: 10080 },
    rental: { type: new Schema({ startsAt: Date, endsAt: Date }, { _id: false }), default: null },
    servicePackages: { type: [partyOrderServicePackageSchema], default: undefined },
    pricingSnapshot: { type: Schema.Types.Mixed, default: null },
    locationConfiguration: { type: Schema.Types.Mixed, default: null },
  },
  { _id: false, minimize: false }
)

const partyOrderAgreedProposalSchema = new Schema(
  {
    proposalId: { type: Schema.Types.ObjectId, ref: 'Proposal', default: null },
    number: { type: String, trim: true, default: '', maxlength: 80 },
    version: { type: Number, default: null, min: 1 },
    subtotal: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    total: { type: Number, default: 0, min: 0 },
    appliedAt: { type: Date, default: null },
    appliedByStaffId: {
      type: Schema.Types.ObjectId,
      ref: 'Staff',
      default: null,
    },
    snapshotHash: { type: String, trim: true, default: '', maxlength: 128 },
  },
  { _id: false }
)

const partyOrdersSchema = {
  createRequestKey: { type: String, maxlength: 128, default: undefined },
  createRequestActorId: { type: String, maxlength: 128, default: undefined },
  createRequestFingerprint: { type: String, maxlength: 64, default: undefined },
  sharedLocationRevision: { type: Number, default: 0, min: 0 },
  legacyLedgerMigrationId: { type: Schema.Types.ObjectId, default: null },
  legacyLedgerMigratedAt: { type: Date, default: null },
  sharedLocationBooking: { type: Boolean, default: false },
  partyEventGroupId: {
    type: Schema.Types.ObjectId,
    ref: 'PartyEventGroup',
    default: null,
    index: true,
  },
  tenantId: {
    type: Schema.Types.ObjectId,
    ref: 'Company',
    required: true,
    index: true,
  },
  title: {
    type: String,
    trim: true,
    default: '',
    maxlength: 180,
  },
  orderTypeId: { type: Schema.Types.ObjectId, default: null, index: true },
  orderTypeSnapshot: { type: String, default: '', maxlength: 180 },
  bookingVersion: { type: Number, default: 0 },
  servicePackages: { type: [partyOrderServicePackageSchema], default: undefined },
  places: { type: [partyOrderPlaceSchema], default: undefined },
  hasPaymentExpectations: { type: Boolean, default: false },
  rental: { type: new Schema({ startsAt: Date, endsAt: Date }, { _id: false }), default: null },
  discount: { type: new Schema({ type: { type: String, enum: ['amount', 'percent'], default: 'amount' }, value: { type: Number, default: 0, min: 0 } }, { _id: false }), default: () => ({ type: 'amount', value: 0 }) },
  pricingSnapshot: { type: Schema.Types.Mixed, default: null },
  status: {
    type: String,
    enum: ['draft', 'active', 'canceled', 'closed'],
    default: 'draft',
    index: true,
  },
  workflowStageId: { type: String, default: '', maxlength: 64, index: true },
  taskScheduleRevision: { type: Number, default: 0, min: 0 },
  clientId: {
    type: Schema.Types.ObjectId,
    ref: 'Client',
    default: null,
    index: true,
  },
  contactRoles: {
    partnerClientId: { type: Schema.Types.ObjectId, ref: 'Client', default: null },
    payerClientId: { type: Schema.Types.ObjectId, ref: 'Client', default: null },
    onsiteClientId: { type: Schema.Types.ObjectId, ref: 'Client', default: null },
    representAs: { type: String, trim: true, default: '', maxlength: 240 },
    communicationNotes: { type: String, trim: true, default: '', maxlength: 2000 },
    contactSettings: {
      type: [{
        _id: false,
        clientId: { type: Schema.Types.ObjectId, ref: 'Client', required: true },
        performerCanContact: { type: Boolean, required: true },
        allowedContactMethods: {
          type: [{ type: String, enum: ['phone', 'telegram', 'whatsapp', 'sms', 'email'] }],
          default: [],
          validate: (items) => items.length <= 5 && new Set(items).size === items.length,
        },
      }],
      default: undefined,
      validate: (items) => !items || items.length <= 100,
    },
    allowedContactMethods: {
      type: [{ type: String, enum: ['phone', 'telegram', 'whatsapp', 'sms', 'email'] }],
      default: [],
      validate: (items) => items.length <= 5 && new Set(items).size === items.length,
    },
  },
  client: {
    name: { type: String, trim: true, default: '', maxlength: 160 },
    phone: { type: String, trim: true, default: '', maxlength: 40 },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
      maxlength: 160,
    },
  },
  eventDate: {
    type: Date,
    default: null,
    index: true,
  },
  dateEnd: {
    type: Date,
    default: null,
  },
  durationMinutes: {
    type: Number,
    default: 60,
    min: 1,
  },
  placeType: {
    type: String,
    enum: ['company_location', 'client_address'],
    default: 'company_location',
  },
  locationId: {
    type: Schema.Types.ObjectId,
    ref: 'Location',
    default: null,
    index: true,
  },
  customAddress: {
    type: String,
    trim: true,
    default: '',
    maxlength: 500,
  },
  clientAddress: {
    town: { type: String, trim: true, default: '', maxlength: 120 },
    street: { type: String, trim: true, default: '', maxlength: 180 },
    house: { type: String, trim: true, default: '', maxlength: 60 },
    room: { type: String, trim: true, default: '', maxlength: 120 },
    comment: { type: String, trim: true, default: '', maxlength: 500 },
  },
  servicesIds: {
    type: [Schema.Types.ObjectId],
    default: [],
    index: true,
  },
  serviceTitle: {
    type: String,
    trim: true,
    default: '',
    maxlength: 180,
  },
  eventBrief: { type: partyOrderEventBriefSchema, default: () => ({}) },
  clientBriefLink: {
    type: new Schema(
      {
        secret: { type: String, required: true },
        createdAt: { type: Date, required: true },
      },
      { _id: false }
    ),
    select: false,
  },
  clientBriefSubmittedAt: { type: Date },
  orderItems: { type: [partyOrderItemSchema], default: [] },
  agreedProposal: {
    type: partyOrderAgreedProposalSchema,
    default: () => ({}),
  },
  proposalPublication: {
    type: new Schema({
      publicId: { type: String, required: true },
      variantIds: { type: [Schema.Types.ObjectId], required: true },
      validUntil: { type: Date, required: true },
      timeZone: { type: String, required: true },
      decision: { type: String, enum: ['', 'accepted', 'rejected'], default: '' },
      selectedProposalId: { type: Schema.Types.ObjectId, default: null },
      revision: { type: Number, default: 0 },
      lockedAt: { type: Date, default: null },
    }, { _id: false }),
    default: undefined,
    select: false,
  },
  commercialRevision: { type: Number, default: 0, min: 0 },
  reportCoordinatorStaffId: {
    type: Schema.Types.ObjectId,
    ref: 'Staff',
    default: null,
  },
  reportCoordinatorRevision: { type: Number, default: 0, min: 0 },
  inventoryHasShortage: { type: Boolean, default: false },
  locationFinanceRevision: { type: Number, default: 0 },
  inventorySyncError: { type: String, default: '', maxlength: 500 },
  inventoryCheckedAt: { type: Date, default: null },
  contractAmount: {
    type: Number,
    default: 0,
    min: 0,
  },
  transactions: {
    type: [partyOrderTransactionSchema],
    default: [],
  },
  additionalEvents: {
    type: [partyOrderAdditionalEventSchema],
    default: [],
  },
  preparation: { type: partyOrderPreparationSchema, default: () => ({}) },
  otherContacts: {
    type: [partyOrderOtherContactSchema],
    default: [],
  },
  googleCalendarEventId: { type: String, default: '' },
  googleCalendarCalendarId: { type: String, default: '' },
  googleCalendarEventUrl: { type: String, default: '' },
  googleCalendarImportKey: { type: String },
  calendarImportedAt: { type: Date, default: null },
  calendarImportChecked: { type: Boolean, default: true },
  googleCalendarSyncDisabled: { type: Boolean, default: false },
  calendarSyncError: {
    type: String,
    enum: ['', 'calendar_sync_unavailable', 'calendar_sync_failed'],
    default: '',
  },
  calendarSyncedAt: { type: Date, default: null },
  // Legacy field kept for backward-compatible reads of early PartyCRM orders.
  clientPayment: {
    totalAmount: { type: Number, default: 0, min: 0 },
    prepaidAmount: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['none', 'wait_prepayment', 'prepaid', 'paid'],
      default: 'none',
    },
  },
  fulfillment: {
    performedAt: { type: Date, default: null },
    amountKopecks: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
    recordedAt: { type: Date, default: null },
    recordedByStaffId: { type: Schema.Types.ObjectId, default: null },
  },
  assignedStaff: {
    type: [assignedStaffSchema],
    default: [],
  },
  responsibleStaffId: {
    type: Schema.Types.ObjectId,
    ref: 'Staff',
    default: null,
    index: true,
  },
  adminComment: {
    type: String,
    trim: true,
    default: '',
    maxlength: 2000,
  },
  performerComment: {
    type: String,
    trim: true,
    default: '',
    maxlength: 2000,
  },
  leadSource: {
    type: String,
    trim: true,
    default: '',
    maxlength: 120,
    index: true,
  },
  leadSourceLabel: {
    type: String,
    trim: true,
    default: '',
    maxlength: 120,
  },
  leadMeta: {
    type: Schema.Types.Mixed,
    default: {},
  },
}

export default partyOrdersSchema
