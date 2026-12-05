import mongoose, { Schema, Types, model } from 'mongoose';

export type Role = 'OWNER' | 'STAFF';
export type LedgerType = 'SALE' | 'PURCHASE' | 'DAMAGE' | 'RETURN';
const oid = (ref: string, extra: object = {}) => ({ type: Schema.Types.ObjectId, ref, ...extra });

/* ------------------------------------------------------------------ users */
export interface IUser { _id: Types.ObjectId; name: string; email: string; passwordHash: string; role: Role; active: boolean; createdAt: Date }
const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['OWNER', 'STAFF'], default: 'STAFF' },
    active: { type: Boolean, default: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
export const User = model<IUser>('User', userSchema);

/* -------------------------------------------------------------- merchants */
export interface IMerchant { _id: Types.ObjectId; name: string; contactName?: string; phone?: string; paymentTerms: string; leadTimeDays: number; onTimeRate: number; active: boolean }
const merchantSchema = new Schema<IMerchant>({
  name: { type: String, required: true, unique: true, trim: true },
  contactName: String,
  phone: String,
  paymentTerms: { type: String, default: 'Cash' },
  leadTimeDays: { type: Number, default: 3, min: 0 },
  onTimeRate: { type: Number, default: 90, min: 0, max: 100 },
  active: { type: Boolean, default: true },
});
export const Merchant = model<IMerchant>('Merchant', merchantSchema);

/* ---------------------------------------------------------------- catalog */
export interface IProduct { _id: Types.ObjectId; name: string; category: string; baseUnit: string; gstPercent: number; units: { name: string; factor: number }[] }
const productSchema = new Schema<IProduct>({
  name: { type: String, required: true, trim: true },
  category: { type: String, required: true, trim: true, index: true },
  baseUnit: { type: String, required: true, trim: true }, // kg | meter | piece | litre …  (all stock is stored in this unit)
  gstPercent: { type: Number, default: 18, min: 0, max: 100 },
  units: [{ _id: false, name: { type: String, required: true }, factor: { type: Number, required: true, min: 0.000001 } }],
});
export const Product = model<IProduct>('Product', productSchema);

export interface IVariant {
  _id: Types.ObjectId; product: Types.ObjectId; sku: string; barcode?: string | null; attributes: Record<string, string>;
  sellingPrice: number; priceUpdatedAt: Date; minStockThreshold: number; criticalThreshold: number; stock: number; active: boolean;
}
const variantSchema = new Schema<IVariant>({
  product: oid('Product', { required: true, index: true }),
  sku: { type: String, required: true, unique: true, trim: true },
  barcode: { type: String, default: undefined },
  attributes: { type: Schema.Types.Mixed, default: {} },
  sellingPrice: { type: Number, required: true, min: 0 }, // per BASE unit, excl. GST
  priceUpdatedAt: { type: Date, default: Date.now },
  minStockThreshold: { type: Number, default: 0, min: 0 },
  criticalThreshold: { type: Number, default: 0, min: 0 },
  stock: { type: Number, default: 0, min: 0 }, // base units – schema + conditional updates keep it >= 0
  active: { type: Boolean, default: true },
});
variantSchema.index({ barcode: 1 }, { unique: true, partialFilterExpression: { barcode: { $type: 'string' } } });
export const Variant = model<IVariant>('Variant', variantSchema);

/* ------------------------------------------------------- FIFO purchase layers */
export interface IBatch { _id: Types.ObjectId; variant: Types.ObjectId; merchant: Types.ObjectId; unitCost: number; qtyReceived: number; qtyRemaining: number; receivedAt: Date; reference?: string }
const batchSchema = new Schema<IBatch>({
  variant: oid('Variant', { required: true }),
  merchant: oid('Merchant', { required: true, index: true }),
  unitCost: { type: Number, required: true, min: 0 }, // per BASE unit
  qtyReceived: { type: Number, required: true, min: 0 },
  qtyRemaining: { type: Number, required: true, min: 0 },
  receivedAt: { type: Date, default: Date.now },
  reference: String,
});
batchSchema.index({ variant: 1, receivedAt: 1 });
export const Batch = model<IBatch>('Batch', batchSchema);

/* --------------------------------------------------------------- invoices */
export interface IInvoiceItem {
  variant: Types.ObjectId; description: string; unitName: string; unitFactor: number; qty: number; baseQty: number; unitPrice: number;
  grossAmount: number; discount: number; invoiceDiscountShare: number; taxable: number; gstPercent: number; gstAmount: number; lineTotal: number; cogs: number;
}
export interface IInvoice {
  _id: Types.ObjectId; number: number; clientId?: string | null; customerName?: string; customerPhone?: string; subtotal: number;
  itemDiscountTotal: number; invoiceDiscount: number; taxableTotal: number; gstTotal: number; total: number; createdBy: Types.ObjectId;
  createdAt: Date; items: IInvoiceItem[];
}
const invoiceItemSchema = new Schema<IInvoiceItem>(
  {
    variant: oid('Variant', { required: true }),
    description: String, unitName: String, unitFactor: Number, qty: Number, baseQty: Number, unitPrice: Number,
    grossAmount: Number, discount: { type: Number, default: 0 }, invoiceDiscountShare: { type: Number, default: 0 },
    taxable: Number, gstPercent: Number, gstAmount: Number, lineTotal: Number, cogs: { type: Number, default: 0 },
  },
  { _id: false },
);
const invoiceSchema = new Schema<IInvoice>({
  number: { type: Number, required: true, unique: true },
  clientId: { type: String, default: undefined }, // client-generated → idempotent offline replays
  customerName: String, customerPhone: String,
  subtotal: Number, itemDiscountTotal: Number, invoiceDiscount: Number, taxableTotal: Number, gstTotal: Number, total: Number,
  createdBy: oid('User', { required: true }),
  createdAt: { type: Date, default: Date.now, index: true },
  items: [invoiceItemSchema],
});
invoiceSchema.index({ clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } });
export const Invoice = model<IInvoice>('Invoice', invoiceSchema);

