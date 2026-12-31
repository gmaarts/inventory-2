import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ShoppingCart,
  BarChart3,
  Boxes,
  Wrench,
  Users,
  ReceiptText,
  Settings,
  LogOut,
  RefreshCw,
  FileText,
  Pencil,
  LayoutGrid,
  X,
  Monitor,
  Smartphone,
} from 'lucide-react';
import { DisplayPrefsProvider, useDisplayPrefs } from './contexts/DisplayPrefsContext';
import {
  auth,
  authFetch,
  getSessionToken,
  logOut,
  setSessionToken,
  updateFirebaseDisplayName,
} from './lib/firebase';
import type {
  AnalyticsSummary,
  BusinessDocument,
  CartLine,
  CatalogItem,
  Customer,
  DocType,
  HeldCart,
  MpesaConfigUpdatePayload,
  MpesaPublicConfig,
  MpesaTransaction,
  OpenShiftSummary,
  RegisterShift,
  Sale,
  ServiceTicket,
  SmsCampaign,
  SmtpConfigUpdatePayload,
  SmtpPublicConfig,
  StoreSettings,
  TabKey,
  UserProfile,
} from './types';
import { DEFAULT_SETTINGS, formatMoney } from './utils/format';
import { AuthGate } from './components/AuthGate';
import { PosView } from './components/PosView';
import { AnalyticsView } from './components/AnalyticsView';
import { InventoryView, type CatalogItemPayload } from './components/InventoryView';
import { ServiceView } from './components/ServiceView';
import { CustomersView } from './components/CustomersView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { DocumentsView } from './components/DocumentsView';
import {
  PrintableDocumentModal,
  type PrintablePayload,
} from './components/PrintableDocumentModal';
import { BarcodeLabelModal } from './components/BarcodeLabelModal';
import { parseBarcodeSettings } from './lib/barcode';
import { UserProfileModal } from './components/UserProfileModal';

