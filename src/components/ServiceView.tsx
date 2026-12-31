import { useMemo, useState } from 'react';
import { Search, Plus, ShoppingCart, Pencil, Printer, X } from 'lucide-react';
import type { CatalogItem, Customer, ServiceTicket, StoreSettings } from '../types';
import type { PrintablePayload } from './PrintableDocumentModal';
import {
  formatMoney,
  formatShortDate,
  getTicketStatusStyle,
  TICKET_STATUS_LABELS,
} from '../utils/format';

interface TicketPart {
  catalogItemId: number;
  sku: string;
  name: string;
  qty: number;
  priceCents: number;
}

interface ServiceViewProps {
  tickets: ServiceTicket[];
  customers: Customer[];
  catalog: CatalogItem[];
  settings: StoreSettings;
  onCreateTicket: (payload: {
    customerId?: number | null;
    customerName: string;
    customerPhone: string;
    deviceType: string;
    deviceModel: string;
    serialNo: string;
    issueSummary: string;
    technician: string;
    priority: string;
    estimatedCents: number;
    depositCents: number;
  }) => Promise<void>;
  onUpdateTicket: (
    id: number,
    payload: Partial<{
      status: string;
      technician: string;
      priority: string;
      finalCents: number;
      depositCents: number;
      issueSummary: string;
    }>,
  ) => Promise<void>;
  onAddPartToTicket: (ticketId: number, catalogItemId: number, qty: number) => Promise<void>;
  onBillTicketAtPos: (ticket: ServiceTicket) => void;
  onPrint: (payload: PrintablePayload) => void;
}

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'intake', label: 'Intake' },
  { key: 'diagnosing', label: 'Diagnosing' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'waiting_parts', label: 'Waiting Parts' },
  { key: 'ready', label: 'Ready' },
  { key: 'completed', label: 'Completed' },
] as const;