/* ---------------------------------------------------- immutable stock ledger */
export interface ILedger { _id: Types.ObjectId; variant: Types.ObjectId; batch?: Types.ObjectId; type: LedgerType; qtyChange: number; unitCost: number; refType?: string; refId?: string; note?: string; user?: Types.ObjectId; createdAt: Date }
const ledgerSchema = new Schema<ILedger>({
  variant: oid('Variant', { required: true }),
  batch: oid('Batch'),
  type: { type: String, enum: ['SALE', 'PURCHASE', 'DAMAGE', 'RETURN'], required: true },
  qtyChange: { type: Number, required: true }, // base units, signed (+in / -out)
  unitCost: { type: Number, default: 0 },
  refType: String, refId: String, note: String,
  user: oid('User'),
  createdAt: { type: Date, default: Date.now },
});
ledgerSchema.index({ variant: 1, createdAt: -1 });
ledgerSchema.index({ type: 1, createdAt: -1 });
// Append-only: the application can insert but never change or delete ledger rows.
const blocked = ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'] as const;
for (const op of blocked) {
  ledgerSchema.pre(op as any, function () { throw new Error('StockLedger is immutable (append-only)'); });
}
ledgerSchema.pre('save', function () { if (!this.isNew) throw new Error('StockLedger is immutable (append-only)'); });
export const Ledger = model<ILedger>('Ledger', ledgerSchema);

/* --------------------------------------------------------- settings / counters */
export const Setting = model<{ _id: string; value: string }>('Setting', new Schema({ _id: String, value: String }, { _id: false }));
export const Counter = model<{ _id: string; seq: number }>('Counter', new Schema({ _id: String, seq: { type: Number, default: 0 } }, { _id: false }));

export const idStr = (x: unknown) => String(x);
export { mongoose };
