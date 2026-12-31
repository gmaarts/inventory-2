import { useMemo, useState } from 'react';
import { useDisplayPrefs } from '../contexts/DisplayPrefsContext';
import {
  Search,
  Plus,
  Pencil,
  X,
  MessageSquare,
  MessageCircle,
  ExternalLink,
  Check,
  Users,
  User,
} from 'lucide-react';
import type {
  Customer,
  MpesaPublicConfig,
  Sale,
  ServiceTicket,
  SmsCampaign,
  StoreSettings,
} from '../types';
import { formatMoney, formatShortDate, TICKET_STATUS_LABELS } from '../utils/format';
import { personalizePromoMessage } from '../lib/messaging';

interface PromoRecipientPayload {
  name?: string;
  phone: string;
  company?: string;
}

interface WaLinkItem {
  name: string;
  phone: string;
  message: string;
  url: string;
}

interface CustomersViewProps {
  customers: Customer[];
  sales: Sale[];
  tickets: ServiceTicket[];
  settings: StoreSettings;
  mpesaConfig: MpesaPublicConfig | null;
  smsCampaigns: SmsCampaign[];
  onCreateCustomer: (payload: {
    name: string;
    phone: string;
    email: string;
    company: string;
    notes?: string;
  }) => Promise<Customer>;
  onUpdateCustomer: (
    id: number,
    payload: Partial<{
      name: string;
      phone: string;
      email: string;
      company: string;
      notes: string;
    }>,
  ) => Promise<void>;
  onSendSmsCampaign: (payload: {
    title: string;
    message: string;
    recipients: PromoRecipientPayload[];
    personalize?: boolean;
  }) => Promise<{ campaign: SmsCampaign; demo: boolean; samplePreview?: string }>;
  onSendWhatsappCampaign: (payload: {
    title: string;
    message: string;
    recipients: PromoRecipientPayload[];
    personalize?: boolean;
  }) => Promise<{
    campaign: SmsCampaign;
    mode?: string;
    demo: boolean;
    waLinks: WaLinkItem[];
    errors: string[];
  }>;
}

type PromoChannel = 'sms' | 'whatsapp';
type PromoTargetMode = 'all' | 'segment' | 'group' | 'single';
type PromoSegment = 'repairs' | 'buyers' | 'mpesa';

const DEFAULT_SMS_TEMPLATE =
  'Hello {first_name}, enjoy special hardware & servicing deals this week at {store}! Call {phone}.';
const DEFAULT_WA_TEMPLATE =
  'Hi {first_name}, we have fresh stock & special offers at {store} this week! Reply here or call {phone} to reserve yours.';
const PLACEHOLDER_CHIPS = ['{first_name}', '{name}', '{company}', '{store}', '{phone}'] as const;

