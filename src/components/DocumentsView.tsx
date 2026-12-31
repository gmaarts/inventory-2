import { useMemo, useState } from 'react';
import { useDisplayPrefs } from '../contexts/DisplayPrefsContext';
import {
  Search,
  Plus,
  Printer,
  ArrowRightLeft,
  Truck,
  FileMinus,
  ShoppingCart,
  CheckCircle2,
  Trash2,
  Pencil,
  X,
} from 'lucide-react';
import type {
  BusinessDocument,
  CatalogItem,
  Customer,
  DocType,
  StoreSettings,
} from '../types';
import {
  computeCheckoutTotals,
  formatMoney,
  formatShortDate,
  getPaymentMethods,
} from '../utils/format';
import type { PrintablePayload } from './PrintableDocumentModal';

interface DocumentLineDraft {
  catalogItemId?: number | null;
  itemName: string;
  sku: string;
  description: string;
  qty: number;
  unitPriceInput: string;
  serialNo: string;
  warrantyDays: number;
}

interface DocumentsViewProps {
  documents: BusinessDocument[];
  customers: Customer[];
  catalog: CatalogItem[];
  settings: StoreSettings;
  onCreateDocument: (payload: {
    docType: DocType;
    customerId?: number | null;
    customerName: string;
    customerPhone?: string;
    customerEmail?: string;
    customerCompany?: string;
    customerTaxId?: string;
    referenceNo?: string;
    dueDate?: string | null;
    discountCents?: number;
    taxRatePercent?: number;
    notes?: string;
    terms?: string;
    items: Array<{
      catalogItemId?: number | null;
      itemName: string;
      sku?: string;
      description?: string;
      qty: number;
      unitPriceCents: number;
      serialNo?: string;
      warrantyDays?: number;
    }>;
  }) => Promise<BusinessDocument>;
  onUpdateDocument: (
    id: number,
    payload: Record<string, unknown>,
  ) => Promise<BusinessDocument>;
  onRecordPayment: (
    id: number,
    payload: { amountCents: number; paymentMethod: string; paymentReference?: string },
  ) => Promise<BusinessDocument>;
  onConvertToInvoice: (quoteId: number) => Promise<BusinessDocument>;
  onGenerateDeliveryNote: (documentId: number) => Promise<BusinessDocument>;
  onGenerateCreditNote: (documentId: number, reason: string) => Promise<BusinessDocument>;
  onLoadQuoteToPos: (doc: BusinessDocument) => void;
  onDeleteDocument: (id: number) => Promise<void>;
  onPrint: (payload: PrintablePayload) => void;
}

const DOC_TYPE_LABELS: Record<string, string> = {
  quotation: 'Quotation',
  invoice: 'Tax Invoice',
  delivery_note: 'Delivery Note',
  credit_note: 'Credit Note',
};

const DOC_STATUS_CLASSES: Record<string, string> = {
  paid: 'text-emerald-700',
  delivered: 'text-emerald-700',
  accepted: 'text-emerald-700',
  converted: 'text-blue-700',
  partial: 'text-amber-700',
  unpaid: 'text-red-700',
  sent: 'text-blue-700',
  dispatched: 'text-amber-700',
  issued: 'text-slate-700',
  draft: 'text-slate-500',
  cancelled: 'text-red-700',
};