function parseParts(partsUsed: string): TicketPart[] {
  if (!partsUsed) return [];
  try {
    const parsed = JSON.parse(partsUsed);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function ServiceView({
  tickets,
  customers,
  catalog,
  settings,
  onCreateTicket,
  onUpdateTicket,
  onAddPartToTicket,
  onBillTicketAtPos,
  onPrint,
}: ServiceViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);

  const [selectedCustId, setSelectedCustId] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deviceType, setDeviceType] = useState('Laptop');
  const [deviceModel, setDeviceModel] = useState('');
  const [serialNo, setSerialNo] = useState('');
  const [issueSummary, setIssueSummary] = useState('');
  const [technician, setTechnician] = useState('David Njoroge');
  const [priority, setPriority] = useState('normal');
  const [estimateInput, setEstimateInput] = useState('1500');
  const [depositInput, setDepositInput] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [editingTicketId, setEditingTicketId] = useState<number | null>(null);
  const [editTech, setEditTech] = useState('');
  const [editPriority, setEditPriority] = useState('normal');
  const [editFinalInput, setEditFinalInput] = useState('0');
  const [editDepositInput, setEditDepositInput] = useState('0');
  const [editIssue, setEditIssue] = useState('');
  const [selectedPartId, setSelectedPartId] = useState<string>('');
  const [partQty, setPartQty] = useState('1');
  const [partBusy, setPartBusy] = useState(false);
  const [editError, setEditError] = useState('');

  const editingTicket = useMemo(
    () => (editingTicketId ? tickets.find((t) => t.id === editingTicketId) ?? null : null),
    [tickets, editingTicketId],
  );

  const inStockParts = useMemo(
    () => catalog.filter((item) => item.itemType === 'product' && item.stockQty > 0),
    [catalog],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.ticketNo.toLowerCase().includes(q) ||
        t.customerName.toLowerCase().includes(q) ||
        t.deviceModel.toLowerCase().includes(q) ||
        t.serialNo.toLowerCase().includes(q) ||
        t.issueSummary.toLowerCase().includes(q)
      );
    });
  }, [tickets, statusFilter, search]);

  const handleCustomerSelect = (val: string) => {
    setSelectedCustId(val);
    const found = customers.find((c) => String(c.id) === val);
    if (found) {
      setCustomerName(found.name);
      setCustomerPhone(found.phone);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onCreateTicket({
        customerId: selectedCustId ? Number(selectedCustId) : null,
        customerName,
        customerPhone,
        deviceType,
        deviceModel,
        serialNo,
        issueSummary,
        technician,
        priority,
        estimatedCents: Math.round((parseFloat(estimateInput) || 0) * 100),
        depositCents: Math.round((parseFloat(depositInput) || 0) * 100),
      });
      setModalOpen(false);
      setSelectedCustId('');
      setCustomerName('');
      setCustomerPhone('');
      setDeviceModel('');
      setSerialNo('');
      setIssueSummary('');
      setDepositInput('0');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log repair ticket.');
    } finally {
      setSaving(false);
    }
  };

  const handleAttachPart = async () => {
    if (!editingTicket || !selectedPartId) return;
    setPartBusy(true);
    setEditError('');
    try {
      const qty = Math.max(1, parseInt(partQty, 10) || 1);
      const partItem = catalog.find((c) => c.id === Number(selectedPartId));
      await onAddPartToTicket(editingTicket.id, Number(selectedPartId), qty);
      if (partItem) {
        const currentFinal = Math.round((parseFloat(editFinalInput) || 0) * 100);
        const updatedFinal = currentFinal + partItem.priceCents * qty;
        setEditFinalInput((updatedFinal / 100).toFixed(settings.currencyDecimals));
      }
      setSelectedPartId('');
      setPartQty('1');
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to add inventory part.');
    } finally {
      setPartBusy(false);
    }
  };

  return (
    <div className="h-full flex flex-col gap-1.5 sm:gap-2 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 sm:flex-1">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ticket #, customer..."
              className="w-full h-7 sm:h-8 pl-7 pr-2 bg-white border border-slate-200 rounded-md text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setError('');
              setModalOpen(true);
            }}
            className="sm:hidden h-7 px-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
        </div>

        <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md overflow-x-auto no-scrollbar sm:order-3 sm:w-full xl:w-auto xl:order-2">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStatusFilter(f.key)}
              className={`px-2 py-0.5 sm:py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === f.key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            setError('');
            setModalOpen(true);
          }}
          className="hidden sm:flex h-8 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-medium items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 sm:order-2 xl:order-3"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Repair Ticket</span>
        </button>
      </div>

      <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-lg overflow-auto">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500 z-10">
            <tr>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Ticket</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Customer</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Device &amp; Issue</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Tech</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Stage</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5 text-right">Deposit</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5 text-right">Balance</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5 text-right">POS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-500">
                  No repair or maintenance tickets match the filter.
                </td>
              </tr>
            ) : (
              filtered.map((t) => {
                const charge = t.finalCents > 0 ? t.finalCents : t.estimatedCents;
                const deposit = t.depositCents ?? 0;
                const balance = Math.max(0, charge - deposit);
                const parts = parseParts(t.partsUsed);
                return (
                  <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-1.5 px-2.5 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900">{t.ticketNo}</div>
                      <div className="text-[10px] text-slate-500">
                        {formatShortDate(t.intakeDate)}
                        {t.priority === 'urgent' && (
                          <span className="text-red-700 font-medium"> · Urgent</span>
                        )}
                      </div>
                    </td>
                    <td className="py-1.5 px-2.5 whitespace-nowrap">
                      <div className="font-medium text-slate-900">{t.customerName}</div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {t.customerPhone || '—'}
                      </div>
                    </td>
                    <td className="py-1.5 px-2.5 max-w-[240px]">
                      <div className="font-medium text-slate-900 truncate">
                        {t.deviceType} · {t.deviceModel}
                        {parts.length > 0 && (
                          <span className="text-[10px] font-mono text-blue-700">
                            {' '}
                            · {parts.length} part{parts.length > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{t.issueSummary}</div>
                    </td>
                    <td className="py-1.5 px-2.5 whitespace-nowrap text-slate-700">
                      {t.technician}
                    </td>
                    <td className="py-1.5 px-2.5 whitespace-nowrap">
                      <select
                        value={t.status}
                        onChange={(e) => onUpdateTicket(t.id, { status: e.target.value })}
                        aria-label={`Status for ${t.ticketNo}`}
                        className={`h-7 px-1.5 border rounded text-[11px] font-medium cursor-pointer focus:outline-none ${getTicketStatusStyle(
                          t.status,
                        )}`}
                      >
                        {Object.entries(TICKET_STATUS_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {deposit > 0 ? formatMoney(deposit, settings) : '—'}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-slate-900">
                        {formatMoney(balance, settings)}
                      </div>
                      {deposit > 0 && (
                        <div className="text-[10px] text-slate-500">
                          of {formatMoney(charge, settings)}
                        </div>
                      )}
                    </td>
                    <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onPrint({ kind: 'ticket', ticket: t })}
                          title="Print Repair Job Card"
                          aria-label={`Print job card ${t.ticketNo}`}
                          className="h-7 px-2 border border-slate-200 hover:bg-slate-100 text-slate-600 rounded text-[11px] inline-flex items-center cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTicketId(t.id);
                            setEditTech(t.technician);
                            setEditPriority(t.priority);
                            setEditFinalInput(
                              (charge / 100).toFixed(settings.currencyDecimals),
                            );
                            setEditDepositInput(
                              (deposit / 100).toFixed(settings.currencyDecimals),
                            );
                            setEditIssue(t.issueSummary);
                            setSelectedPartId('');
                            setPartQty('1');
                            setEditError('');
                          }}
                          aria-label={`Edit ${t.ticketNo}`}
                          className="h-7 px-2 border border-slate-200 hover:bg-slate-100 text-slate-600 rounded text-[11px] inline-flex items-center cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        {t.paidSaleId ? (
                          <span className="text-[11px] font-medium text-emerald-700 px-1">
                            Settled
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onBillTicketAtPos(t)}
                            className="h-7 px-2 bg-slate-900 hover:bg-blue-600 text-white rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <ShoppingCart className="w-3 h-3" />
                            <span>Bill</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                Log Repair / Maintenance Ticket
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 grid grid-cols-2 gap-2.5 text-xs">
              {error && (
                <div className="col-span-2 px-3 py-1.5 bg-red-50 border border-red-200 rounded text-red-700">
                  {error}
                </div>
              )}
              <div className="col-span-2">
                <label className="block text-slate-600 mb-1">Existing Customer (Optional)</label>
                <select
                  value={selectedCustId}
                  onChange={(e) => handleCustomerSelect(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
                >
                  <option value="">Walk-in / New Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Customer Name *</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Phone</label>
                <input
                  type="text"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Device Type</label>
                <select
                  value={deviceType}
                  onChange={(e) => setDeviceType(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
                >
                  <option value="Laptop">Laptop</option>
                  <option value="Desktop">Desktop</option>
                  <option value="Printer">Printer</option>
                  <option value="Network">Router / Network</option>
                  <option value="Other">Other Hardware</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Model *</label>
                <input
                  type="text"
                  required
                  value={deviceModel}
                  onChange={(e) => setDeviceModel(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Serial Number</label>
                <input
                  type="text"
                  value={serialNo}
                  onChange={(e) => setSerialNo(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
                >
                  <option value="normal">Normal</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Assigned Technician</label>
                <input
                  type="text"
                  value={technician}
                  onChange={(e) => setTechnician(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">
                  Estimated Fee ({settings.currencySymbol})
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={estimateInput}
                  onChange={(e) => setEstimateInput(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono tabular-nums"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-slate-600 mb-1">
                  Deposit Paid ({settings.currencySymbol})
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={depositInput}
                  onChange={(e) => setDepositInput(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono tabular-nums"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-slate-600 mb-1">Reported Issue *</label>
                <textarea
                  required
                  rows={2}
                  value={issueSummary}
                  onChange={(e) => setIssueSummary(e.target.value)}
                  className="w-full p-2 border border-slate-200 rounded resize-none"
                />
              </div>
            </div>
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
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
                {saving ? 'Logging...' : 'Create Ticket'}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingTicket && (
        <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onUpdateTicket(editingTicket.id, {
                technician: editTech,
                priority: editPriority,
                finalCents: Math.round((parseFloat(editFinalInput) || 0) * 100),
                depositCents: Math.round((parseFloat(editDepositInput) || 0) * 100),
                issueSummary: editIssue,
              });
              setEditingTicketId(null);
            }}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                Bench Ticket {editingTicket.ticketNo} · {editingTicket.deviceModel}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTicketId(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 grid grid-cols-2 gap-2.5 text-xs max-h-[75vh] overflow-y-auto">
              {editError && (
                <div className="col-span-2 px-2.5 py-1.5 bg-red-50 border border-red-200 rounded text-red-700">
                  {editError}
                </div>
              )}
              <div>
                <label className="block text-slate-600 mb-1">Technician</label>
                <input
                  type="text"
                  value={editTech}
                  onChange={(e) => setEditTech(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Priority</label>
                <select
                  value={editPriority}
                  onChange={(e) => setEditPriority(e.target.value)}
                  className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
                >
                  <option value="normal">Normal</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">
                  Total Repair Fee ({settings.currencySymbol})
                </label>
                <input
                  type="number"
                  min="0"
                  step={settings.currencyDecimals === 0 ? '1' : '0.01'}
                  value={editFinalInput}
                  onChange={(e) => setEditFinalInput(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">
                  Deposit Paid ({settings.currencySymbol})
                </label>
                <input
                  type="number"
                  min="0"
                  step={settings.currencyDecimals === 0 ? '1' : '0.01'}
                  value={editDepositInput}
                  onChange={(e) => setEditDepositInput(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono tabular-nums"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-slate-600 mb-1">Diagnostic / Repair Notes</label>
                <textarea
                  rows={2}
                  value={editIssue}
                  onChange={(e) => setEditIssue(e.target.value)}
                  className="w-full p-2 border border-slate-200 rounded resize-none"
                />
              </div>

              {/* Spare Parts Consumed from Inventory */}
              <div className="col-span-2 pt-2 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-800">
                    Consume Bench Spare Parts (Deducts Stock &amp; Adds to Fee)
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={selectedPartId}
                    onChange={(e) => setSelectedPartId(e.target.value)}
                    className="flex-1 h-8 px-2 border border-slate-200 rounded bg-white text-xs"
                  >
                    <option value="">Select in-stock part or accessory...</option>
                    {inStockParts.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} ({item.stockQty} left · {formatMoney(item.priceCents, settings)})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="1"
                    value={partQty}
                    onChange={(e) => setPartQty(e.target.value)}
                    aria-label="Part quantity"
                    className="w-14 h-8 px-2 border border-slate-200 rounded font-mono text-center"
                  />
                  <button
                    type="button"
                    disabled={!selectedPartId || partBusy}
                    onClick={handleAttachPart}
                    className="h-8 px-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    {partBusy ? 'Adding...' : 'Add Part'}
                  </button>
                </div>

                {parseParts(editingTicket.partsUsed).length > 0 && (
                  <div className="border border-slate-200 rounded bg-slate-50 divide-y divide-slate-200/70">
                    {parseParts(editingTicket.partsUsed).map((p, idx) => (
                      <div
                        key={idx}
                        className="px-2.5 py-1.5 flex items-center justify-between text-[11px]"
                      >
                        <span className="text-slate-800 truncate">
                          {p.qty}× {p.name}{' '}
                          <span className="text-slate-400 font-mono">({p.sku})</span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-900 shrink-0">
                          {formatMoney(p.priceCents * p.qty, settings)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onPrint({ kind: 'ticket', ticket: editingTicket })}
                className="h-8 px-3 border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Job Card</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTicketId(null)}
                  className="h-8 px-3 border border-slate-200 bg-white rounded-lg text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