export function CustomersView({
  customers,
  sales,
  tickets,
  settings,
  mpesaConfig,
  smsCampaigns,
  onCreateCustomer,
  onUpdateCustomer,
  onSendSmsCampaign,
  onSendWhatsappCampaign,
}: CustomersViewProps) {
  const { isDesktopView } = useDisplayPrefs();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(customers[0]?.id ?? null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Unified SMS & WhatsApp Promo Studio state
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoChannel, setPromoChannel] = useState<PromoChannel>('sms');
  const [targetMode, setTargetMode] = useState<PromoTargetMode>('all');
  const [promoSegment, setPromoSegment] = useState<PromoSegment>('repairs');
  const [singleCustomerId, setSingleCustomerId] = useState<number | null>(null);
  const [groupIds, setGroupIds] = useState<number[]>([]);
  const [groupSearch, setGroupSearch] = useState('');
  const [autoName, setAutoName] = useState<boolean>(mpesaConfig?.smsAutoName !== false);
  const [promoTitle, setPromoTitle] = useState('Weekly Promo');
  const [promoBody, setPromoBody] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState('');
  const [promoNotice, setPromoNotice] = useState('');
  const [waLinks, setWaLinks] = useState<WaLinkItem[]>([]);
  const [openedWaPhones, setOpenedWaPhones] = useState<Set<string>>(new Set());

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
      );
    });
  }, [customers, search]);

  const activeCustomer =
    filtered.find((c) => c.id === selectedId) ?? filtered[0] ?? null;

  const customerStats = useMemo(() => {
    const spendMap = new Map<number, { count: number; totalCents: number }>();
    for (const s of sales) {
      if (!s.customerId) continue;
      const cur = spendMap.get(s.customerId) ?? { count: 0, totalCents: 0 };
      cur.count += 1;
      cur.totalCents += s.totalCents;
      spendMap.set(s.customerId, cur);
    }
    const ticketMap = new Map<number, number>();
    for (const t of tickets) {
      if (!t.customerId || t.status === 'completed') continue;
      ticketMap.set(t.customerId, (ticketMap.get(t.customerId) ?? 0) + 1);
    }
    return { spendMap, ticketMap };
  }, [sales, tickets]);

  const activeSales = useMemo(
    () => (activeCustomer ? sales.filter((s) => s.customerId === activeCustomer.id) : []),
    [activeCustomer, sales],
  );
  const activeTickets = useMemo(
    () => (activeCustomer ? tickets.filter((t) => t.customerId === activeCustomer.id) : []),
    [activeCustomer, tickets],
  );

  const customersWithPhone = useMemo(
    () => customers.filter((c) => c.phone.trim().length > 0),
    [customers],
  );

  const groupFilteredCustomers = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return customersWithPhone;
    return customersWithPhone.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q),
    );
  }, [customersWithPhone, groupSearch]);

  const promoRecipients = useMemo<PromoRecipientPayload[]>(() => {
    const activeRepairIds = new Set(
      tickets.filter((t) => t.status !== 'completed' && t.customerId).map((t) => t.customerId!),
    );
    const buyerIds = new Set(sales.filter((s) => s.customerId).map((s) => s.customerId!));
    const mpesaBuyerIds = new Set(
      sales
        .filter((s) => s.customerId && s.paymentMethod.toLowerCase().includes('m-pesa'))
        .map((s) => s.customerId!),
    );

    let list: Customer[] = [];
    if (targetMode === 'all') {
      list = customersWithPhone;
    } else if (targetMode === 'segment') {
      list = customersWithPhone.filter((c) => {
        if (promoSegment === 'repairs') return activeRepairIds.has(c.id);
        if (promoSegment === 'buyers') return buyerIds.has(c.id);
        if (promoSegment === 'mpesa') return mpesaBuyerIds.has(c.id);
        return true;
      });
    } else if (targetMode === 'group') {
      const selected = new Set(groupIds);
      list = customersWithPhone.filter((c) => selected.has(c.id));
    } else if (targetMode === 'single') {
      const found = customersWithPhone.find((c) => c.id === singleCustomerId);
      list = found ? [found] : [];
    }

    return list.map((c) => ({
      name: c.name,
      phone: c.phone.trim(),
      company: c.company,
    }));
  }, [customersWithPhone, tickets, sales, targetMode, promoSegment, groupIds, singleCustomerId]);

  const previewText = useMemo(() => {
    const sample = promoRecipients[0] ?? {
      name: 'Jane Mwangi',
      phone: '0712345678',
      company: 'Acme Tech',
    };
    return personalizePromoMessage(
      promoBody || '',
      sample,
      { storeName: settings.storeName, storePhone: settings.storePhone },
      autoName,
    );
  }, [promoBody, promoRecipients, settings.storeName, settings.storePhone, autoName]);

  const defaultTemplateFor = (channel: PromoChannel) => {
    if (channel === 'whatsapp') {
      return mpesaConfig?.whatsappPromoTemplate?.trim() || DEFAULT_WA_TEMPLATE;
    }
    return mpesaConfig?.smsPromoTemplate?.trim() || DEFAULT_SMS_TEMPLATE;
  };

  const openCreate = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setEmail('');
    setCompany('');
    setNotes('');
    setError('');
    setModalOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setName(c.name);
    setPhone(c.phone);
    setEmail(c.email);
    setCompany(c.company);
    setNotes(c.notes);
    setError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editing) {
        await onUpdateCustomer(editing.id, { name, phone, email, company, notes });
      } else {
        const created = await onCreateCustomer({ name, phone, email, company, notes });
        setSelectedId(created.id);
      }
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save customer.');
    } finally {
      setSaving(false);
    }
  };

  const openPromoModal = (channel: PromoChannel = 'sms', singleTarget?: Customer | null) => {
    setPromoChannel(channel);
    setAutoName(mpesaConfig?.smsAutoName !== false);
    setPromoBody(defaultTemplateFor(channel));
    setPromoTitle(channel === 'whatsapp' ? 'WhatsApp Promo' : 'Weekly SMS Promo');
    setPromoError('');
    setPromoNotice('');
    setWaLinks([]);
    setOpenedWaPhones(new Set());
    if (singleTarget && singleTarget.phone.trim()) {
      setTargetMode('single');
      setSingleCustomerId(singleTarget.id);
    } else {
      setTargetMode('all');
      setSingleCustomerId(customersWithPhone[0]?.id ?? null);
    }
    setPromoOpen(true);
  };

  const switchChannel = (next: PromoChannel) => {
    if (next === promoChannel) return;
    const prevDefault = defaultTemplateFor(promoChannel);
    setPromoChannel(next);
    setWaLinks([]);
    setPromoError('');
    setPromoNotice('');
    if (!promoBody.trim() || promoBody.trim() === prevDefault.trim()) {
      setPromoBody(defaultTemplateFor(next));
    }
    if (promoTitle === 'Weekly SMS Promo' && next === 'whatsapp') {
      setPromoTitle('WhatsApp Promo');
    } else if (promoTitle === 'WhatsApp Promo' && next === 'sms') {
      setPromoTitle('Weekly SMS Promo');
    }
  };

  const toggleGroupId = (id: number) => {
    setGroupIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const insertToken = (token: string) => {
    setPromoBody((prev) => {
      if (!prev) return token;
      const needsSpace = !/\s$/.test(prev);
      return `${prev}${needsSpace ? ' ' : ''}${token}`;
    });
  };

  const waProvider = mpesaConfig?.whatsappProvider ?? 'wa_link';
  const waNeedsToken = waProvider === 'meta_cloud' || waProvider === 'twilio';

  return (
    <div className="h-full flex flex-col gap-1.5 sm:gap-2 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="relative min-w-[130px] max-w-xs flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer, phone..."
            className="w-full h-7 sm:h-8 pl-7 pr-2 bg-white border border-slate-200 rounded-md text-xs text-slate-900 focus:outline-none focus:border-blue-600"
          />
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => openPromoModal('whatsapp')}
            className="h-7 sm:h-8 px-2 sm:px-3 bg-white border border-emerald-200 hover:bg-emerald-50 text-emerald-800 rounded-md text-[11px] sm:text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
            <span className="sm:hidden">WA</span>
            <span className="hidden sm:inline">WhatsApp Promo</span>
          </button>
          <button
            type="button"
            onClick={() => openPromoModal('sms')}
            className="h-7 sm:h-8 px-2 sm:px-3 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-md text-[11px] sm:text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
            <span className="sm:hidden">SMS</span>
            <span className="hidden sm:inline">SMS Promo</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="h-7 sm:h-8 px-2.5 sm:px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-[11px] sm:text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="sm:hidden">Add</span>
            <span className="hidden sm:inline">Add Customer</span>
          </button>
        </div>
      </div>

      <div
        className={`flex-1 min-h-0 gap-1.5 sm:gap-2 ${
          isDesktopView
            ? 'grid grid-cols-12 overflow-hidden'
            : 'flex flex-col lg:grid lg:grid-cols-12 overflow-y-auto lg:overflow-hidden'
        }`}
      >
        <div
          className={`bg-white border border-slate-200 rounded-lg overflow-auto ${
            isDesktopView ? 'col-span-7 min-h-0' : 'lg:col-span-7 min-h-[250px] lg:min-h-0'
          }`}
        >
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500 z-10">
              <tr>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Customer</th>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Phone / Email</th>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5 text-right">Orders</th>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5 text-right">Spend</th>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5 text-right">Repairs</th>
                <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5 text-right">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No customers match your search.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  const stats = customerStats.spendMap.get(c.id) ?? { count: 0, totalCents: 0 };
                  const openRepairs = customerStats.ticketMap.get(c.id) ?? 0;
                  const isSelected = activeCustomer?.id === c.id;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedId(c.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-1.5 px-2.5">
                        <div className="font-medium text-slate-900">{c.name}</div>
                        <div className="text-[10px] text-slate-500">
                          {c.company || 'Individual'}
                        </div>
                      </td>
                      <td className="py-1.5 px-2.5 text-[11px] text-slate-600 font-mono">
                        <div>{c.phone || '—'}</div>
                        <div className="text-slate-400 font-sans truncate max-w-[150px]">
                          {c.email}
                        </div>
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-slate-700">
                        {stats.count}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatMoney(stats.totalCents, settings)}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-slate-700">
                        {openRepairs}
                      </td>
                      <td className="py-1.5 px-2.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEdit(c);
                          }}
                          aria-label={`Edit ${c.name}`}
                          className="p-1 text-slate-400 hover:text-blue-600 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div
          className={`bg-white border border-slate-200 rounded-lg flex flex-col ${
            isDesktopView ? 'col-span-5 min-h-0' : 'lg:col-span-5 min-h-[300px] lg:min-h-0'
          }`}
        >
          {!activeCustomer ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500 p-4">
              Select a customer to view account history.
            </div>
          ) : (
            <>
              <div className="px-3 py-2 border-b border-slate-100 shrink-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-display font-semibold text-xs text-slate-900 truncate">
                      {activeCustomer.name}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                      {activeCustomer.phone || 'No phone'} · {activeCustomer.email || 'No email'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={!activeCustomer.phone.trim()}
                      onClick={() => openPromoModal('sms', activeCustomer)}
                      className="h-6 px-2 border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded text-[11px] font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <MessageSquare className="w-3 h-3 text-blue-600" />
                      <span>SMS</span>
                    </button>
                    <button
                      type="button"
                      disabled={!activeCustomer.phone.trim()}
                      onClick={() => openPromoModal('whatsapp', activeCustomer)}
                      className="h-6 px-2 border border-emerald-200 hover:bg-emerald-50 disabled:opacity-40 rounded text-[11px] font-medium text-emerald-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <MessageCircle className="w-3 h-3 text-emerald-600" />
                      <span>WA</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 text-xs">
                <div>
                  <div className="text-[11px] font-medium text-slate-700 mb-1">
                    Service History ({activeTickets.length})
                  </div>
                  {activeTickets.length === 0 ? (
                    <div className="text-[11px] text-slate-400">No repair tickets recorded.</div>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                      {activeTickets.map((t) => (
                        <div key={t.id} className="p-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 truncate">
                              <span className="font-mono">{t.ticketNo}</span> · {t.deviceModel}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {t.issueSummary}
                            </div>
                          </div>
                          <span className="text-[11px] text-slate-700 shrink-0">
                            {TICKET_STATUS_LABELS[t.status] ?? t.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[11px] font-medium text-slate-700 mb-1">
                    Purchases ({activeSales.length})
                  </div>
                  {activeSales.length === 0 ? (
                    <div className="text-[11px] text-slate-400">No POS purchases recorded.</div>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                      {activeSales.map((s) => (
                        <div key={s.id} className="p-2 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-mono font-medium text-slate-800">
                              {s.receiptNo}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatShortDate(s.createdAt)} · {s.paymentMethod}
                            </div>
                          </div>
                          <div className="font-mono tabular-nums font-semibold text-slate-900">
                            {formatMoney(s.totalCents, settings)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                {editing ? 'Edit Customer Account' : 'Add Customer Account'}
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
                <label className="block text-slate-600 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Phone</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-slate-600 mb-1">Company / Organization</label>
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  className="w-full h-8 px-2.5 border border-slate-200 rounded"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-slate-600 mb-1">Account Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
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
                {saving ? 'Saving...' : 'Save Customer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {promoOpen && (
        <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-display font-semibold text-slate-900">
                  Promo Broadcast Studio
                </h3>
                <div className="flex border border-slate-200 rounded-md overflow-hidden text-[11px]">
                  <button
                    type="button"
                    onClick={() => switchChannel('sms')}
                    className={`px-2.5 py-0.5 font-medium inline-flex items-center gap-1 cursor-pointer ${
                      promoChannel === 'sms'
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <MessageSquare className="w-3 h-3" />
                    <span>SMS</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchChannel('whatsapp')}
                    className={`px-2.5 py-0.5 font-medium inline-flex items-center gap-1 cursor-pointer ${
                      promoChannel === 'whatsapp'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <MessageCircle className="w-3 h-3" />
                    <span>WhatsApp</span>
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPromoOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setPromoBusy(true);
                setPromoError('');
                setPromoNotice('');
                setWaLinks([]);
                setOpenedWaPhones(new Set());
                try {
                  if (promoChannel === 'sms') {
                    const res = await onSendSmsCampaign({
                      title: promoTitle,
                      message: promoBody,
                      recipients: promoRecipients,
                      personalize: autoName,
                    });
                    setPromoNotice(
                      `SMS campaign ${res.demo ? 'logged (sandbox)' : 'sent'} to ${res.campaign.deliveredCount}/${res.campaign.recipientCount} recipients${res.samplePreview ? ` — Sample: "${res.samplePreview.slice(0, 72)}"` : ''}.`,
                    );
                  } else {
                    const res = await onSendWhatsappCampaign({
                      title: promoTitle,
                      message: promoBody,
                      recipients: promoRecipients,
                      personalize: autoName,
                    });
                    setWaLinks(res.waLinks ?? []);
                    if (res.waLinks && res.waLinks.length > 0) {
                      setPromoNotice(
                        `Prepared ${res.waLinks.length} personalized WhatsApp messages below. Click each button to open WhatsApp and send.`,
                      );
                    } else if (res.errors && res.errors.length > 0) {
                      setPromoNotice(
                        `Sent ${res.campaign.deliveredCount}/${res.campaign.recipientCount}. Some errors: ${res.errors[0]}`,
                      );
                    } else {
                      setPromoNotice(
                        `WhatsApp campaign ${res.demo ? 'logged (demo mode)' : 'sent'} to ${res.campaign.deliveredCount}/${res.campaign.recipientCount} recipients.`,
                      );
                    }
                  }
                } catch (err) {
                  setPromoError(err instanceof Error ? err.message : 'Failed to send campaign.');
                } finally {
                  setPromoBusy(false);
                }
              }}
              className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-xs"
            >
              {promoChannel === 'sms' &&
                !mpesaConfig?.hasSmsApiKey &&
                (mpesaConfig?.smsProvider ?? 'africastalking_sandbox') ===
                  'africastalking_sandbox' && (
                  <div className="px-3 py-1.5 bg-blue-50 border border-blue-200 rounded text-blue-800 text-[11px]">
                    Sandbox Demo mode — campaigns log and simulate delivery until you save an
                    Africa&apos;s Talking API key in Settings → SMS &amp; OTP Gateway.
                  </div>
                )}

              {promoChannel === 'whatsapp' && waProvider === 'wa_link' && (
                <div className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded text-emerald-900 text-[11px]">
                  Click-to-Chat mode active — no API key needed. Clicking send prepares personalized{' '}
                  <span className="font-mono">wa.me</span> links for every recipient below. Switch to
                  Meta Cloud API or Twilio in Settings → WhatsApp for automated bulk sending.
                </div>
              )}

              {promoChannel === 'whatsapp' && waNeedsToken && !mpesaConfig?.hasWhatsappAccessToken && (
                <div className="px-3 py-1.5 bg-amber-50 border border-amber-200 rounded text-amber-900 text-[11px]">
                  WhatsApp API token not configured yet — campaigns log in demo mode until you save
                  credentials in Settings → WhatsApp Promos &amp; API.
                </div>
              )}

              {promoError && (
                <div className="px-3 py-1.5 bg-red-50 border border-red-200 rounded text-red-700">
                  {promoError}
                </div>
              )}
              {promoNotice && (
                <div className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded text-emerald-800">
                  {promoNotice}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Campaign Name</label>
                  <input
                    type="text"
                    required
                    value={promoTitle}
                    onChange={(e) => setPromoTitle(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-200 rounded"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">
                    Send To ({promoRecipients.length}{' '}
                    {promoRecipients.length === 1 ? 'contact' : 'contacts'})
                  </label>
                  <div className="grid grid-cols-4 border border-slate-200 rounded overflow-hidden h-8 text-[11px]">
                    {(
                      [
                        ['all', 'All'],
                        ['segment', 'Segment'],
                        ['group', 'Group'],
                        ['single', '1 Person'],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setTargetMode(mode)}
                        className={`font-medium cursor-pointer transition-colors ${
                          targetMode === mode
                            ? 'bg-slate-900 text-white'
                            : 'bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {targetMode === 'segment' && (
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['repairs', 'Active Repair Clients'],
                      ['buyers', 'Previous POS Buyers'],
                      ['mpesa', 'M-Pesa Buyers'],
                    ] as const
                  ).map(([seg, label]) => (
                    <button
                      key={seg}
                      type="button"
                      onClick={() => setPromoSegment(seg)}
                      className={`h-8 px-2 rounded border text-[11px] font-medium cursor-pointer ${
                        promoSegment === seg
                          ? 'border-blue-600 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {targetMode === 'single' && (
                <div>
                  <label className="text-[11px] text-slate-600 mb-1 flex items-center gap-1">
                    <User className="w-3 h-3" />
                    <span>Select Customer</span>
                  </label>
                  <select
                    value={singleCustomerId ?? ''}
                    onChange={(e) => setSingleCustomerId(Number(e.target.value) || null)}
                    className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
                  >
                    {customersWithPhone.length === 0 ? (
                      <option value="">No customers with phone numbers</option>
                    ) : (
                      customersWithPhone.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} — {c.phone}
                          {c.company ? ` (${c.company})` : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {targetMode === 'group' && (
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-700 font-medium">
                      <Users className="w-3.5 h-3.5 text-slate-500" />
                      <span>Custom Group ({groupIds.length} selected)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={groupSearch}
                        onChange={(e) => setGroupSearch(e.target.value)}
                        placeholder="Filter..."
                        className="h-6 px-2 text-[11px] border border-slate-200 rounded bg-white w-28"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setGroupIds((prev) => {
                            const merged = new Set(prev);
                            for (const c of groupFilteredCustomers) merged.add(c.id);
                            return Array.from(merged);
                          })
                        }
                        className="text-[11px] text-blue-700 hover:underline cursor-pointer"
                      >
                        Select Visible
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupIds([])}
                        className="text-[11px] text-slate-500 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="max-h-32 overflow-y-auto divide-y divide-slate-100">
                    {groupFilteredCustomers.length === 0 ? (
                      <div className="p-3 text-center text-[11px] text-slate-400">
                        No matching customers with phone numbers.
                      </div>
                    ) : (
                      groupFilteredCustomers.map((c) => {
                        const checked = groupIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className={`px-2.5 py-1.5 flex items-center justify-between gap-2 cursor-pointer text-[11px] ${
                              checked ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleGroupId(c.id)}
                              />
                              <span className="font-medium text-slate-800 truncate">{c.name}</span>
                              {c.company && (
                                <span className="text-slate-400 truncate">· {c.company}</span>
                              )}
                            </div>
                            <span className="font-mono text-slate-500 shrink-0">{c.phone}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] text-slate-600 font-medium">
                    Message Template
                  </label>
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoName}
                        onChange={(e) => setAutoName(e.target.checked)}
                      />
                      <span>Auto-insert customer names</span>
                    </label>
                    <span className="text-[10px] font-mono text-slate-500">
                      {promoBody.length} chars
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1 mb-1.5">
                  <span className="text-[10px] text-slate-400 mr-0.5">Insert:</span>
                  {PLACEHOLDER_CHIPS.map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() => insertToken(token)}
                      className="px-1.5 py-0.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded font-mono text-[10px] text-slate-700 cursor-pointer"
                    >
                      {token}
                    </button>
                  ))}
                </div>
                <textarea
                  required
                  rows={3}
                  value={promoBody}
                  onChange={(e) => setPromoBody(e.target.value)}
                  className="w-full p-2 border border-slate-200 rounded resize-none"
                />
              </div>

              <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-md">
                <div className="text-[10px] font-medium text-slate-500 mb-0.5">
                  Live Preview (
                  {promoRecipients[0]?.name || 'Sample Customer'})
                </div>
                <div className="text-[11px] text-slate-800 whitespace-pre-wrap">
                  {previewText || 'Type a message above to preview personalization.'}
                </div>
              </div>

              {waLinks.length > 0 && (
                <div className="border border-emerald-200 bg-emerald-50/40 rounded-md overflow-hidden">
                  <div className="px-3 py-1.5 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between text-[11px] font-medium text-emerald-900">
                    <span>Ready to Send on WhatsApp ({waLinks.length})</span>
                    <span className="font-mono text-[10px]">
                      {openedWaPhones.size}/{waLinks.length} opened
                    </span>
                  </div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-emerald-100">
                    {waLinks.map((link) => {
                      const isOpened = openedWaPhones.has(link.phone);
                      return (
                        <div
                          key={`${link.phone}-${link.name}`}
                          className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">
                              {link.name}{' '}
                              <span className="font-mono text-slate-500 font-normal">
                                ({link.phone})
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {link.message}
                            </div>
                          </div>
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              setOpenedWaPhones((prev) => new Set(prev).add(link.phone))
                            }
                            className={`h-6 px-2.5 rounded text-[11px] font-medium inline-flex items-center gap-1 shrink-0 ${
                              isOpened
                                ? 'bg-slate-200 text-slate-700'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            }`}
                          >
                            {isOpened ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>Opened</span>
                              </>
                            ) : (
                              <>
                                <ExternalLink className="w-3 h-3" />
                                <span>Open WhatsApp</span>
                              </>
                            )}
                          </a>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {smsCampaigns.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-medium text-slate-500 mb-1">
                    Recent Campaigns
                  </div>
                  <div className="max-h-24 overflow-y-auto divide-y divide-slate-100 text-[11px]">
                    {smsCampaigns.slice(0, 5).map((c) => {
                      const isWa = c.channel === 'whatsapp';
                      return (
                        <div key={c.id} className="py-1 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`px-1 py-0.2 rounded text-[9px] font-mono uppercase shrink-0 ${
                                isWa
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-blue-100 text-blue-800'
                              }`}
                            >
                              {isWa ? 'WA' : 'SMS'}
                            </span>
                            <span className="font-medium text-slate-800 truncate">{c.title}</span>
                          </div>
                          <span className="font-mono text-slate-500 shrink-0">
                            {c.deliveredCount}/{c.recipientCount} · {c.status}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPromoOpen(false)}
                  className="h-8 px-3 border border-slate-200 bg-white rounded-lg font-medium cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={promoBusy || promoRecipients.length === 0}
                  className={`h-8 px-4 disabled:opacity-50 text-white rounded-lg font-medium cursor-pointer ${
                    promoChannel === 'whatsapp'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {promoBusy
                    ? 'Processing...'
                    : promoChannel === 'whatsapp' && waProvider === 'wa_link'
                      ? `Prepare ${promoRecipients.length} WhatsApp ${promoRecipients.length === 1 ? 'Link' : 'Links'}`
                      : `Send ${promoChannel === 'whatsapp' ? 'WhatsApp' : 'SMS'} to ${promoRecipients.length}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