export function DocumentsView({
  documents,
  customers,
  catalog,
  settings,
  onCreateDocument,
  onUpdateDocument,
  onRecordPayment,
  onConvertToInvoice,
  onGenerateDeliveryNote,
  onGenerateCreditNote,
  onLoadQuoteToPos,
  onDeleteDocument,
  onPrint,
}: DocumentsViewProps) {
  const { isDesktopView } = useDisplayPrefs();
  const [typeFilter, setTypeFilter] = useState<'all' | DocType>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(documents[0]?.id ?? null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionError, setActionError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Invoice payment inline bar
  const [showPayBar, setShowPayBar] = useState(false);
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payMethod, setPayMethod] = useState(getPaymentMethods(settings)[0] ?? 'M-Pesa');
  const [payRef, setPayRef] = useState('');

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<BusinessDocument | null>(null);
  const [docType, setDocType] = useState<DocType>('quotation');
  const [customerId, setCustomerId] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerCompany, setCustomerCompany] = useState('');
  const [customerTaxId, setCustomerTaxId] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [dueDateInput, setDueDateInput] = useState('');
  const [discountInput, setDiscountInput] = useState('0');
  const [taxRateInput, setTaxRateInput] = useState(String(settings.defaultTaxRate));
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState('');
  const [lines, setLines] = useState<DocumentLineDraft[]>([]);
  const [catalogPickId, setCatalogPickId] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      if (typeFilter !== 'all' && d.docType !== typeFilter) return false;
      if (!q) return true;
      return (
        d.docNo.toLowerCase().includes(q) ||
        d.customerName.toLowerCase().includes(q) ||
        d.customerCompany.toLowerCase().includes(q) ||
        d.referenceNo.toLowerCase().includes(q)
      );
    });
  }, [documents, typeFilter, search]);

  const activeDoc = filtered.find((d) => d.id === selectedId) ?? filtered[0] ?? null;

  const summaryCounts = useMemo(() => {
    const unpaidInvoices = documents.filter(
      (d) => d.docType === 'invoice' && d.status !== 'paid' && d.status !== 'cancelled',
    );
    const receivablesCents = unpaidInvoices.reduce(
      (a, d) => a + Math.max(0, d.totalCents - d.paidCents),
      0,
    );
    const openQuotes = documents.filter(
      (d) => d.docType === 'quotation' && ['draft', 'sent', 'accepted'].includes(d.status),
    );
    const quoteValueCents = openQuotes.reduce((a, d) => a + d.totalCents, 0);
    return {
      unpaidCount: unpaidInvoices.length,
      receivablesCents,
      openQuotesCount: openQuotes.length,
      quoteValueCents,
    };
  }, [documents]);

  const openCreateModal = (type: DocType) => {
    setEditingDoc(null);
    setDocType(type);
    setCustomerId(null);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setCustomerCompany('');
    setCustomerTaxId('');
    setReferenceNo('');
    const validityDays =
      type === 'quotation' ? settings.quoteValidityDays || 14 : settings.invoiceDueDays ?? 14;
    const defaultDue = new Date(Date.now() + Math.max(0, validityDays) * 86400000)
      .toISOString()
      .slice(0, 10);
    setDueDateInput(type === 'quotation' || type === 'invoice' ? defaultDue : '');
    setDiscountInput('0');
    setTaxRateInput(String(settings.defaultTaxRate));
    setNotes('');
    setTerms(
      type === 'quotation'
        ? settings.quoteTerms ||
            `Quotation valid for ${validityDays} days. Prices include warranty coverage as listed.`
        : type === 'invoice'
          ? settings.invoiceTerms ||
            `Payment due within ${validityDays} days via ${settings.mobileMoneyName} (${settings.mobileMoneyAccount}) or Bank EFT.`
          : type === 'delivery_note'
            ? settings.deliveryTerms || 'Goods inspected and received in good working condition.'
            : 'Credit applied to customer account or refunded.',
    );
    setLines([]);
    setCatalogPickId('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (doc: BusinessDocument) => {
    setEditingDoc(doc);
    setDocType((doc.docType as DocType) || 'quotation');
    setCustomerId(doc.customerId);
    setCustomerName(doc.customerName);
    setCustomerPhone(doc.customerPhone);
    setCustomerEmail(doc.customerEmail);
    setCustomerCompany(doc.customerCompany);
    setCustomerTaxId(doc.customerTaxId);
    setReferenceNo(doc.referenceNo);
    setDueDateInput(doc.dueDate ? new Date(doc.dueDate).toISOString().slice(0, 10) : '');
    setDiscountInput(String(Math.round(doc.discountCents / 100)));
    setTaxRateInput(String(doc.taxRatePercent));
    setNotes(doc.notes);
    setTerms(doc.terms);
    setLines(
      doc.items.map((i) => ({
        catalogItemId: i.catalogItemId,
        itemName: i.itemName,
        sku: i.sku,
        description: i.description,
        qty: i.qty,
        unitPriceInput: String(i.unitPriceCents / 100),
        serialNo: i.serialNo,
        warrantyDays: i.warrantyDays,
      })),
    );
    setFormError('');
    setModalOpen(true);
  };

  const handlePickCustomer = (idStr: string) => {
    if (!idStr) {
      setCustomerId(null);
      return;
    }
    const cust = customers.find((c) => c.id === Number(idStr));
    if (!cust) return;
    setCustomerId(cust.id);
    setCustomerName(cust.name);
    setCustomerPhone(cust.phone);
    setCustomerEmail(cust.email);
    setCustomerCompany(cust.company);
  };

  const handleAddCatalogLine = (itemIdStr: string) => {
    const item = catalog.find((c) => c.id === Number(itemIdStr));
    if (!item) return;
    setLines((prev) => [
      ...prev,
      {
        catalogItemId: item.id,
        itemName: item.name,
        sku: item.sku,
        description: '',
        qty: 1,
        unitPriceInput: String(item.priceCents / 100),
        serialNo: '',
        warrantyDays: item.itemType === 'product' ? settings.defaultWarrantyDays : 30,
      },
    ]);
    setCatalogPickId('');
  };

  const handleAddCustomLine = () => {
    setLines((prev) => [
      ...prev,
      {
        catalogItemId: null,
        itemName: '',
        sku: `${settings.skuPrefix}ITEM`,
        description: '',
        qty: 1,
        unitPriceInput: '0',
        serialNo: '',
        warrantyDays: 0,
      },
    ]);
  };

  const draftTotals = useMemo(() => {
    const sub = lines.reduce(
      (sum, l) => sum + Math.max(1, l.qty) * Math.round((parseFloat(l.unitPriceInput) || 0) * 100),
      0,
    );
    const disc = Math.round((parseFloat(discountInput) || 0) * 100);
    const rate = parseFloat(taxRateInput) || 0;
    return {
      subtotalCents: sub,
      ...computeCheckoutTotals(sub, disc, rate, settings.taxMode),
    };
  }, [lines, discountInput, taxRateInput, settings.taxMode]);

  const handleSaveDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) {
      setFormError('Customer or company name is required.');
      return;
    }
    if (lines.length === 0) {
      setFormError('Add at least one line item.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const payload = {
        docType,
        customerId,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim(),
        customerCompany: customerCompany.trim(),
        customerTaxId: customerTaxId.trim(),
        referenceNo: referenceNo.trim(),
        dueDate: dueDateInput || null,
        discountCents: Math.round((parseFloat(discountInput) || 0) * 100),
        taxRatePercent: Number(taxRateInput) || settings.defaultTaxRate,
        notes: notes.trim(),
        terms: terms.trim(),
        items: lines.map((l) => ({
          catalogItemId: l.catalogItemId ?? null,
          itemName: l.itemName.trim() || 'Hardware / Service',
          sku: l.sku.trim(),
          description: l.description.trim(),
          qty: Math.max(1, Math.round(l.qty)),
          unitPriceCents: Math.max(0, Math.round((parseFloat(l.unitPriceInput) || 0) * 100)),
          serialNo: l.serialNo.trim(),
          warrantyDays: Math.max(0, Math.round(l.warrantyDays || 0)),
        })),
      };
      if (editingDoc) {
        const updated = await onUpdateDocument(editingDoc.id, payload);
        setSelectedId(updated.id);
      } else {
        const created = await onCreateDocument(payload);
        setSelectedId(created.id);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save document.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full flex flex-col gap-1.5 sm:gap-2 overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 sm:flex-1">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search doc #, client, LPO..."
              className="w-full h-7 sm:h-8 pl-7 pr-2 bg-white border border-slate-200 rounded-md text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex items-center gap-1 shrink-0 sm:hidden">
            <button
              type="button"
              onClick={() => openCreateModal('quotation')}
              className="h-7 px-2 bg-white border border-slate-200 text-slate-800 rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3 h-3 text-blue-600" />
              <span>Quote</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateModal('invoice')}
              className="h-7 px-2 bg-blue-600 text-white rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              <span>Invoice</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:order-3 sm:w-full xl:w-auto xl:order-2 min-w-0">
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md shrink-0">
            {(
              [
                { key: 'all', label: 'All Docs' },
                { key: 'quotation', label: 'Quotations' },
                { key: 'invoice', label: 'Invoices' },
                { key: 'delivery_note', label: 'Delivery' },
                { key: 'credit_note', label: 'Credits' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setTypeFilter(tab.key)}
                className={`px-2 py-0.5 sm:py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  typeFilter === tab.key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="hidden xl:flex items-center gap-3 text-[11px] text-slate-600 font-mono tabular-nums pl-2 shrink-0">
            <span>
              Open Quotes:{' '}
              <strong className="text-slate-900">
                {summaryCounts.openQuotesCount} ({formatMoney(summaryCounts.quoteValueCents, settings)})
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Unpaid Invoices:{' '}
              <strong className="text-amber-700">
                {summaryCounts.unpaidCount} ({formatMoney(summaryCounts.receivablesCents, settings)})
              </strong>
            </span>
          </div>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 shrink-0 sm:order-2 xl:order-3">
          <button
            type="button"
            onClick={() => openCreateModal('quotation')}
            className="h-8 px-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-md text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-blue-600" />
            <span>Quotation</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('invoice')}
            className="h-8 px-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tax Invoice</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('delivery_note')}
            className="h-8 px-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-md text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Truck className="w-3.5 h-3.5 text-slate-600" />
            <span>Delivery Note</span>
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div
        className={`flex-1 min-h-0 gap-1.5 sm:gap-2 ${
          isDesktopView
            ? 'grid grid-cols-12 overflow-hidden'
            : 'flex flex-col lg:grid lg:grid-cols-12 overflow-y-auto lg:overflow-hidden'
        }`}
      >
        {/* Left: Documents Table */}
        <div
          className={`bg-white border border-slate-200 rounded-lg overflow-auto ${
            isDesktopView ? 'col-span-7 min-h-0' : 'lg:col-span-7 min-h-[250px] lg:min-h-0'
          }`}
        >
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500 z-10">
              <tr>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Doc #</th>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Type</th>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Customer</th>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Issued / Due</th>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Status</th>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5 text-right">Total / Bal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No documents match your filter. Create a Quotation or Tax Invoice above.
                  </td>
                </tr>
              ) : (
                filtered.map((doc) => {
                  const selected = activeDoc?.id === doc.id;
                  const balance = Math.max(0, doc.totalCents - doc.paidCents);
                  return (
                    <tr
                      key={doc.id}
                      onClick={() => {
                        setSelectedId(doc.id);
                        setShowPayBar(false);
                        setConfirmDeleteId(null);
                        setActionError('');
                      }}
                      className={`cursor-pointer transition-colors ${
                        selected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-1.5 px-2.5 font-mono font-medium text-slate-900 whitespace-nowrap">
                        <div>{doc.docNo}</div>
                        {doc.referenceNo && (
                          <div className="text-[10px] text-slate-400">{doc.referenceNo}</div>
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 text-slate-700 whitespace-nowrap">
                        {DOC_TYPE_LABELS[doc.docType] ?? doc.docType}
                      </td>
                      <td className="py-1.5 px-2.5 max-w-[160px]">
                        <div className="font-medium text-slate-900 truncate">{doc.customerName}</div>
                        {doc.customerCompany && (
                          <div className="text-[10px] text-slate-500 truncate">
                            {doc.customerCompany}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        <div>{formatShortDate(doc.issueDate)}</div>
                        {doc.dueDate && (
                          <div className="text-[10px] text-slate-400">
                            Due {formatShortDate(doc.dueDate)}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 whitespace-nowrap">
                        <span
                          className={`text-[11px] font-medium capitalize ${
                            DOC_STATUS_CLASSES[doc.status] ?? 'text-slate-700'
                          }`}
                        >
                          {doc.status}
                        </span>
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {doc.docType === 'credit_note' ? '-' : ''}
                          {formatMoney(doc.totalCents, settings)}
                        </div>
                        {doc.docType === 'invoice' && balance > 0 && (
                          <div className="text-[10px] text-amber-700">
                            Bal {formatMoney(balance, settings)}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Right: Document Inspector & Actions */}
        <div
          className={`bg-white border border-slate-200 rounded-lg flex flex-col ${
            isDesktopView ? 'col-span-5 min-h-0' : 'lg:col-span-5 min-h-[300px] lg:min-h-0'
          }`}
        >
          {!activeDoc ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500 p-4">
              Select a quotation, invoice, delivery note, or credit note to inspect or print.
            </div>
          ) : (
            <>
              <div className="px-3 py-2 border-b border-slate-100 shrink-0 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-slate-900">
                        {activeDoc.docNo}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        · {DOC_TYPE_LABELS[activeDoc.docType] ?? activeDoc.docType}
                      </span>
                      <span
                        className={`text-[11px] font-medium capitalize ${
                          DOC_STATUS_CLASSES[activeDoc.status] ?? 'text-slate-700'
                        }`}
                      >
                        · {activeDoc.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 truncate">
                      {activeDoc.customerName}
                      {activeDoc.customerCompany ? ` (${activeDoc.customerCompany})` : ''}
                      {activeDoc.referenceNo ? ` · Ref ${activeDoc.referenceNo}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPrint({ kind: 'document', document: activeDoc })}
                      className="h-7 px-2 bg-slate-900 hover:bg-slate-800 text-white rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3 h-3" />
                      <span>Print / PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(activeDoc)}
                      title="Edit document"
                      className="h-7 px-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDeleteId(confirmDeleteId === activeDoc.id ? null : activeDoc.id)
                      }
                      title="Delete document"
                      className="h-7 px-2 border border-red-200 hover:bg-red-50 text-red-700 rounded text-[11px] flex items-center cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Contextual Workflow Actions */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeDoc.docType === 'quotation' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === activeDoc.id}
                        onClick={async () => {
                          setBusyId(activeDoc.id);
                          setActionError('');
                          try {
                            const inv = await onConvertToInvoice(activeDoc.id);
                            setSelectedId(inv.id);
                          } catch (err) {
                            setActionError(
                              err instanceof Error ? err.message : 'Conversion failed.',
                            );
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="h-6 px-2 bg-blue-50 border border-blue-200 hover:bg-blue-100 text-blue-800 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3 h-3" />
                        <span>Convert to Invoice</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onLoadQuoteToPos(activeDoc)}
                        className="h-6 px-2 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <ShoppingCart className="w-3 h-3" />
                        <span>Load into POS</span>
                      </button>
                    </>
                  )}

                  {activeDoc.docType === 'invoice' && (
                    <>
                      {activeDoc.totalCents > activeDoc.paidCents && (
                        <button
                          type="button"
                          onClick={() => {
                            const bal = Math.max(0, activeDoc.totalCents - activeDoc.paidCents);
                            setPayAmountInput(String(bal / 100));
                            setShowPayBar((v) => !v);
                          }}
                          className="h-6 px-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Record Payment</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === activeDoc.id}
                        onClick={async () => {
                          setBusyId(activeDoc.id);
                          try {
                            const dn = await onGenerateDeliveryNote(activeDoc.id);
                            setSelectedId(dn.id);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="h-6 px-2 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <Truck className="w-3 h-3" />
                        <span>Delivery Note</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === activeDoc.id}
                        onClick={async () => {
                          setBusyId(activeDoc.id);
                          try {
                            const cn = await onGenerateCreditNote(
                              activeDoc.id,
                              `Credit note against ${activeDoc.docNo}`,
                            );
                            setSelectedId(cn.id);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="h-6 px-2 border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <FileMinus className="w-3 h-3" />
                        <span>Credit Note</span>
                      </button>
                    </>
                  )}

                  {activeDoc.docType === 'delivery_note' && activeDoc.status !== 'delivered' && (
                    <button
                      type="button"
                      disabled={busyId === activeDoc.id}
                      onClick={async () => {
                        setBusyId(activeDoc.id);
                        try {
                          await onUpdateDocument(activeDoc.id, { status: 'delivered' });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="h-6 px-2 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Mark Delivered</span>
                    </button>
                  )}
                </div>
              </div>

              {actionError && (
                <div className="px-3 py-1.5 bg-red-50 border-b border-red-200 text-[11px] text-red-700 shrink-0">
                  {actionError}
                </div>
              )}

              {confirmDeleteId === activeDoc.id && (
                <div className="px-3 py-1.5 bg-red-50 border-b border-red-200 flex items-center justify-between text-[11px] shrink-0">
                  <span className="text-red-800">Delete {activeDoc.docNo}?</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteDocument(activeDoc.id);
                        setConfirmDeleteId(null);
                      }}
                      className="h-6 px-2 bg-red-700 text-white rounded font-medium cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="h-6 px-2 bg-white border border-red-200 rounded cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {showPayBar && activeDoc.docType === 'invoice' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBusyId(activeDoc.id);
                    setActionError('');
                    try {
                      await onRecordPayment(activeDoc.id, {
                        amountCents: Math.round((parseFloat(payAmountInput) || 0) * 100),
                        paymentMethod: payMethod,
                        paymentReference: payRef,
                      });
                      setShowPayBar(false);
                      setPayRef('');
                    } catch (err) {
                      setActionError(err instanceof Error ? err.message : 'Payment failed.');
                    } finally {
                      setBusyId(null);
                    }
                  }}
                  className="px-3 py-2 bg-emerald-50 border-b border-emerald-200 grid grid-cols-12 gap-1.5 text-[11px] shrink-0"
                >
                  <input
                    type="number"
                    required
                    min="1"
                    step={settings.currencyDecimals === 0 ? '1' : '0.01'}
                    value={payAmountInput}
                    onChange={(e) => setPayAmountInput(e.target.value)}
                    placeholder="Amount"
                    className="col-span-4 h-7 px-2 bg-white border border-emerald-300 rounded font-mono tabular-nums"
                  />
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="col-span-3 h-7 px-1.5 bg-white border border-emerald-300 rounded"
                  >
                    {getPaymentMethods(settings).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="M-Pesa / Bank Ref"
                    className="col-span-3 h-7 px-2 bg-white border border-emerald-300 rounded font-mono"
                  />
                  <button
                    type="submit"
                    disabled={busyId === activeDoc.id}
                    className="col-span-2 h-7 bg-emerald-700 hover:bg-emerald-800 text-white rounded font-medium cursor-pointer"
                  >
                    Post
                  </button>
                </form>
              )}

              {/* Line Items */}
              <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 px-3">
                {activeDoc.items.map((item) => (
                  <div key={item.id} className="py-1.5 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">{item.itemName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {item.sku ? `${item.sku} · ` : ''}
                        {item.qty} × {formatMoney(item.unitPriceCents, settings)}
                        {item.serialNo ? ` · SN: ${item.serialNo}` : ''}
                      </div>
                      {item.description && (
                        <div className="text-[11px] text-slate-500 truncate">{item.description}</div>
                      )}
                    </div>
                    <div className="font-mono tabular-nums font-medium text-slate-900 shrink-0">
                      {formatMoney(item.lineTotalCents, settings)}
                    </div>
                  </div>
                ))}
              </div>

              {/* Totals Footer */}
              <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-1 text-xs shrink-0">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(activeDoc.subtotalCents, settings)}
                  </span>
                </div>
                {activeDoc.discountCents > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums">
                      -{formatMoney(activeDoc.discountCents, settings)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>
                    {settings.taxLabel} ({activeDoc.taxRatePercent}%{' '}
                    {activeDoc.taxMode === 'inclusive' ? 'Incl.' : 'Excl.'})
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(activeDoc.taxCents, settings)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-sm text-slate-900 pt-1 border-t border-slate-200">
                  <span>Total</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(activeDoc.totalCents, settings)}
                  </span>
                </div>
                {activeDoc.docType === 'invoice' && (
                  <div className="flex justify-between text-[11px] font-mono pt-0.5">
                    <span className="text-slate-600">
                      Paid: {formatMoney(activeDoc.paidCents, settings)}
                    </span>
                    <span
                      className={
                        activeDoc.totalCents > activeDoc.paidCents
                          ? 'text-amber-700 font-semibold'
                          : 'text-emerald-700 font-semibold'
                      }
                    >
                      Balance: {formatMoney(Math.max(0, activeDoc.totalCents - activeDoc.paidCents), settings)}
                    </span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create / Edit Document Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveDoc}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                {editingDoc
                  ? `Edit ${editingDoc.docNo}`
                  : `New ${DOC_TYPE_LABELS[docType] ?? 'Document'}`}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 text-xs">
              {formError && (
                <div className="px-3 py-1.5 bg-red-50 border border-red-200 rounded text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {!editingDoc && (
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">Document Type</label>
                    <select
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as DocType)}
                      className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
                    >
                      <option value="quotation">Quotation</option>
                      <option value="invoice">Tax Invoice</option>
                      <option value="delivery_note">Delivery Note</option>
                      <option value="credit_note">Credit Note</option>
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">Saved Customer</label>
                  <select
                    value={customerId ?? ''}
                    onChange={(e) => handlePickCustomer(e.target.value)}
                    className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
                  >
                    <option value="">Custom / Manual...</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.company ? `(${c.company})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">Customer Name *</label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full h-8 px-2 border border-slate-200 rounded"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">Company</label>
                  <input
                    type="text"
                    value={customerCompany}
                    onChange={(e) => setCustomerCompany(e.target.value)}
                    className="w-full h-8 px-2 border border-slate-200 rounded"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">Phone</label>
                  <input
                    type="text"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full h-8 px-2 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">Client Tax ID / PIN</label>
                  <input
                    type="text"
                    value={customerTaxId}
                    onChange={(e) => setCustomerTaxId(e.target.value)}
                    placeholder="Optional"
                    className="w-full h-8 px-2 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">PO / LPO / Ref #</label>
                  <input
                    type="text"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    placeholder="LPO-2026-01"
                    className="w-full h-8 px-2 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    {docType === 'quotation' ? 'Valid Until' : 'Due Date'}
                  </label>
                  <input
                    type="date"
                    value={dueDateInput}
                    onChange={(e) => setDueDateInput(e.target.value)}
                    className="w-full h-8 px-2 border border-slate-200 rounded font-mono"
                  />
                </div>
              </div>

              {/* Line Items Builder */}
              <div className="border border-slate-200 rounded-lg p-2.5 space-y-2 bg-slate-50/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-800">Line Items ({lines.length})</span>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={catalogPickId}
                      onChange={(e) => handleAddCatalogLine(e.target.value)}
                      className="h-7 px-2 border border-slate-200 rounded bg-white text-[11px] max-w-[240px]"
                    >
                      <option value="">+ Add from Catalog...</option>
                      {catalog.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} ({formatMoney(item.priceCents, settings)})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleAddCustomLine}
                      className="h-7 px-2 border border-slate-200 bg-white hover:bg-slate-50 rounded text-[11px] font-medium cursor-pointer"
                    >
                      + Custom Line
                    </button>
                  </div>
                </div>

                {lines.length === 0 ? (
                  <div className="py-4 text-center text-slate-400">
                    Select items from catalog or add a custom line.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {lines.map((line, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-1.5 items-center bg-white border border-slate-200 rounded p-1.5"
                      >
                        <input
                          type="text"
                          required
                          value={line.itemName}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, itemName: e.target.value } : l,
                              ),
                            )
                          }
                          placeholder="Item / Service name"
                          className="col-span-4 h-7 px-2 border border-slate-200 rounded"
                        />
                        <input
                          type="text"
                          value={line.serialNo}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, serialNo: e.target.value } : l,
                              ),
                            )
                          }
                          placeholder="Serial # (opt)"
                          className="col-span-2 h-7 px-2 border border-slate-200 rounded font-mono"
                        />
                        <input
                          type="number"
                          min="1"
                          value={line.qty}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, qty: Math.max(1, Number(e.target.value)) } : l,
                              ),
                            )
                          }
                          className="col-span-2 h-7 px-2 border border-slate-200 rounded font-mono tabular-nums text-right"
                        />
                        <input
                          type="number"
                          min="0"
                          step={settings.currencyDecimals === 0 ? '1' : '0.01'}
                          value={line.unitPriceInput}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, unitPriceInput: e.target.value } : l,
                              ),
                            )
                          }
                          placeholder="Price"
                          className="col-span-3 h-7 px-2 border border-slate-200 rounded font-mono tabular-nums text-right"
                        />
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="col-span-1 h-7 flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    Discount ({settings.currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    className="w-full h-8 px-2 border border-slate-200 rounded font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    {settings.taxLabel} % ({settings.taxMode})
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="30"
                    value={taxRateInput}
                    onChange={(e) => setTaxRateInput(e.target.value)}
                    className="w-full h-8 px-2 border border-slate-200 rounded font-mono tabular-nums"
                  />
                </div>
                <div className="col-span-2 flex items-end justify-end font-mono tabular-nums">
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500">
                      {settings.taxLabel}: {formatMoney(draftTotals.taxCents, settings)}
                    </div>
                    <div className="text-sm font-bold text-slate-900">
                      Total: {formatMoney(draftTotals.totalCents, settings)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">Notes</label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full p-2 border border-slate-200 rounded resize-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">Terms &amp; Payment</label>
                  <textarea
                    rows={2}
                    value={terms}
                    onChange={(e) => setTerms(e.target.value)}
                    className="w-full p-2 border border-slate-200 rounded resize-none"
                  />
                </div>
              </div>
            </div>

            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-8 px-3 border border-slate-200 bg-white rounded-lg text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-8 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium cursor-pointer"
              >
                {saving ? 'Saving...' : editingDoc ? 'Save Changes' : 'Create Document'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