// Ordered logically by front-counter operational workflow
const NAV_ITEMS: Array<{
  key: TabKey;
  label: string;
  shortLabel: string;
  icon: typeof ShoppingCart;
}> = [
  { key: 'pos', label: 'POS Checkout', shortLabel: 'POS', icon: ShoppingCart },
  { key: 'documents', label: 'Invoices & Docs', shortLabel: 'Docs', icon: FileText },
  { key: 'service', label: 'Service Desk', shortLabel: 'Repairs', icon: Wrench },
  { key: 'inventory', label: 'Inventory', shortLabel: 'Stock', icon: Boxes },
  { key: 'customers', label: 'Customers', shortLabel: 'Clients', icon: Users },
  { key: 'analytics', label: 'Analytics', shortLabel: 'Stats', icon: BarChart3 },
  { key: 'reports', label: 'Sales Reports', shortLabel: 'Reports', icon: ReceiptText },
  { key: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

export default function App() {
  return (
    <DisplayPrefsProvider>
      <AppShell />
    </DisplayPrefsProvider>
  );
}

function AppShell() {
  const { prefs, isDesktopView, updatePrefs } = useDisplayPrefs();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [activeTab, setActiveTab] = useState<TabKey>('pos');
  const [rangeDays, setRangeDays] = useState<1 | 7 | 30 | 90>(7);

  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [tickets, setTickets] = useState<ServiceTicket[]>([]);
  const [documents, setDocuments] = useState<BusinessDocument[]>([]);
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>([]);
  const [shifts, setShifts] = useState<RegisterShift[]>([]);
  const [openShiftSummary, setOpenShiftSummary] = useState<OpenShiftSummary>({
    cashSalesCents: 0,
    nonCashSalesCents: 0,
    txCount: 0,
  });
  const [mpesaConfig, setMpesaConfig] = useState<MpesaPublicConfig | null>(null);
  const [smtpConfig, setSmtpConfig] = useState<SmtpPublicConfig | null>(null);
  const [mpesaTransactions, setMpesaTransactions] = useState<MpesaTransaction[]>([]);
  const [unmatchedC2B, setUnmatchedC2B] = useState<MpesaTransaction[]>([]);
  const [smsCampaigns, setSmsCampaigns] = useState<SmsCampaign[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [passwordAuthed, setPasswordAuthed] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [printablePayload, setPrintablePayload] = useState<PrintablePayload | null>(null);
  const [labelPrintItems, setLabelPrintItems] = useState<CatalogItem[] | null>(null);
  const [pendingBarcodeToCreate, setPendingBarcodeToCreate] = useState<string | null>(null);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [cart, setCart] = useState<CartLine[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [activeTicketId, setActiveTicketId] = useState<number | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [portraitBypass, setPortraitBypass] = useState(false);
  const [isPortraitPhone, setIsPortraitPhone] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < window.innerHeight && window.innerWidth < 768 : false,
  );

  useEffect(() => {
    const checkOrientation = () => {
      const portraitNarrow = window.innerWidth < window.innerHeight && window.innerWidth < 768;
      setIsPortraitPhone(portraitNarrow);
      if (!portraitNarrow) setPortraitBypass(false);
    };
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', checkOrientation);
    return () => {
      window.removeEventListener('resize', checkOrientation);
      window.removeEventListener('orientationchange', checkOrientation);
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Keyboard shortcuts: Alt+1..8 switch workspace tabs quickly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      const digit = Number(e.key);
      if (digit >= 1 && digit <= NAV_ITEMS.length) {
        e.preventDefault();
        setActiveTab(NAV_ITEMS[digit - 1].key);
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadWorkspace = useCallback(
    async (days = rangeDays) => {
      if (!auth.currentUser && !getSessionToken()) return;
      setLoadingWorkspace(true);
      setLoadError('');
      try {
        const res = await authFetch(`/api/workspace?days=${days}`);
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || 'Failed to load store data.');
        }
        const data = await res.json();
        setCatalog(data.catalog ?? []);
        setCustomers(data.customers ?? []);
        setSales(data.sales ?? []);
        setTickets(data.tickets ?? []);
        setDocuments(data.documents ?? []);
        setHeldCarts(data.heldCarts ?? []);
        setShifts(data.shifts ?? []);
        setOpenShiftSummary(
          data.openShiftSummary ?? { cashSalesCents: 0, nonCashSalesCents: 0, txCount: 0 },
        );
        setMpesaConfig(data.mpesaConfig ?? null);
        setSmtpConfig(data.smtpConfig ?? null);
        setMpesaTransactions(data.mpesaTransactions ?? []);
        setUnmatchedC2B(data.unmatchedC2B ?? []);
        setSmsCampaigns(data.smsCampaigns ?? []);
        setAnalytics(data.analytics ?? null);
        if (data.user) setUserProfile(data.user);
        if (data.settings) setSettings(data.settings);
      } catch (err) {
        console.error('Workspace fetch error:', err);
        setLoadError(err instanceof Error ? err.message : 'Unable to load store data.');
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [rangeDays],
  );

  const isAuthenticated = Boolean(user || (passwordAuthed && getSessionToken()));

  useEffect(() => {
    if (isAuthenticated) {
      loadWorkspace(rangeDays);
    }
  }, [isAuthenticated, rangeDays, loadWorkspace]);

  const handleRangeChange = async (days: 1 | 7 | 30 | 90) => {
    setRangeDays(days);
    try {
      const res = await authFetch(`/api/analytics?days=${days}`);
      if (res.ok) {
        const data = await res.json();
        setAnalytics(data.analytics);
      }
    } catch (err) {
      console.error('Analytics range update failed:', err);
    }
  };

  const handleSaveSettings = async (payload: Partial<StoreSettings>) => {
    const res = await authFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save settings.');
    setSettings(data.settings);
  };

  const handlePasswordAuthSuccess = (token: string, profile: UserProfile) => {
    setSessionToken(token);
    setUserProfile(profile);
    setPasswordAuthed(true);
  };

  const handleSignOut = async () => {
    setProfileModalOpen(false);
    setPasswordAuthed(false);
    setUserProfile(null);
    setSmtpConfig(null);
    setMpesaConfig(null);
    setCart([]);
    setSelectedCustomerId(null);
    setActiveTicketId(null);
    setLoadError('');
    await logOut();
  };

  const handleSaveProfile = async (payload: {
    name: string;
    roleTitle: string;
    phone: string;
    avatarUrl: string;
  }) => {
    const res = await authFetch('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save profile.');
    setUserProfile(data.user);
    await updateFirebaseDisplayName(payload.name).catch(() => undefined);
  };

  const handleUpdatePassword = async (payload: {
    currentPassword: string;
    newPassword: string;
  }) => {
    const res = await authFetch('/api/profile/password', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update password.');
    if (data.token) {
      setSessionToken(data.token as string);
    }
    if (data.user) {
      setUserProfile(data.user as UserProfile);
    }
    return (data.message as string) || 'Password updated successfully.';
  };

  const handleSaveMpesaConfig = async (payload: MpesaConfigUpdatePayload) => {
    const res = await authFetch('/api/mpesa/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save M-Pesa configuration.');
    setMpesaConfig(data.mpesaConfig);
  };

  const handleSaveSmtpConfig = async (payload: SmtpConfigUpdatePayload) => {
    const res = await authFetch('/api/smtp/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save SMTP configuration.');
    setSmtpConfig(data.smtpConfig);
  };

  const handleTestSmtp = async (toEmail: string) => {
    const res = await authFetch('/api/smtp/test', {
      method: 'POST',
      body: JSON.stringify({ toEmail }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'SMTP test email failed.');
    return (data.message as string) || 'Test email sent.';
  };

  const handleTestSmsOtp = async (phone: string) => {
    const res = await authFetch('/api/sms/test-otp', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'SMS OTP test failed.');
    return (data.message as string) || 'Test OTP SMS sent.';
  };

  const handleTestDaraja = async (environment: 'sandbox' | 'production') => {
    const res = await authFetch('/api/mpesa/test-connection', {
      method: 'POST',
      body: JSON.stringify({ environment }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Daraja test failed.');
    return data.message as string;
  };

  const handleRegisterC2B = async () => {
    const res = await authFetch('/api/mpesa/register-c2b', {
      method: 'POST',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'C2B registration failed.');
    return data.message as string;
  };

  const handleInitiateStkPush = async (payload: {
    phoneNumber: string;
    amountCents: number;
    accountRef: string;
    customerName?: string;
    customerId?: number | null;
  }) => {
    const res = await authFetch('/api/mpesa/stk-push', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to initiate M-Pesa STK Push.');
    if (data.customer) {
      const cust = data.customer as Customer;
      setCustomers((prev) => {
        const idx = prev.findIndex((c) => c.id === cust.id);
        const next = idx >= 0 ? prev.map((c) => (c.id === cust.id ? cust : c)) : [...prev, cust];
        return next.sort((a, b) => a.name.localeCompare(b.name));
      });
    }
    return data.transaction as MpesaTransaction;
  };

  const handlePollStkStatus = async (txId: number) => {
    const res = await authFetch(`/api/mpesa/stk-status/${txId}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to check STK status.');
    return data.transaction as MpesaTransaction;
  };

  const handleRefreshUnmatchedC2B = async () => {
    const res = await authFetch('/api/mpesa/unmatched-c2b');
    const data = await res.json();
    if (res.ok) {
      setUnmatchedC2B(data.unmatchedC2B ?? []);
    }
  };

  const handleSimulateDemoC2B = async (payload: {
    phoneNumber: string;
    amountCents: number;
  }) => {
    const res = await authFetch('/api/mpesa/demo-c2b', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to simulate C2B payment.');
    await handleRefreshUnmatchedC2B();
  };

  const handleReverseMpesa = async (payload: {
    mpesaReceiptNo: string;
    amountCents: number;
    remarks: string;
    saleId: number;
    voidSaleAlso: boolean;
  }) => {
    const res = await authFetch('/api/mpesa/reverse', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'M-Pesa reversal failed.');
    await loadWorkspace(rangeDays);
    return data.message as string;
  };

  const handleSendSmsCampaign = async (payload: {
    title: string;
    message: string;
    recipients: Array<{ name?: string; phone: string; company?: string }>;
    personalize?: boolean;
  }) => {
    const res = await authFetch('/api/mpesa/sms/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'SMS broadcast failed.');
    await loadWorkspace(rangeDays);
    return {
      campaign: data.campaign as SmsCampaign,
      demo: Boolean(data.demo),
      samplePreview: data.samplePreview as string | undefined,
    };
  };

  const handleSendWhatsappCampaign = async (payload: {
    title: string;
    message: string;
    recipients: Array<{ name?: string; phone: string; company?: string }>;
    personalize?: boolean;
  }) => {
    const res = await authFetch('/api/whatsapp/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'WhatsApp broadcast failed.');
    await loadWorkspace(rangeDays);
    return {
      campaign: data.campaign as SmsCampaign,
      mode: data.mode as string | undefined,
      demo: Boolean(data.demo),
      waLinks: (data.waLinks ?? []) as Array<{
        name: string;
        phone: string;
        message: string;
        url: string;
      }>,
      errors: (data.errors ?? []) as string[],
    };
  };

  const handleTestWhatsapp = async (phone: string) => {
    const res = await authFetch('/api/whatsapp/test', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'WhatsApp test failed.');
    return { message: data.message as string, url: data.url as string | undefined };
  };

  const handleAddCatalogItem = (item: CatalogItem) => {
    const key = `cat-${item.id}`;
    setCart((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        if (!settings.allowNegativeStock && item.itemType === 'product' && existing.qty >= item.stockQty) {
          return prev;
        }
        return prev.map((l) => (l.key === key ? { ...l, qty: l.qty + 1 } : l));
      }
      if (!settings.allowNegativeStock && item.itemType === 'product' && item.stockQty <= 0) {
        return prev;
      }
      return [
        ...prev,
        {
          key,
          catalogItemId: item.id,
          name: item.name,
          sku: item.sku,
          category: item.category,
          itemType: item.itemType === 'service' ? 'service' : 'product',
          unitPriceCents: item.priceCents,
          unitCostCents: item.unitCostCents,
          maxStock: item.stockQty,
          qty: 1,
          serialNo: '',
          warrantyDays:
            item.itemType === 'product'
              ? item.warrantyDays ?? settings.defaultWarrantyDays
              : 0,
        },
      ];
    });
  };

  const handleUpdateQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((l) => {
          if (l.key !== key) return l;
          const nextQty = l.qty + delta;
          if (nextQty <= 0) return null;
          if (!settings.allowNegativeStock && l.itemType === 'product' && nextQty > l.maxStock) {
            return l;
          }
          return { ...l, qty: nextQty };
        })
        .filter((l): l is CartLine => l !== null),
    );
  };

  const handleUpdateLineMeta = (
    key: string,
    patch: Partial<Pick<CartLine, 'serialNo' | 'warrantyDays'>>,
  ) => {
    setCart((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const handleRemoveLine = (key: string) => {
    setCart((prev) => prev.filter((l) => l.key !== key));
  };

  const handleClearCart = () => {
    setCart([]);
    setActiveTicketId(null);
  };

  const handleHoldCart = async (label: string) => {
    if (cart.length === 0) return;
    const customer = customers.find((c) => c.id === selectedCustomerId);
    const res = await authFetch('/api/held-carts', {
      method: 'POST',
      body: JSON.stringify({
        label,
        customerId: selectedCustomerId,
        customerName: customer?.name ?? 'Walk-in Customer',
        linesJson: JSON.stringify(cart),
        notes: activeTicketId ? `Ticket #${activeTicketId}` : '',
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to park cart.');
    setCart([]);
    setActiveTicketId(null);
    await loadWorkspace(rangeDays);
  };

  const handleRecallHeldCart = async (held: HeldCart) => {
    let lines: CartLine[] = [];
    try {
      lines = JSON.parse(held.linesJson) as CartLine[];
    } catch {
      lines = [];
    }
    setCart(lines);
    setSelectedCustomerId(held.customerId ?? null);
    const ticketLine = lines.find((l) => l.ticketId);
    setActiveTicketId(ticketLine?.ticketId ?? null);
    await authFetch(`/api/held-carts/${held.id}`, { method: 'DELETE' });
    await loadWorkspace(rangeDays);
  };

  const handleDeleteHeldCart = async (id: number) => {
    const res = await authFetch(`/api/held-carts/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await loadWorkspace(rangeDays);
    }
  };

  const handleOpenShift = async (payload: { openingFloatCents: number; notes: string }) => {
    const res = await authFetch('/api/shifts/open', {
      method: 'POST',
      body: JSON.stringify({
        openedBy: userProfile?.name || user?.displayName || 'Counter Staff',
        ...payload,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to open register shift.');
    await loadWorkspace(rangeDays);
  };

  const handleCloseShift = async (
    shiftId: number,
    payload: { countedCashCents: number; notes: string },
  ) => {
    const res = await authFetch(`/api/shifts/${shiftId}/close`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to close register shift.');
    await loadWorkspace(rangeDays);
    return data.shift as RegisterShift;
  };

  const handleBillTicketAtPos = (ticket: ServiceTicket) => {
    const totalFee = ticket.finalCents > 0 ? ticket.finalCents : ticket.estimatedCents;
    const balanceDue = Math.max(0, totalFee - (ticket.depositCents ?? 0));
    const key = `ticket-${ticket.id}`;
    setCart((prev) => {
      if (prev.some((l) => l.key === key)) return prev;
      return [
        ...prev,
        {
          key,
          ticketId: ticket.id,
          name: `Repair ${ticket.ticketNo}: ${ticket.deviceModel}${
            ticket.depositCents > 0 ? ' (Bal. Due)' : ''
          }`,
          sku: ticket.ticketNo,
          category: 'Services',
          itemType: 'service',
          unitPriceCents: balanceDue,
          unitCostCents: 0,
          maxStock: 99,
          qty: 1,
          serialNo: ticket.serialNo,
          warrantyDays: 30,
        },
      ];
    });
    if (ticket.customerId) {
      setSelectedCustomerId(ticket.customerId);
    }
    setActiveTicketId(ticket.id);
    setActiveTab('pos');
  };

  const handleAddCustomer = async (payload: {
    name: string;
    phone: string;
    email: string;
    company: string;
    notes?: string;
  }) => {
    const res = await authFetch('/api/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save customer.');
    const cust = data.customer as Customer;
    setCustomers((prev) => {
      const exists = prev.some((c) => c.id === cust.id);
      const next = exists ? prev.map((c) => (c.id === cust.id ? cust : c)) : [...prev, cust];
      return next.sort((a, b) => a.name.localeCompare(b.name));
    });
    return cust;
  };

  const handleUpdateCustomer = async (
    id: number,
    payload: Partial<{
      name: string;
      phone: string;
      email: string;
      company: string;
      notes: string;
    }>,
  ) => {
    const res = await authFetch(`/api/customers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update customer.');
    await loadWorkspace(rangeDays);
  };

  const handleCheckout = async (payload: {
    customerId: number | null;
    customerName: string;
    customerPhone?: string;
    paymentMethod: string;
    paymentReference: string;
    paymentSplits?: Array<{ method: string; amountCents: number }>;
    mpesaTransactionId?: number | null;
    discountCents: number;
    taxRatePercent: number;
    notes: string;
  }) => {
    const res = await authFetch('/api/sales', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        ticketId: activeTicketId,
        lines: cart.map((l) => ({
          catalogItemId: l.catalogItemId ?? null,
          customName: l.catalogItemId ? undefined : l.name,
          customPriceCents: l.catalogItemId ? undefined : l.unitPriceCents,
          serialNo: l.serialNo ?? '',
          warrantyDays: l.warrantyDays ?? 0,
          qty: l.qty,
        })),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Checkout failed.');
    setCart([]);
    setActiveTicketId(null);
    await loadWorkspace(rangeDays);
    return data.sale as Sale;
  };

  const handleVoidSale = async (saleId: number) => {
    const res = await authFetch(`/api/sales/${saleId}/void`, {
      method: 'POST',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to void receipt.');
    await loadWorkspace(rangeDays);
  };

  const handleCreateItem = async (payload: CatalogItemPayload) => {
    const res = await authFetch('/api/catalog', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to add item.');
    await loadWorkspace(rangeDays);
  };

  const handleUpdateItem = async (id: number, payload: Partial<CatalogItemPayload>) => {
    const res = await authFetch(`/api/catalog/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update item.');
    await loadWorkspace(rangeDays);
  };

  const handleBulkImportCatalog = async (
    items: Array<Partial<CatalogItemPayload> & { sku: string; name: string; priceCents: number }>,
  ) => {
    const res = await authFetch('/api/catalog/bulk', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to import catalog CSV.');
    await loadWorkspace(rangeDays);
    return {
      createdCount: Number(data.createdCount ?? 0),
      updatedCount: Number(data.updatedCount ?? 0),
      skippedCount: Number(data.skippedCount ?? 0),
    };
  };

  const handleArchiveItem = async (id: number) => {
    const res = await authFetch(`/api/catalog/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await loadWorkspace(rangeDays);
    }
  };

  const handleCreateTicket = async (payload: {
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
  }) => {
    const res = await authFetch('/api/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create ticket.');
    await loadWorkspace(rangeDays);
  };

  const handleUpdateTicket = async (
    id: number,
    payload: Partial<{
      status: string;
      technician: string;
      priority: string;
      finalCents: number;
      depositCents: number;
      issueSummary: string;
    }>,
  ) => {
    const res = await authFetch(`/api/tickets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      await loadWorkspace(rangeDays);
    }
  };

  const handleAddPartToTicket = async (
    ticketId: number,
    catalogItemId: number,
    qty: number,
  ) => {
    const res = await authFetch(`/api/tickets/${ticketId}/parts`, {
      method: 'POST',
      body: JSON.stringify({ catalogItemId, qty }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to attach part.');
    await loadWorkspace(rangeDays);
  };

  // --- Quotations, Tax Invoices, Delivery Notes & Credit Notes ---

  const handleCreateDocument = async (payload: {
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
  }) => {
    const res = await authFetch('/api/documents', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create document.');
    await loadWorkspace(rangeDays);
    return data.document as BusinessDocument;
  };

  const handleSaveQuoteFromPos = async (payload: {
    customerId: number | null;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    customerCompany: string;
    discountCents: number;
    taxRatePercent: number;
    notes: string;
    items: Array<{
      catalogItemId: number | null;
      itemName: string;
      sku: string;
      qty: number;
      unitPriceCents: number;
      serialNo: string;
      warrantyDays: number;
    }>;
  }) => {
    return handleCreateDocument({
      docType: 'quotation',
      customerId: payload.customerId,
      customerName: payload.customerName,
      customerPhone: payload.customerPhone,
      customerEmail: payload.customerEmail,
      customerCompany: payload.customerCompany,
      discountCents: payload.discountCents,
      taxRatePercent: payload.taxRatePercent,
      notes: payload.notes,
      terms: 'Valid for 14 days from issue date.',
      items: payload.items,
    });
  };

  const handleUpdateDocument = async (id: number, payload: Record<string, unknown>) => {
    const res = await authFetch(`/api/documents/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update document.');
    await loadWorkspace(rangeDays);
    return data.document as BusinessDocument;
  };

  const handleRecordDocumentPayment = async (
    id: number,
    payload: { amountCents: number; paymentMethod: string; paymentReference?: string },
  ) => {
    const res = await authFetch(`/api/documents/${id}/pay`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to record payment.');
    await loadWorkspace(rangeDays);
    return data.document as BusinessDocument;
  };

  const handleConvertQuoteToInvoice = async (quoteId: number) => {
    const res = await authFetch(`/api/documents/${quoteId}/convert`, {
      method: 'POST',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to convert quotation to invoice.');
    await loadWorkspace(rangeDays);
    return data.document as BusinessDocument;
  };

  const handleGenerateDeliveryNoteFromDoc = async (documentId: number) => {
    const res = await authFetch('/api/documents/delivery-note', {
      method: 'POST',
      body: JSON.stringify({ documentId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create delivery note.');
    await loadWorkspace(rangeDays);
    return data.document as BusinessDocument;
  };

  const handleGenerateDeliveryNoteFromSale = async (saleId: number) => {
    const res = await authFetch('/api/documents/delivery-note', {
      method: 'POST',
      body: JSON.stringify({ saleId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create delivery note.');
    await loadWorkspace(rangeDays);
    return data.document as BusinessDocument;
  };

  const handleGenerateCreditNoteFromDoc = async (documentId: number, reason: string) => {
    const res = await authFetch('/api/documents/credit-note', {
      method: 'POST',
      body: JSON.stringify({ documentId, reason }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to issue credit note.');
    await loadWorkspace(rangeDays);
    return data.document as BusinessDocument;
  };

  const handleGenerateCreditNoteFromSale = async (saleId: number, reason: string) => {
    const res = await authFetch('/api/documents/credit-note', {
      method: 'POST',
      body: JSON.stringify({ saleId, reason }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to issue credit note.');
    await loadWorkspace(rangeDays);
    return data.document as BusinessDocument;
  };

  const handleDeleteDocument = async (id: number) => {
    const res = await authFetch(`/api/documents/${id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to delete document.');
    await loadWorkspace(rangeDays);
  };

  const handleLoadQuoteToPos = (doc: BusinessDocument) => {
    const nextLines: CartLine[] = doc.items.map((item, idx) => {
      const cat = item.catalogItemId
        ? catalog.find((c) => c.id === item.catalogItemId)
        : undefined;
      return {
        key: cat ? `cat-${cat.id}` : `quote-${doc.id}-${item.id}-${idx}`,
        catalogItemId: item.catalogItemId ?? undefined,
        name: item.itemName,
        sku: item.sku || doc.docNo,
        category: cat?.category ?? 'Services',
        itemType: cat?.itemType === 'product' ? 'product' : 'service',
        unitPriceCents: item.unitPriceCents,
        unitCostCents: cat?.unitCostCents ?? 0,
        maxStock: cat?.stockQty ?? 99,
        qty: Math.max(1, item.qty),
        serialNo: item.serialNo || '',
        warrantyDays: item.warrantyDays ?? 0,
      };
    });
    setCart(nextLines);
    if (doc.customerId) {
      setSelectedCustomerId(doc.customerId);
    }
    setActiveTicketId(null);
    setActiveTab('pos');
  };

  if (!authReady) {
    return (
      <div className="h-screen bg-slate-50 flex items-center justify-center text-xs text-slate-500">
        Loading register...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AuthGate onPasswordAuthSuccess={handlePasswordAuthSuccess} />;
  }

  const activeNav = NAV_ITEMS.find((n) => n.key === activeTab)!;
  const cartItemCount = cart.reduce((sum, l) => sum + l.qty, 0);
  const mobilePrimaryKeys: TabKey[] = ['pos', 'inventory', 'service', 'documents', 'customers'];
  const mobilePrimaryNav = mobilePrimaryKeys.map((k) => NAV_ITEMS.find((n) => n.key === k)!);
  const mobileMoreNav = NAV_ITEMS.filter((n) => !mobilePrimaryKeys.includes(n.key));
  const isMoreTabActive = mobileMoreNav.some((n) => n.key === activeTab);

  return (
    <>
    <div
      className={`h-[100dvh] w-full bg-slate-100 print:hidden ${
        isDesktopView ? 'overflow-x-auto overflow-y-hidden' : 'overflow-hidden'
      }`}
    >
      <div
        className={`h-full flex ${
          isDesktopView ? 'min-w-[820px] lg:min-w-0 w-full' : 'w-full'
        }`}
      >
      {/* Slim Left Sidebar (always visible in Desktop View; md+ in Auto-Adjust) */}
      <aside
        className={`shrink-0 bg-slate-900 text-slate-300 flex-col justify-between border-r border-slate-800 ${
          isDesktopView ? 'flex w-36 xl:w-42' : 'hidden md:flex w-42'
        }`}
      >
        <div>
          <div className="h-10 px-2.5 border-b border-slate-800 flex items-center gap-2">
            {settings.logoUrl ? (
              <img
                src={settings.logoUrl}
                alt={settings.storeName}
                referrerPolicy="no-referrer"
                className="w-6 h-6 rounded object-contain bg-white p-0.5 shrink-0"
              />
            ) : (
              <div className="w-5 h-5 rounded bg-blue-600 text-white flex items-center justify-center font-display font-bold text-[11px] shrink-0">
                GM
              </div>
            )}
            <div className="min-w-0">
              <div className="font-display font-bold text-xs text-white truncate">
                {settings.storeName}
              </div>
              {settings.tagline && (
                <div className="text-[10px] text-slate-400 truncate">{settings.tagline}</div>
              )}
            </div>
          </div>

          <nav className="p-1.5 space-y-0.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              const badgeCount =
                item.key === 'inventory'
                  ? analytics?.lowStockCount ?? 0
                  : item.key === 'service'
                    ? analytics?.activeTicketCount ?? 0
                    : item.key === 'documents'
                      ? analytics?.unpaidInvoicesCount ?? 0
                      : item.key === 'pos'
                        ? heldCarts.length
                        : 0;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`w-full h-8 px-2.5 rounded-md text-xs font-medium flex items-center justify-between transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {badgeCount > 0 && (
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        active ? 'text-blue-100' : 'text-slate-400'
                      }`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-2 border-t border-slate-800">
          <button
            type="button"
            onClick={() => setProfileModalOpen(true)}
            title="Edit user profile"
            className="w-full flex items-center gap-2 px-1.5 py-1.5 rounded-md hover:bg-slate-800 transition-colors text-left group cursor-pointer"
          >
            <img
              src={
                userProfile?.avatarUrl ||
                user?.photoURL ||
                '/src/assets/images/avatar_store_staff_1797591365998.jpg'
              }
              alt={userProfile?.name || user?.displayName || 'Store Staff'}
              referrerPolicy="no-referrer"
              className="w-6 h-6 rounded-full object-cover border border-slate-700 shrink-0 bg-slate-800"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-medium text-white truncate">
                {userProfile?.name || user?.displayName || 'Manager'}
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                {userProfile?.roleTitle || settings.branchLocation}
              </div>
            </div>
            <Pencil className="w-3 h-3 text-slate-500 group-hover:text-slate-200 shrink-0 transition-colors" />
          </button>
          <button
            type="button"
            onClick={() => handleSignOut()}
            className="mt-1 w-full h-7 px-2 rounded text-[11px] text-slate-400 hover:text-white hover:bg-slate-800 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3 h-3" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Ultra-Compact Top Bar (36px mobile / 40px desktop) */}
        <header className="h-9 md:h-10 bg-white border-b border-slate-200 px-2.5 md:px-3 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0 text-xs whitespace-nowrap">
            {!isDesktopView && !prefs.showShortcuts && (
              <button
                type="button"
                onClick={() => setMoreMenuOpen(true)}
                aria-label="Open navigation menu"
                className="md:hidden h-7 w-7 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
            )}
            {settings.logoUrl ? (
              <img
                src={settings.logoUrl}
                alt={settings.storeName}
                referrerPolicy="no-referrer"
                className={`w-5 h-5 rounded object-contain border border-slate-200 p-0.5 shrink-0 bg-white ${
                  isDesktopView ? 'hidden' : 'md:hidden'
                }`}
              />
            ) : (
              <div
                className={`w-5 h-5 rounded bg-blue-600 text-white flex items-center justify-center font-display font-bold text-[10px] shrink-0 ${
                  isDesktopView ? 'hidden' : 'md:hidden'
                }`}
              >
                GM
              </div>
            )}
            <span className="font-display font-semibold text-slate-900 truncate">
              {activeNav.label}
            </span>
            <span className={`text-slate-300 ${isDesktopView ? 'inline' : 'hidden sm:inline'}`}>/</span>
            <span className={`text-slate-500 shrink-0 ${isDesktopView ? 'inline' : 'hidden sm:inline'}`}>
              {settings.currencyCode} · {settings.taxLabel} {settings.defaultTaxRate}%{' '}
              {settings.taxMode === 'inclusive' ? 'Incl.' : 'Excl.'}
            </span>
          </div>

          <div className="hidden lg:flex items-center gap-3 text-[11px] text-slate-600 font-mono tabular-nums whitespace-nowrap shrink-0">
            <span>
              {rangeDays}d Rev:{' '}
              <strong className="text-slate-900">
                {formatMoney(analytics?.totalRevenueCents ?? 0, settings)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Open Repairs:{' '}
              <strong className="text-slate-900">{analytics?.activeTicketCount ?? 0}</strong>
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              title="Edit user profile"
              aria-label="Edit user profile"
              className={`h-7 w-7 rounded-full overflow-hidden border border-slate-200 hover:border-slate-400 items-center justify-center cursor-pointer shrink-0 bg-slate-100 ${
                isDesktopView ? 'hidden' : 'flex md:hidden'
              }`}
            >
              <img
                src={
                  userProfile?.avatarUrl ||
                  user?.photoURL ||
                  '/src/assets/images/avatar_store_staff_1797591365998.jpg'
                }
                alt={userProfile?.name || user?.displayName || 'Store Staff'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </button>
            <button
              type="button"
              onClick={() => loadWorkspace(rangeDays)}
              disabled={loadingWorkspace}
              aria-label="Sync workspace"
              className="h-7 px-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${loadingWorkspace ? 'animate-spin' : ''}`} />
              <span className={isDesktopView ? 'inline' : 'hidden sm:inline'}>
                {loadingWorkspace ? 'Syncing' : 'Sync'}
              </span>
            </button>
          </div>
        </header>

        {loadError && (
          <div className="mx-1.5 sm:mx-2 mt-1.5 px-2.5 py-1 bg-red-50 border border-red-200 rounded-md text-[11px] text-red-700 flex items-center justify-between gap-2 shrink-0">
            <span className="truncate">{loadError}</span>
            <button
              type="button"
              onClick={() => loadWorkspace(rangeDays)}
              className="underline font-medium cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        <main className="flex-1 min-h-0 p-1.5 sm:p-2 overflow-hidden">
          {activeTab === 'pos' && (
            <PosView
              catalog={catalog}
              customers={customers}
              cart={cart}
              heldCarts={heldCarts}
              shifts={shifts}
              openShiftSummary={openShiftSummary}
              settings={settings}
              mpesaConfig={mpesaConfig}
              unmatchedC2B={unmatchedC2B}
              selectedCustomerId={selectedCustomerId}
              onSelectCustomer={setSelectedCustomerId}
              onAddCatalogItem={handleAddCatalogItem}
              onUpdateQty={handleUpdateQty}
              onUpdateLineMeta={handleUpdateLineMeta}
              onRemoveLine={handleRemoveLine}
              onClearCart={handleClearCart}
              onHoldCart={handleHoldCart}
              onRecallHeldCart={handleRecallHeldCart}
              onDeleteHeldCart={handleDeleteHeldCart}
              onOpenShift={handleOpenShift}
              onCloseShift={handleCloseShift}
              onAddCustomer={handleAddCustomer}
              onInitiateStkPush={handleInitiateStkPush}
              onPollStkStatus={handlePollStkStatus}
              onRefreshUnmatchedC2B={handleRefreshUnmatchedC2B}
              onSimulateDemoC2B={handleSimulateDemoC2B}
              onCheckout={handleCheckout}
              onSaveQuote={handleSaveQuoteFromPos}
              onGenerateDeliveryNoteFromSale={handleGenerateDeliveryNoteFromSale}
              onQuickAddByBarcode={(code) => {
                setPendingBarcodeToCreate(code);
                setActiveTab('inventory');
              }}
              onPrint={setPrintablePayload}
            />
          )}

          {activeTab === 'documents' && (
            <DocumentsView
              documents={documents}
              customers={customers}
              catalog={catalog}
              settings={settings}
              onCreateDocument={handleCreateDocument}
              onUpdateDocument={handleUpdateDocument}
              onRecordPayment={handleRecordDocumentPayment}
              onConvertToInvoice={handleConvertQuoteToInvoice}
              onGenerateDeliveryNote={handleGenerateDeliveryNoteFromDoc}
              onGenerateCreditNote={handleGenerateCreditNoteFromDoc}
              onLoadQuoteToPos={handleLoadQuoteToPos}
              onDeleteDocument={handleDeleteDocument}
              onPrint={setPrintablePayload}
            />
          )}

          {activeTab === 'service' && (
            <ServiceView
              tickets={tickets}
              customers={customers}
              catalog={catalog}
              settings={settings}
              onCreateTicket={handleCreateTicket}
              onUpdateTicket={handleUpdateTicket}
              onAddPartToTicket={handleAddPartToTicket}
              onBillTicketAtPos={handleBillTicketAtPos}
              onPrint={setPrintablePayload}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryView
              catalog={catalog}
              settings={settings}
              pendingBarcodeToCreate={pendingBarcodeToCreate}
              onClearPendingBarcode={() => setPendingBarcodeToCreate(null)}
              onCreateItem={handleCreateItem}
              onUpdateItem={handleUpdateItem}
              onBulkImport={handleBulkImportCatalog}
              onArchiveItem={handleArchiveItem}
              onPrintLabels={(items) => setLabelPrintItems(items)}
            />
          )}

          {activeTab === 'customers' && (
            <CustomersView
              customers={customers}
              sales={sales}
              tickets={tickets}
              settings={settings}
              mpesaConfig={mpesaConfig}
              smsCampaigns={smsCampaigns}
              onCreateCustomer={handleAddCustomer}
              onUpdateCustomer={handleUpdateCustomer}
              onSendSmsCampaign={handleSendSmsCampaign}
              onSendWhatsappCampaign={handleSendWhatsappCampaign}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsView
              analytics={analytics}
              tickets={tickets}
              settings={settings}
              rangeDays={rangeDays}
              onRangeChange={handleRangeChange}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              sales={sales}
              shifts={shifts}
              catalog={catalog}
              mpesaTransactions={mpesaTransactions}
              documents={documents}
              settings={settings}
              mpesaConfig={mpesaConfig}
              onVoidSale={handleVoidSale}
              onReverseMpesa={handleReverseMpesa}
              onGenerateDeliveryNoteFromSale={handleGenerateDeliveryNoteFromSale}
              onGenerateCreditNoteFromSale={handleGenerateCreditNoteFromSale}
              onPrint={setPrintablePayload}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={settings}
              mpesaConfig={mpesaConfig}
              smtpConfig={smtpConfig}
              userEmail={userProfile?.email || user?.email || ''}
              userPhone={userProfile?.phone || ''}
              onSaveSettings={handleSaveSettings}
              onSaveMpesaConfig={handleSaveMpesaConfig}
              onSaveSmtpConfig={handleSaveSmtpConfig}
              onTestSmtp={handleTestSmtp}
              onTestSmsOtp={handleTestSmsOtp}
              onTestWhatsapp={handleTestWhatsapp}
              onTestDaraja={handleTestDaraja}
              onRegisterC2B={handleRegisterC2B}
            />
          )}
        </main>

        {/* Mobile Bottom Shortcuts Dock (Auto-Adjust mode only, controlled by showShortcuts) */}
        {!isDesktopView && prefs.showShortcuts && (
        <nav
          aria-label="Quick navigation shortcuts"
          className="md:hidden bg-white border-t border-slate-200 pb-safe shrink-0 z-30"
        >
          <div className="grid grid-cols-6 h-12 items-stretch">
            {mobilePrimaryNav.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              const count =
                item.key === 'pos'
                  ? cartItemCount
                  : item.key === 'inventory'
                    ? analytics?.lowStockCount ?? 0
                    : item.key === 'service'
                      ? analytics?.activeTicketCount ?? 0
                      : item.key === 'documents'
                        ? analytics?.unpaidInvoicesCount ?? 0
                        : 0;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.key);
                    setMoreMenuOpen(false);
                  }}
                  className={`relative flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                    active ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <span className="relative inline-flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                    {count > 0 && (
                      <span
                        className={`absolute -top-1.5 -right-2.5 min-w-[14px] h-[14px] px-0.5 rounded-full text-[9px] font-mono font-semibold leading-[14px] text-center tabular-nums ${
                          item.key === 'pos'
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-800 text-white'
                        }`}
                      >
                        {count > 99 ? '99+' : count}
                      </span>
                    )}
                  </span>
                  <span className={`text-[10px] leading-none truncate max-w-full ${active ? 'font-semibold' : 'font-medium'}`}>
                    {item.shortLabel}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                moreMenuOpen || isMoreTabActive ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
              <span className={`text-[10px] leading-none ${moreMenuOpen || isMoreTabActive ? 'font-semibold' : 'font-medium'}`}>
                More
              </span>
            </button>
          </div>
        </nav>
        )}

        {/* Desktop Compact Bottom Shortcut Rail (28px, controlled by showShortcuts) */}
        {prefs.showShortcuts && (
        <footer
          aria-label="Bottom shortcuts"
          className={`h-7 bg-white border-t border-slate-200 px-2.5 items-center justify-between gap-2 text-[11px] shrink-0 ${
            isDesktopView ? 'flex' : 'hidden md:flex'
          }`}
        >
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {NAV_ITEMS.map((item, idx) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  title={`${item.label} (Alt+${idx + 1})`}
                  className={`h-5 px-1.5 rounded inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-slate-900 text-white font-medium'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" />
                  <span>{item.shortLabel}</span>
                  <span className={`font-mono text-[9px] hidden xl:inline ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                    {idx + 1}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 text-[10px] font-mono text-slate-500 shrink-0 tabular-nums">
            {cartItemCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('pos')}
                className="text-blue-700 hover:underline font-medium cursor-pointer"
              >
                Cart: {cartItemCount}
              </button>
            )}
            {heldCarts.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('pos')}
                className="text-amber-700 hover:underline cursor-pointer"
              >
                Held: {heldCarts.length}
              </button>
            )}
            {(analytics?.lowStockCount ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('inventory')}
                className="text-rose-700 hover:underline cursor-pointer"
              >
                Low: {analytics?.lowStockCount}
              </button>
            )}
            <span className="hidden xl:inline text-slate-400">Alt+1–8</span>
          </div>
        </footer>
        )}
      </div>
      </div>
    </div>

    {/* Landscape Mode Prompt on Portrait Phones when Desktop View is active */}
    {isDesktopView && isPortraitPhone && !portraitBypass && (
      <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-5 print:hidden">
        <div className="w-full max-w-xs bg-white border border-slate-200 rounded-xl p-5 text-center shadow-xl space-y-3.5">
          <div className="mx-auto w-12 h-12 rounded-full bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center">
            <Smartphone className="w-6 h-6 rotate-90" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display font-bold text-base text-slate-900">
              Rotate to Landscape
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              This workspace keeps the full desktop layout. Turn your phone sideways for the best view, or switch to Auto-Adjust.
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              onClick={() => updatePrefs({ layoutMode: 'auto' })}
              className="h-9 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Auto-Adjust for Portrait</span>
            </button>
            <button
              type="button"
              onClick={() => setPortraitBypass(true)}
              className="h-9 px-3 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Continue in Desktop View</span>
            </button>
          </div>
          <p className="text-[10px] text-slate-400">
            Change anytime in Settings → Store Logo &amp; Display
          </p>
        </div>
      </div>
    )}

    {/* Mobile "More" Bottom Shortcut Drawer */}
    {moreMenuOpen && (
      <div
        className="fixed inset-0 bg-slate-950/40 z-50 md:hidden flex items-end"
        onClick={() => setMoreMenuOpen(false)}
      >
        <div
          className="w-full bg-white rounded-t-2xl border-t border-slate-200 p-3 pb-safe space-y-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-display font-semibold text-slate-900">
              All Shortcuts
            </span>
            <button
              type="button"
              onClick={() => setMoreMenuOpen(false)}
              aria-label="Close shortcuts"
              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.key);
                    setMoreMenuOpen(false);
                  }}
                  className={`py-2.5 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                    active
                      ? 'bg-blue-50 border-blue-300 text-blue-700'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-[10px] font-medium truncate max-w-full">
                    {item.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                setProfileModalOpen(true);
              }}
              className="h-9 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Profile</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                void loadWorkspace(rangeDays);
              }}
              className="h-9 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingWorkspace ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                void handleSignOut();
              }}
              className="h-9 rounded-lg border border-red-200 bg-red-50 text-[11px] font-medium text-red-700 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    )}
    <PrintableDocumentModal
      payload={printablePayload}
      settings={settings}
      onClose={() => setPrintablePayload(null)}
    />
    {labelPrintItems && labelPrintItems.length > 0 && (
      <BarcodeLabelModal
        items={labelPrintItems}
        settings={settings}
        barcodeSettings={parseBarcodeSettings(settings.barcodeSettingsJson)}
        onSaveDefaults={(nextBarcode) =>
          handleSaveSettings({ barcodeSettingsJson: JSON.stringify(nextBarcode) })
        }
        onClose={() => setLabelPrintItems(null)}
      />
    )}
    {profileModalOpen && (
      <UserProfileModal
        profile={userProfile}
        fallbackName={user?.displayName || 'Manager'}
        fallbackEmail={user?.email || ''}
        fallbackPhotoUrl={user?.photoURL || ''}
        branchLocation={settings.branchLocation}
        onClose={() => setProfileModalOpen(false)}
        onSave={handleSaveProfile}
        onUpdatePassword={handleUpdatePassword}
        onSignOut={handleSignOut}
      />
    )}
    </>
  );
}
