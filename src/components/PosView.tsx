import { useEffect, useMemo, useRef, useState } from 'react';
import { useDisplayPrefs } from '../contexts/DisplayPrefsContext';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  UserPlus,
  CheckCircle2,
  Printer,
  Monitor,
  Wrench,
  Package,
  X,
  PauseCircle,
  Clock,
  Tag,
  Smartphone,
  RefreshCw,
  FileText,
  Truck,
  ScanBarcode,
} from 'lucide-react';
import { feedbackOnScan, isMobileDevice, parseBarcodeSettings } from '../lib/barcode';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import type {
  BusinessDocument,
  CartLine,
  CatalogItem,
  Customer,
  HeldCart,
  MpesaPublicConfig,
  MpesaTransaction,
  OpenShiftSummary,
  RegisterShift,
  Sale,
  StoreSettings,
} from '../types';
import type { PrintablePayload } from './PrintableDocumentModal';
import {
  computeCheckoutTotals,
  formatDateTime,
  formatMoney,
  formatWarrantyExpiry,
  getPaymentMethods,
} from '../utils/format';

interface PosViewProps {
  catalog: CatalogItem[];
  customers: Customer[];
  cart: CartLine[];
  heldCarts: HeldCart[];
  shifts: RegisterShift[];
  openShiftSummary: OpenShiftSummary;
  settings: StoreSettings;
  mpesaConfig: MpesaPublicConfig | null;
  unmatchedC2B: MpesaTransaction[];
  selectedCustomerId: number | null;
  onSelectCustomer: (id: number | null) => void;
  onAddCatalogItem: (item: CatalogItem) => void;
  onUpdateQty: (key: string, delta: number) => void;
  onUpdateLineMeta: (key: string, patch: Partial<Pick<CartLine, 'serialNo' | 'warrantyDays'>>) => void;
  onRemoveLine: (key: string) => void;
  onClearCart: () => void;
  onHoldCart: (label: string) => Promise<void>;
  onRecallHeldCart: (held: HeldCart) => Promise<void>;
  onDeleteHeldCart: (id: number) => Promise<void>;
  onOpenShift: (payload: { openingFloatCents: number; notes: string }) => Promise<void>;
  onCloseShift: (shiftId: number, payload: { countedCashCents: number; notes: string }) => Promise<RegisterShift>;
  onAddCustomer: (payload: {
    name: string;
    phone: string;
    email: string;
    company: string;
  }) => Promise<Customer>;
  onInitiateStkPush: (payload: {
    phoneNumber: string;
    amountCents: number;
    accountRef: string;
    customerName?: string;
    customerId?: number | null;
  }) => Promise<MpesaTransaction>;
  onPollStkStatus: (txId: number) => Promise<MpesaTransaction>;
  onRefreshUnmatchedC2B: () => Promise<void>;
  onSimulateDemoC2B?: (payload: { phoneNumber: string; amountCents: number }) => Promise<void>;
  onCheckout: (payload: {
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
  }) => Promise<Sale>;
  onSaveQuote: (payload: {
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
  }) => Promise<BusinessDocument>;
  onGenerateDeliveryNoteFromSale: (saleId: number) => Promise<BusinessDocument>;
  onQuickAddByBarcode?: (barcode: string) => void;
  onPrint: (payload: PrintablePayload) => void;
}

const CATEGORIES = ['All', 'Computers', 'Printers', 'Accessories', 'Services'] as const;
const WARRANTY_OPTIONS = [
  { days: 0, label: 'No warranty' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 180, label: '6 months' },
  { days: 365, label: '1 year' },
];

export function PosView({
  catalog,
  customers,
  cart,
  heldCarts,
  shifts,
  openShiftSummary,
  settings,
  mpesaConfig,
  unmatchedC2B,
  selectedCustomerId,
  onSelectCustomer,
  onAddCatalogItem,
  onUpdateQty,
  onUpdateLineMeta,
  onRemoveLine,
  onClearCart,
  onHoldCart,
  onRecallHeldCart,
  onDeleteHeldCart,
  onOpenShift,
  onCloseShift,
  onAddCustomer,
  onInitiateStkPush,
  onPollStkStatus,
  onRefreshUnmatchedC2B,
  onSimulateDemoC2B,
  onCheckout,
  onSaveQuote,
  onGenerateDeliveryNoteFromSale,
  onQuickAddByBarcode,
  onPrint,
}: PosViewProps) {
  const paymentMethods = useMemo(() => getPaymentMethods(settings), [settings]);
  const openShift = useMemo(() => shifts.find((s) => s.status === 'open') ?? null, [shifts]);
  const barcodeSettings = useMemo(
    () => parseBarcodeSettings(settings.barcodeSettingsJson),
    [settings.barcodeSettingsJson],
  );
  const mobile = isMobileDevice();
  const { isDesktopView } = useDisplayPrefs();

  const [search, setSearch] = useState('');
  const [mobilePane, setMobilePane] = useState<'split' | 'products' | 'cart'>('split');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanBanner, setScanBanner] = useState<{
    type: 'ok' | 'missing';
    text: string;
    barcode?: string;
  } | null>(null);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [paymentMethod, setPaymentMethod] = useState<string>(paymentMethods[0] ?? 'M-Pesa');
  const [paymentReference, setPaymentReference] = useState('');
  const [splitMethod1, setSplitMethod1] = useState<string>(paymentMethods[0] ?? 'M-Pesa');
  const [splitMethod2, setSplitMethod2] = useState<string>(paymentMethods[1] ?? 'Cash');
  const [splitAmount1Input, setSplitAmount1Input] = useState('');

  // M-Pesa STK Push & Auto-Detection State
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [mpesaCustomerName, setMpesaCustomerName] = useState('');
  const [stkSending, setStkSending] = useState(false);
  const [activeStkTx, setActiveStkTx] = useState<MpesaTransaction | null>(null);
  const [linkedMpesaTxId, setLinkedMpesaTxId] = useState<number | null>(null);
  const [showC2BModal, setShowC2BModal] = useState(false);
  const [simulatingC2B, setSimulatingC2B] = useState(false);
  const autoCompletedTxRef = useRef<number | null>(null);

  const isSandboxDemo =
    !mpesaConfig ||
    (mpesaConfig.environment === 'sandbox' &&
      (!mpesaConfig.hasSandboxConsumerKey ||
        !mpesaConfig.hasSandboxConsumerSecret ||
        !mpesaConfig.hasSandboxPasskey));

  const [discountInput, setDiscountInput] = useState('0');
  const [taxRateInput, setTaxRateInput] = useState(String(settings.defaultTaxRate));
  const [cashTendered, setCashTendered] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [savingQuote, setSavingQuote] = useState(false);
  const [generatingDn, setGeneratingDn] = useState(false);
  const [error, setError] = useState('');
  const [completedSale, setCompletedSale] = useState<Sale | null>(null);
  const [lastSaleBanner, setLastSaleBanner] = useState<Sale | null>(null);
  const [expandedLineKey, setExpandedLineKey] = useState<string | null>(null);

  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustCompany, setNewCustCompany] = useState('');

  const [showHoldPrompt, setShowHoldPrompt] = useState(false);
  const [holdLabel, setHoldLabel] = useState('');
  const [showHeldModal, setShowHeldModal] = useState(false);

  const [showShiftModal, setShowShiftModal] = useState(false);
  const [openingFloatInput, setOpeningFloatInput] = useState('5000');
  const [countedCashInput, setCountedCashInput] = useState('');
  const [shiftNotes, setShiftNotes] = useState('');
  const [shiftBusy, setShiftBusy] = useState(false);
  const [shiftError, setShiftError] = useState('');
  const [lastZReport, setLastZReport] = useState<RegisterShift | null>(null);

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) ?? null;

  useEffect(() => {
    setTaxRateInput(String(settings.defaultTaxRate));
  }, [settings.defaultTaxRate]);

  useEffect(() => {
    if (selectedCustomer?.phone) {
      setMpesaPhone(selectedCustomer.phone);
    }
    if (selectedCustomer?.name) {
      setMpesaCustomerName(selectedCustomer.name);
    }
  }, [selectedCustomer]);

  useEffect(() => {
    if (paymentMethod !== 'Split' && !paymentMethods.includes(paymentMethod)) {
      setPaymentMethod(paymentMethods[0] ?? 'M-Pesa');
    }
    if (!paymentMethods.includes(splitMethod1)) {
      setSplitMethod1(paymentMethods[0] ?? 'M-Pesa');
    }
    if (!paymentMethods.includes(splitMethod2)) {
      setSplitMethod2(paymentMethods[1] ?? paymentMethods[0] ?? 'Cash');
    }
  }, [paymentMethods, paymentMethod, splitMethod1, splitMethod2]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        (item.barcode || '').toLowerCase().includes(q) ||
        (item.brand || '').toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [catalog, category, search]);

  const handleBarcodeLookup = (rawCode: string, fromCamera = false) => {
    const code = rawCode.trim();
    if (!code) return;
    const q = code.toLowerCase();
    const match = catalog.find(
      (i) => (i.barcode && i.barcode.toLowerCase() === q) || i.sku.toLowerCase() === q,
    );
    if (match) {
      if (!settings.allowNegativeStock && match.itemType === 'product' && match.stockQty <= 0) {
        setScanBanner({ type: 'missing', text: `${match.name} is out of stock.` });
        return;
      }
      if (!fromCamera) feedbackOnScan(barcodeSettings);
      onAddCatalogItem(match);
      setScanBanner({ type: 'ok', text: `Added ${match.name} to cart (${code})` });
      window.setTimeout(() => {
        setScanBanner((curr) => (curr?.text.includes(code) ? null : curr));
      }, 2800);
    } else {
      setScanBanner({
        type: 'missing',
        text: `No item matches barcode "${code}".`,
        barcode: code,
      });
    }
  };

  // Global USB/Bluetooth HID Barcode Scanner Wedge Listener
  useEffect(() => {
    if (!barcodeSettings.enabled || !barcodeSettings.scannerEnabled || scannerOpen) return;
    let buffer = '';
    let lastKeyAt = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      const now = Date.now();
      if (now - lastKeyAt > Math.max(80, barcodeSettings.scannerDebounceMs * 1.6)) {
        buffer = '';
      }
      lastKeyAt = now;
      if (e.key === 'Enter') {
        if (buffer.trim().length >= 3) {
          e.preventDefault();
          handleBarcodeLookup(buffer.trim(), false);
        }
        buffer = '';
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barcodeSettings.enabled, barcodeSettings.scannerEnabled, barcodeSettings.scannerDebounceMs, scannerOpen, catalog, settings.allowNegativeStock]);

  const subtotalCents = useMemo(
    () => cart.reduce((sum, l) => sum + l.unitPriceCents * l.qty, 0),
    [cart],
  );
  const rawDiscountCents = Math.max(0, Math.round((parseFloat(discountInput) || 0) * 100));
  const taxRate = Math.max(0, Math.min(30, parseFloat(taxRateInput) || 0));

  const { discountCents, taxCents, totalCents } = useMemo(
    () => computeCheckoutTotals(subtotalCents, rawDiscountCents, taxRate, settings.taxMode),
    [subtotalCents, rawDiscountCents, taxRate, settings.taxMode],
  );

  const cashTenderedCents = Math.round((parseFloat(cashTendered) || 0) * 100);
  const changeDueCents = Math.max(0, cashTenderedCents - totalCents);

  const split1Cents = Math.min(
    totalCents,
    Math.max(0, Math.round((parseFloat(splitAmount1Input) || 0) * 100)),
  );
  const split2Cents = Math.max(0, totalCents - split1Cents);

  const isMobileMoneyMethod = (method: string) => {
    const m = method.toLowerCase();
    return (
      m.includes('mpesa') ||
      m.includes('m-pesa') ||
      m.includes('mobile') ||
      m.includes('momo') ||
      m.includes('airtel')
    );
  };

  // Determine how much should be requested via M-Pesa STK Push
  const stkAmountCents = useMemo(() => {
    if (paymentMethod !== 'Split') return totalCents;
    if (isMobileMoneyMethod(splitMethod1)) return split1Cents;
    if (isMobileMoneyMethod(splitMethod2)) return split2Cents;
    return 0;
  }, [paymentMethod, totalCents, splitMethod1, splitMethod2, split1Cents, split2Cents]);

  const showStkControls =
    isMobileMoneyMethod(paymentMethod) ||
    (paymentMethod === 'Split' &&
      (isMobileMoneyMethod(splitMethod1) || isMobileMoneyMethod(splitMethod2)));

  // Auto-poll pending STK Push every 3 seconds
  useEffect(() => {
    if (!activeStkTx || activeStkTx.status !== 'pending') return;
    const timer = setInterval(async () => {
      try {
        const updated = await onPollStkStatus(activeStkTx.id);
        setActiveStkTx(updated);
      } catch {
        // retry on next poll interval
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [activeStkTx, onPollStkStatus]);

  // Auto-apply confirmed STK receipt & optionally auto-complete sale
  useEffect(() => {
    if (!activeStkTx || activeStkTx.status !== 'completed') return;
    if (activeStkTx.mpesaReceiptNo) {
      setPaymentReference(activeStkTx.mpesaReceiptNo);
    }
    setLinkedMpesaTxId(activeStkTx.id);

    if (
      mpesaConfig?.autoCompleteSale &&
      cart.length > 0 &&
      autoCompletedTxRef.current !== activeStkTx.id
    ) {
      autoCompletedTxRef.current = activeStkTx.id;
      handleCompleteCheckout(activeStkTx.mpesaReceiptNo, activeStkTx.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStkTx?.status, activeStkTx?.id]);

  const handleSendStkPush = async () => {
    if (cart.length === 0 || stkAmountCents < 100) return;
    if (!mpesaPhone.trim()) {
      setError('Enter the customer M-Pesa phone number to send an STK Push.');
      return;
    }
    setStkSending(true);
    setError('');
    try {
      const tx = await onInitiateStkPush({
        phoneNumber: mpesaPhone.trim(),
        amountCents: stkAmountCents,
        accountRef: (mpesaCustomerName.trim() || selectedCustomer?.name || 'GMAARTS').slice(0, 12),
        customerName: mpesaCustomerName.trim() || selectedCustomer?.name || '',
        customerId: selectedCustomer?.id ?? null,
      });
      setActiveStkTx(tx);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initiate M-Pesa STK Push.');
    } finally {
      setStkSending(false);
    }
  };

  const handleQuickCustomerSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim()) return;
    try {
      const created = await onAddCustomer({
        name: newCustName,
        phone: newCustPhone,
        email: '',
        company: newCustCompany,
      });
      onSelectCustomer(created.id);
      setNewCustName('');
      setNewCustPhone('');
      setNewCustCompany('');
      setShowNewCustomer(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create customer.');
    }
  };

  const handleParkCart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    try {
      await onHoldCart(holdLabel.trim() || selectedCustomer?.name || 'Counter Hold');
      setHoldLabel('');
      setShowHoldPrompt(false);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to park cart.');
    }
  };

  const handleSaveAsQuote = async () => {
    if (cart.length === 0) return;
    setSavingQuote(true);
    setError('');
    try {
      const quote = await onSaveQuote({
        customerId: selectedCustomerId,
        customerName: selectedCustomer?.name ?? 'Walk-in Customer',
        customerPhone: selectedCustomer?.phone ?? '',
        customerEmail: selectedCustomer?.email ?? '',
        customerCompany: selectedCustomer?.company ?? '',
        discountCents,
        taxRatePercent: taxRate,
        notes: notes.trim() || 'Prepared at POS counter',
        items: cart.map((l) => ({
          catalogItemId: l.catalogItemId ?? null,
          itemName: l.name,
          sku: l.sku,
          qty: l.qty,
          unitPriceCents: l.unitPriceCents,
          serialNo: l.serialNo ?? '',
          warrantyDays: l.warrantyDays ?? 0,
        })),
      });
      onPrint({ kind: 'document', document: quote });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create quotation.');
    } finally {
      setSavingQuote(false);
    }
  };

  const handleCompleteCheckout = async (overrideRef?: string, overrideTxId?: number) => {
    if (cart.length === 0) return;
    if (settings.requireOpenShift && !openShift) {
      setError('Open a register shift first (required by Store Settings).');
      setShowShiftModal(true);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const paymentSplits =
        paymentMethod === 'Split'
          ? [
              { method: splitMethod1, amountCents: split1Cents },
              { method: splitMethod2, amountCents: split2Cents },
            ].filter((s) => s.amountCents > 0)
          : undefined;

      if (paymentMethod === 'Split') {
        const sum = (paymentSplits ?? []).reduce((a, b) => a + b.amountCents, 0);
        if (sum !== totalCents) {
          throw new Error('Split amounts must equal total due.');
        }
      }

      const effectiveCustName =
        selectedCustomer?.name || mpesaCustomerName.trim() || 'Walk-in Customer';
      const effectiveCustPhone =
        paymentMethod === 'M-Pesa' || paymentMethod === 'Split'
          ? mpesaPhone.trim() || selectedCustomer?.phone || ''
          : selectedCustomer?.phone || '';

      const sale = await onCheckout({
        customerId: selectedCustomer?.id ?? null,
        customerName: effectiveCustName,
        customerPhone: effectiveCustPhone,
        paymentMethod,
        paymentReference: (overrideRef ?? paymentReference).trim(),
        paymentSplits,
        mpesaTransactionId: overrideTxId ?? linkedMpesaTxId,
        discountCents,
        taxRatePercent: taxRate,
        notes,
      });
      if (settings.autoOpenReceiptModal !== false) {
        setCompletedSale(sale);
        setLastSaleBanner(null);
      } else {
        setLastSaleBanner(sale);
      }
      setDiscountInput('0');
      setCashTendered('');
      setPaymentReference('');
      setMpesaPhone('');
      setMpesaCustomerName('');
      setSplitAmount1Input('');
      setNotes('');
      setActiveStkTx(null);
      setLinkedMpesaTxId(null);
      setExpandedLineKey(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const renderFallbackIcon = (cat: string) => {
    if (cat === 'Services') return <Wrench className="w-4 h-4 text-slate-400" />;
    if (cat === 'Computers') return <Monitor className="w-4 h-4 text-slate-400" />;
    return <Package className="w-4 h-4 text-slate-400" />;
  };

  const expectedCashInOpenShift = openShift
    ? openShift.openingFloatCents + openShiftSummary.cashSalesCents
    : 0;

  const cartItemCount = cart.reduce((sum, l) => sum + l.qty, 0);

  return (
    <div
      className={`h-full gap-1.5 sm:gap-2 overflow-hidden ${
        isDesktopView ? 'grid grid-cols-12' : 'flex flex-col lg:grid lg:grid-cols-12'
      }`}
    >
      {/* Mobile / Small-Screen Multitasking Switcher (Auto-Adjust mode only) */}
      {!isDesktopView && (
      <div className="flex lg:hidden items-center justify-between gap-1 shrink-0 bg-white border border-slate-200 rounded-md p-0.5 text-[11px]">
        <button
          type="button"
          onClick={() => setMobilePane('split')}
          className={`flex-1 h-6 rounded font-medium cursor-pointer transition-colors whitespace-nowrap ${
            mobilePane === 'split'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Split View
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('products')}
          className={`flex-1 h-6 rounded font-medium cursor-pointer transition-colors whitespace-nowrap ${
            mobilePane === 'products'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Products ({filteredCatalog.length})
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('cart')}
          className={`flex-1 h-6 rounded font-medium cursor-pointer transition-colors whitespace-nowrap truncate px-1 ${
            mobilePane === 'cart'
              ? 'bg-blue-600 text-white'
              : cartItemCount > 0
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Cart ({cartItemCount})
          {totalCents > 0 ? ` · ${formatMoney(totalCents, settings)}` : ''}
        </button>
      </div>
      )}

      {/* Left: Search, Register Tools & Dense Catalog Grid */}
      <div
        className={`flex-col gap-1.5 min-h-0 ${
          isDesktopView
            ? 'col-span-7 xl:col-span-8 flex'
            : `lg:col-span-7 xl:col-span-8 ${
                mobilePane === 'cart'
                  ? 'hidden lg:flex'
                  : mobilePane === 'split'
                    ? 'flex flex-[1.15] lg:flex-none'
                    : 'flex flex-1 lg:flex-none'
              }`
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1 sm:gap-1.5 shrink-0">
          <div className="flex items-center gap-1 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[130px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && search.trim()) {
                  const q = search.trim().toLowerCase();
                  const exact = catalog.find(
                    (i) =>
                      (i.barcode && i.barcode.toLowerCase() === q) ||
                      i.sku.toLowerCase() === q,
                  );
                  const target = exact ?? (filteredCatalog.length === 1 ? filteredCatalog[0] : null);
                  if (target && (settings.allowNegativeStock || target.itemType !== 'product' || target.stockQty > 0)) {
                    feedbackOnScan(barcodeSettings);
                    onAddCatalogItem(target);
                    setSearch('');
                  } else if (!target) {
                    handleBarcodeLookup(search.trim(), false);
                  }
                }
              }}
              placeholder="Scan barcode/SKU or search..."
              className={`w-full h-8 pl-8 ${barcodeSettings.enabled ? 'pr-9' : 'pr-3'} bg-white border border-slate-200 rounded-md text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600`}
            />
            {barcodeSettings.enabled && (
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                title={mobile ? 'Scan barcode with phone camera' : 'Open barcode / QR scanner'}
                className="absolute right-1 top-1/2 -translate-y-1/2 h-6 px-1.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 flex items-center gap-1 cursor-pointer"
              >
                {mobile ? <Smartphone className="w-3.5 h-3.5" /> : <ScanBarcode className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0 sm:order-3">
            <button
              type="button"
              onClick={() => setShowHeldModal(true)}
              className={`h-8 px-1.5 sm:px-2 border rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                heldCarts.length > 0
                  ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
              title="Held carts"
            >
              <PauseCircle className="w-3.5 h-3.5" />
              <span className="font-mono">{heldCarts.length}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShiftError('');
                setLastZReport(null);
                setShowShiftModal(true);
              }}
              className={`h-8 px-1.5 sm:px-2 border rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                openShift
                  ? 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                  : 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'
              }`}
              title={openShift ? 'Shift & Z-Report' : 'Open Shift'}
            >
              <Clock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{openShift ? 'Shift' : 'Open'}</span>
            </button>
          </div>
          </div>

          <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md overflow-x-auto no-scrollbar sm:order-2">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2 py-0.5 sm:py-1 text-[10px] sm:text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  category === cat
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {scanBanner && (
          <div
            className={`px-2.5 py-1.5 rounded-md border text-[11px] flex items-center justify-between gap-2 shrink-0 ${
              scanBanner.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <span className="truncate">{scanBanner.text}</span>
            <div className="flex items-center gap-2 shrink-0">
              {scanBanner.type === 'missing' && scanBanner.barcode && onQuickAddByBarcode && (
                <button
                  type="button"
                  onClick={() => {
                    const code = scanBanner.barcode!;
                    setScanBanner(null);
                    onQuickAddByBarcode(code);
                  }}
                  className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer"
                >
                  Add to Inventory
                </button>
              )}
              <button
                type="button"
                onClick={() => setScanBanner(null)}
                className="opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
          {filteredCatalog.length === 0 ? (
            <div className="h-40 bg-white border border-slate-200 rounded-lg flex items-center justify-center text-xs text-slate-500">
              No matching hardware or service items found.
            </div>
          ) : (
            <div
              className={`grid gap-1 sm:gap-1.5 ${
                isDesktopView
                  ? 'grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'
                  : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'
              }`}
            >
              {filteredCatalog.map((item) => {
                const outOfStock = item.itemType === 'product' && item.stockQty <= 0;
                const lowStock =
                  item.itemType === 'product' &&
                  item.stockQty > 0 &&
                  item.stockQty <= item.reorderLevel;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={outOfStock && !settings.allowNegativeStock}
                    onClick={() => onAddCatalogItem(item)}
                    className="bg-white border border-slate-200 hover:border-blue-500 active:bg-blue-50/40 rounded-md p-1.5 sm:p-2 text-left flex items-center gap-1.5 sm:gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-w-0"
                  >
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded bg-slate-100 border border-slate-200/70 shrink-0 overflow-hidden flex items-center justify-center">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        renderFallbackIcon(item.category)
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] sm:text-xs font-medium text-slate-900 truncate leading-tight">
                        {item.name}
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                        <span className="text-slate-500 font-mono truncate">
                          {item.itemType === 'service' ? (
                            <span className="text-blue-700">Svc</span>
                          ) : outOfStock ? (
                            <span className="text-red-600 font-medium">Out</span>
                          ) : lowStock ? (
                            <span className="text-amber-700 font-medium">{item.stockQty}!</span>
                          ) : (
                            <span>{item.stockQty}</span>
                          )}
                        </span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                          {formatMoney(item.priceCents, settings)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Cart Peek Strip on mobile when Products-only view is selected */}
        {!isDesktopView && mobilePane === 'products' && cartItemCount > 0 && (
          <button
            type="button"
            onClick={() => setMobilePane('cart')}
            className="lg:hidden h-8 px-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-medium flex items-center justify-between shrink-0 cursor-pointer"
          >
            <span>{cartItemCount} item{cartItemCount === 1 ? '' : 's'} in cart</span>
            <span className="font-mono tabular-nums font-semibold">
              {formatMoney(totalCents, settings)} → Pay
            </span>
          </button>
        )}
      </div>

      {/* Right: Compact Checkout Register */}
      <div
        className={`bg-white border border-slate-200 rounded-lg flex-col min-h-0 overflow-hidden ${
          isDesktopView
            ? 'col-span-5 xl:col-span-4 flex'
            : `lg:col-span-5 xl:col-span-4 ${
                mobilePane === 'products'
                  ? 'hidden lg:flex'
                  : mobilePane === 'split'
                    ? 'flex flex-[0.85] lg:flex-none'
                    : 'flex flex-1 lg:flex-none'
              }`
        }`}
      >
        {/* Customer Bar */}
        <div className="p-2 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-1.5">
            <select
              value={selectedCustomerId ?? ''}
              onChange={(e) =>
                onSelectCustomer(e.target.value ? Number(e.target.value) : null)
              }
              aria-label="Select Customer"
              className="flex-1 h-7 px-2 bg-slate-50 border border-slate-200 rounded text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            >
              <option value="">Walk-in Customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.company ? ` (${c.company})` : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowNewCustomer((v) => !v)}
              title="Add new customer"
              className="h-7 px-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3 h-3" />
              <span>New</span>
            </button>
          </div>

          {showNewCustomer && (
            <form
              onSubmit={handleQuickCustomerSave}
              className="mt-1.5 pt-1.5 border-t border-slate-100 grid grid-cols-2 gap-1.5"
            >
              <input
                type="text"
                required
                value={newCustName}
                onChange={(e) => setNewCustName(e.target.value)}
                placeholder="Customer name *"
                className="col-span-2 h-7 px-2 border border-slate-200 rounded text-xs"
              />
              <input
                type="text"
                value={newCustPhone}
                onChange={(e) => setNewCustPhone(e.target.value)}
                placeholder="Phone (+254...)"
                className="h-7 px-2 border border-slate-200 rounded text-xs"
              />
              <input
                type="text"
                value={newCustCompany}
                onChange={(e) => setNewCustCompany(e.target.value)}
                placeholder="Company"
                className="h-7 px-2 border border-slate-200 rounded text-xs"
              />
              <button
                type="submit"
                className="col-span-2 h-7 bg-slate-900 hover:bg-slate-800 text-white rounded text-xs font-medium cursor-pointer"
              >
                Save Customer
              </button>
            </form>
          )}
        </div>

        {/* Cart Line Items */}
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 px-2">
          {cart.length === 0 ? (
            <div className="h-full min-h-[54px] flex flex-col items-center justify-center text-center px-3 py-2">
              <div className="text-[11px] font-medium text-slate-600">Cart Empty</div>
              <div className="text-[10px] text-slate-400">
                Tap any item or scan barcode to add
              </div>
            </div>
          ) : (
            cart.map((line) => {
              const isExpanded = expandedLineKey === line.key;
              return (
                <div key={line.key} className="py-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] sm:text-xs font-medium text-slate-900 truncate">{line.name}</div>
                      <div className="text-[10px] text-slate-500 font-mono tabular-nums flex items-center gap-1.5 flex-wrap">
                        <span>
                          {formatMoney(line.unitPriceCents, settings)} × {line.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => setExpandedLineKey(isExpanded ? null : line.key)}
                          className="inline-flex items-center gap-0.5 text-[10px] text-blue-700 hover:underline cursor-pointer"
                        >
                          <Tag className="w-2.5 h-2.5" />
                          <span>
                            {line.serialNo
                              ? `SN: ${line.serialNo}`
                              : (line.warrantyDays ?? 0) > 0
                                ? `${line.warrantyDays}d · SN`
                                : 'SN/Warr'}
                          </span>
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(line.key, -1)}
                        aria-label="Decrease quantity"
                        className="w-6 h-6 sm:w-5 sm:h-5 rounded border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
                      >
                        <Minus className="w-2.5 h-2.5" />
                      </button>
                      <span className="w-5 text-center text-[11px] sm:text-xs font-mono tabular-nums text-slate-900">
                        {line.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(line.key, 1)}
                        disabled={!settings.allowNegativeStock && line.itemType === 'product' && line.qty >= line.maxStock}
                        aria-label="Increase quantity"
                        className="w-6 h-6 sm:w-5 sm:h-5 rounded border border-slate-200 hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center text-slate-600 cursor-pointer"
                      >
                        <Plus className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveLine(line.key)}
                        aria-label="Remove item"
                        className="w-6 h-6 sm:w-5 sm:h-5 rounded hover:bg-red-50 flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="w-16 sm:w-20 text-right text-[11px] sm:text-xs font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                      {formatMoney(line.unitPriceCents * line.qty, settings)}
                    </div>
                  </div>
                  {isExpanded && (
                    <div className="mt-1 grid grid-cols-2 gap-1.5 pb-0.5">
                      <input
                        type="text"
                        value={line.serialNo ?? ''}
                        onChange={(e) => onUpdateLineMeta(line.key, { serialNo: e.target.value })}
                        placeholder="Serial / IMEI #"
                        className="h-6 px-2 border border-slate-200 rounded text-[11px] font-mono bg-slate-50"
                      />
                      <select
                        value={line.warrantyDays ?? 0}
                        onChange={(e) =>
                          onUpdateLineMeta(line.key, { warrantyDays: Number(e.target.value) })
                        }
                        className="h-6 px-1.5 border border-slate-200 rounded text-[11px] bg-slate-50"
                      >
                        {WARRANTY_OPTIONS.map((w) => (
                          <option key={w.days} value={w.days}>
                            Warranty: {w.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Totals & Checkout Footer (scrollable on short split-pane phone screens) */}
        <div className="p-2 border-t border-slate-200 bg-slate-50/70 space-y-1.5 shrink-0 max-h-[55%] lg:max-h-none overflow-y-auto">
          {lastSaleBanner && (
            <div className="px-2 py-1.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 flex items-center justify-between gap-2">
              <span className="truncate font-medium">
                Saved {lastSaleBanner.receiptNo} · {formatMoney(lastSaleBanner.totalCents, settings)}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onPrint({ kind: 'sale', sale: lastSaleBanner, defaultFormat: 'thermal' })
                  }
                  className="px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-medium cursor-pointer"
                >
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => setLastSaleBanner(null)}
                  className="p-0.5 text-emerald-700 hover:text-emerald-900 cursor-pointer"
                  aria-label="Dismiss"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="px-2 py-1 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">
                Discount ({settings.currencySymbol})
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                className="w-full h-7 px-2 bg-white border border-slate-200 rounded text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">
                {settings.taxLabel} % ({settings.taxMode === 'inclusive' ? 'Incl.' : 'Excl.'})
              </label>
              <input
                type="number"
                min="0"
                max="30"
                step="0.5"
                value={taxRateInput}
                onChange={(e) => setTaxRateInput(e.target.value)}
                className="w-full h-7 px-2 bg-white border border-slate-200 rounded text-xs font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-0.5 text-xs pt-0.5">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatMoney(subtotalCents, settings)}</span>
            </div>
            {discountCents > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span className="font-mono tabular-nums">-{formatMoney(discountCents, settings)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>
                {settings.taxLabel} ({taxRate}% {settings.taxMode === 'inclusive' ? 'incl.' : 'excl.'})
              </span>
              <span className="font-mono tabular-nums">{formatMoney(taxCents, settings)}</span>
            </div>
            <div className="flex justify-between text-sm font-display font-bold text-slate-900 pt-1 border-t border-slate-200">
              <span>Total Due</span>
              <span className="font-mono tabular-nums">{formatMoney(totalCents, settings)}</span>
            </div>
          </div>

          {/* Payment Tender Selector + Split */}
          <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md">
            {paymentMethods.slice(0, 4).map((method) => (
              <button
                key={method}
                type="button"
                onClick={() => setPaymentMethod(method)}
                className={`flex-1 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap truncate px-1 ${
                  paymentMethod === method
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {method}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setPaymentMethod('Split');
                if (!splitAmount1Input && totalCents > 0) {
                  setSplitAmount1Input(String(Math.round(totalCents / 200)));
                }
              }}
              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                paymentMethod === 'Split'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Split
            </button>
          </div>

          {/* Split Tender Inputs */}
          {paymentMethod === 'Split' && (
            <div className="space-y-1 text-[11px]">
              <div className="grid grid-cols-12 gap-1 items-center">
                <select
                  value={splitMethod1}
                  onChange={(e) => setSplitMethod1(e.target.value)}
                  className="col-span-5 h-7 px-1.5 bg-white border border-slate-200 rounded"
                >
                  {paymentMethods.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  value={splitAmount1Input}
                  onChange={(e) => setSplitAmount1Input(e.target.value)}
                  placeholder="Amount 1"
                  className="col-span-7 h-7 px-2 bg-white border border-slate-200 rounded font-mono tabular-nums"
                />
              </div>
              <div className="grid grid-cols-12 gap-1 items-center">
                <select
                  value={splitMethod2}
                  onChange={(e) => setSplitMethod2(e.target.value)}
                  className="col-span-5 h-7 px-1.5 bg-white border border-slate-200 rounded"
                >
                  {paymentMethods.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <div className="col-span-7 h-7 px-2 bg-slate-100 border border-slate-200 rounded flex items-center justify-between font-mono tabular-nums text-slate-700">
                  <span>Balance</span>
                  <span className="font-semibold text-slate-900">
                    {formatMoney(split2Cents, settings)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* M-Pesa STK Push & Till/Paybill Auto-Detect */}
          {showStkControls ? (
            <div className="space-y-1 text-[11px]">
              <div className="px-2 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center justify-between gap-2">
                <span className="font-mono truncate">
                  {settings.mobileMoneyName || 'M-Pesa'}:{' '}
                  <strong>{settings.mobileMoneyAccount || 'Configured'}</strong>
                  {mpesaConfig
                    ? ` · ${isSandboxDemo ? 'SANDBOX DEMO' : mpesaConfig.environment.toUpperCase()}`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await onRefreshUnmatchedC2B();
                    setShowC2BModal(true);
                  }}
                  className="text-[10px] font-medium text-emerald-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  Auto-Detect ({unmatchedC2B.length})
                </button>
              </div>

              <div className="space-y-1">
                <input
                  type="text"
                  value={mpesaCustomerName}
                  onChange={(e) => setMpesaCustomerName(e.target.value)}
                  placeholder="Customer Name (auto-saved to Customers)"
                  className="w-full h-7 px-2 bg-white border border-slate-200 rounded text-[11px]"
                />
                <div className="flex items-center gap-1">
                  <input
                    type="tel"
                    value={mpesaPhone}
                    onChange={(e) => setMpesaPhone(e.target.value)}
                    placeholder="Customer M-Pesa # (07xx / 254...)"
                    className="flex-1 h-7 px-2 bg-white border border-slate-200 rounded font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={cart.length === 0 || stkSending || stkAmountCents < 100}
                    onClick={handleSendStkPush}
                    className="h-7 px-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Smartphone className="w-3 h-3" />
                    <span>{stkSending ? 'Sending...' : 'STK Push'}</span>
                  </button>
                </div>
              </div>

              {activeStkTx && (
                <div
                  className={`px-2 py-1 rounded border text-[11px] flex items-center justify-between gap-1 ${
                    activeStkTx.status === 'completed'
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : activeStkTx.status === 'pending'
                        ? 'bg-blue-50 border-blue-200 text-blue-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  <span className="truncate">
                    {activeStkTx.status === 'pending' && 'Waiting for PIN prompt...'}
                    {activeStkTx.status === 'completed' &&
                      `Confirmed · Ref ${activeStkTx.mpesaReceiptNo}`}
                    {(activeStkTx.status === 'failed' || activeStkTx.status === 'cancelled') &&
                      (activeStkTx.resultDesc || 'Prompt not completed')}
                  </span>
                  {activeStkTx.status === 'pending' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const updated = await onPollStkStatus(activeStkTx.id);
                        setActiveStkTx(updated);
                      }}
                      className="text-[10px] font-medium underline cursor-pointer shrink-0 flex items-center gap-0.5"
                    >
                      <RefreshCw className="w-2.5 h-2.5" />
                      <span>Check</span>
                    </button>
                  )}
                </div>
              )}

              <input
                type="text"
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="M-Pesa confirmation code (auto-filled or manual)"
                className="w-full h-7 px-2 bg-white border border-slate-200 rounded text-[11px] font-mono"
              />
            </div>
          ) : paymentMethod.toLowerCase() === 'cash' ? (
            <div className="grid grid-cols-2 gap-1.5 items-center text-[11px]">
              <input
                type="number"
                min="0"
                value={cashTendered}
                onChange={(e) => setCashTendered(e.target.value)}
                placeholder={`Cash received (${settings.currencySymbol})`}
                className="h-7 px-2 bg-white border border-slate-200 rounded font-mono tabular-nums"
              />
              <div className="text-right font-mono tabular-nums text-slate-700">
                Change:{' '}
                <span className="font-semibold text-slate-900">
                  {formatMoney(changeDueCents, settings)}
                </span>
              </div>
            </div>
          ) : (
            <input
              type="text"
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder={`${paymentMethod} auth / reference # (optional)`}
              className="w-full h-7 px-2 bg-white border border-slate-200 rounded text-[11px] font-mono"
            />
          )}

          {showHoldPrompt && (
            <form onSubmit={handleParkCart} className="flex items-center gap-1 pt-0.5">
              <input
                type="text"
                value={holdLabel}
                onChange={(e) => setHoldLabel(e.target.value)}
                placeholder="Hold label (e.g. Customer name)"
                autoFocus
                className="flex-1 h-7 px-2 bg-white border border-amber-300 rounded text-[11px]"
              />
              <button
                type="submit"
                className="h-7 px-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-[11px] font-medium cursor-pointer"
              >
                Park
              </button>
              <button
                type="button"
                onClick={() => setShowHoldPrompt(false)}
                className="h-7 px-2 border border-slate-200 bg-white rounded text-[11px] cursor-pointer"
              >
                Cancel
              </button>
            </form>
          )}

          <div className="flex items-center gap-1.5 pt-0.5">
            {cart.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={onClearCart}
                  className="h-8 px-2 border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setShowHoldPrompt((v) => !v)}
                  className="h-8 px-2 border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  Hold
                </button>
                <button
                  type="button"
                  disabled={savingQuote}
                  onClick={handleSaveAsQuote}
                  title="Save current cart as printable Quotation"
                  className="h-8 px-2 border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3 h-3" />
                  <span>{savingQuote ? '...' : 'Quote'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              disabled={cart.length === 0 || submitting}
              onClick={() => handleCompleteCheckout()}
              className="flex-1 h-8 px-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting ? 'Processing...' : `Complete Sale · ${formatMoney(totalCents, settings)}`}
            </button>
          </div>
        </div>
      </div>

      {/* Incoming Till/Paybill Auto-Detection Modal */}
      {showC2BModal && (
        <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                Incoming Till / Paybill Auto-Detected Payments
              </h3>
              <div className="flex items-center gap-1.5">
                {isSandboxDemo && onSimulateDemoC2B && (
                  <button
                    type="button"
                    disabled={simulatingC2B}
                    onClick={async () => {
                      setSimulatingC2B(true);
                      try {
                        await onSimulateDemoC2B({
                          phoneNumber: mpesaPhone.trim() || '0712345678',
                          amountCents: totalCents > 0 ? totalCents : 150000,
                        });
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : 'Failed to simulate C2B payment.',
                        );
                      } finally {
                        setSimulatingC2B(false);
                      }
                    }}
                    className="h-6 px-2 bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap"
                  >
                    {simulatingC2B ? 'Simulating...' : 'Simulate Payment'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRefreshUnmatchedC2B}
                  className="h-6 px-2 border border-slate-200 rounded text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowC2BModal(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-3 max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
              {unmatchedC2B.length === 0 ? (
                <div className="py-8 text-center text-slate-500 space-y-2">
                  <div>No unmatched C2B Till or Paybill payments received yet.</div>
                  {isSandboxDemo && onSimulateDemoC2B && (
                    <div className="text-[11px] text-slate-400">
                      Sandbox Demo mode is active — click Simulate Payment above to test instant
                      Till/Paybill detection.
                    </div>
                  )}
                </div>
              ) : (
                unmatchedC2B.map((tx) => (
                  <div key={tx.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-slate-900">
                        {tx.mpesaReceiptNo} · {formatMoney(tx.amountCents, settings)}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {tx.phoneNumber} · {formatDateTime(tx.createdAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentReference(tx.mpesaReceiptNo);
                        setLinkedMpesaTxId(tx.id);
                        setShowC2BModal(false);
                      }}
                      className="h-7 px-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-[11px] font-medium cursor-pointer shrink-0"
                    >
                      Claim Ref
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Held Carts Modal */}
      {showHeldModal && (
        <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                Held / Parked Carts ({heldCarts.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowHeldModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
              {heldCarts.length === 0 ? (
                <div className="py-8 text-center text-slate-500">
                  No parked transactions right now.
                </div>
              ) : (
                heldCarts.map((hc) => {
                  let count = 0;
                  let sumCents = 0;
                  try {
                    const lines = JSON.parse(hc.linesJson) as CartLine[];
                    count = lines.reduce((a, l) => a + l.qty, 0);
                    sumCents = lines.reduce((a, l) => a + l.unitPriceCents * l.qty, 0);
                  } catch {
                    count = 0;
                  }
                  return (
                    <div key={hc.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">{hc.label}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {hc.customerName} · {count} items · {formatMoney(sumCents, settings)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await onRecallHeldCart(hc);
                            setShowHeldModal(false);
                          }}
                          className="h-7 px-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-[11px] font-medium cursor-pointer"
                        >
                          Recall
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteHeldCart(hc.id)}
                          className="h-7 px-2 border border-slate-200 hover:bg-red-50 hover:text-red-600 text-slate-600 rounded text-[11px] cursor-pointer"
                        >
                          Discard
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Register Shift & Blind Z-Report Modal */}
      {showShiftModal && (
        <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                Register Shift &amp; Z-Report
              </h3>
              <button
                type="button"
                onClick={() => setShowShiftModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              {shiftError && (
                <div className="px-2.5 py-1.5 rounded bg-red-50 border border-red-200 text-red-700">
                  {shiftError}
                </div>
              )}

              {lastZReport ? (
                <div className="space-y-2 border border-slate-200 rounded-lg p-3 bg-slate-50">
                  <div className="font-display font-semibold text-slate-900">
                    Z-Report · Shift Closed
                  </div>
                  <div className="space-y-1 font-mono tabular-nums text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Opening Float</span>
                      <span>{formatMoney(lastZReport.openingFloatCents, settings)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Total Shift Sales</span>
                      <span>{formatMoney(lastZReport.totalSalesCents, settings)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Expected Cash in Drawer</span>
                      <span>{formatMoney(lastZReport.expectedCashCents, settings)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Counted Cash</span>
                      <span>{formatMoney(lastZReport.countedCashCents, settings)}</span>
                    </div>
                    <div className="flex justify-between font-semibold pt-1 border-t border-slate-200">
                      <span>Variance (Over/Short)</span>
                      <span
                        className={
                          lastZReport.varianceCents < 0 ? 'text-red-700' : 'text-emerald-700'
                        }
                      >
                        {formatMoney(lastZReport.varianceCents, settings)}
                      </span>
                    </div>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onPrint({ kind: 'z_report', shift: lastZReport, summary: openShiftSummary })}
                      className="flex-1 h-8 border border-slate-200 bg-white hover:bg-slate-100 rounded-md font-medium flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print Z-Report</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLastZReport(null)}
                      className="flex-1 h-8 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-medium cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : openShift ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setShiftBusy(true);
                    setShiftError('');
                    try {
                      const closed = await onCloseShift(openShift.id, {
                        countedCashCents: Math.round((parseFloat(countedCashInput) || 0) * 100),
                        notes: shiftNotes,
                      });
                      setLastZReport(closed);
                      setCountedCashInput('');
                      setShiftNotes('');
                    } catch (err) {
                      setShiftError(err instanceof Error ? err.message : 'Failed to close shift.');
                    } finally {
                      setShiftBusy(false);
                    }
                  }}
                  className="space-y-2.5"
                >
                  <div className="grid grid-cols-2 gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums text-[11px]">
                    <div>
                      <div className="text-slate-500 font-sans">Opened</div>
                      <div className="font-semibold text-slate-900">
                        {formatDateTime(openShift.openedAt)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 font-sans">Shift Receipts</div>
                      <div className="font-semibold text-slate-900">{openShiftSummary.txCount}</div>
                    </div>
                    <div>
                      <div className="text-slate-500 font-sans">Opening Float</div>
                      <div className="font-semibold text-slate-900">
                        {formatMoney(openShift.openingFloatCents, settings)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 font-sans">Cash Sales</div>
                      <div className="font-semibold text-slate-900">
                        {formatMoney(openShiftSummary.cashSalesCents, settings)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 font-sans">M-Pesa / Card / Bank</div>
                      <div className="font-semibold text-slate-900">
                        {formatMoney(openShiftSummary.nonCashSalesCents, settings)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 font-sans">Expected Cash</div>
                      <div className="font-semibold text-blue-700">
                        {formatMoney(expectedCashInOpenShift, settings)}
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">
                      Blind Cash Count ({settings.currencySymbol}) *
                    </label>
                    <input
                      type="number"
                      required
                      min="0"
                      step={settings.currencyDecimals === 0 ? '1' : '0.01'}
                      value={countedCashInput}
                      onChange={(e) => setCountedCashInput(e.target.value)}
                      placeholder="Enter physical cash counted in drawer"
                      className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Closeout Notes</label>
                    <input
                      type="text"
                      value={shiftNotes}
                      onChange={(e) => setShiftNotes(e.target.value)}
                      placeholder="Optional cash drop or variance note"
                      className="w-full h-8 px-2.5 border border-slate-200 rounded"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={shiftBusy}
                    className="w-full h-8 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-md font-medium cursor-pointer"
                  >
                    {shiftBusy ? 'Closing Shift...' : 'Close Shift & Generate Z-Report'}
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setShiftBusy(true);
                    setShiftError('');
                    try {
                      await onOpenShift({
                        openingFloatCents: Math.round((parseFloat(openingFloatInput) || 0) * 100),
                        notes: shiftNotes,
                      });
                      setShiftNotes('');
                      setShowShiftModal(false);
                    } catch (err) {
                      setShiftError(err instanceof Error ? err.message : 'Failed to open shift.');
                    } finally {
                      setShiftBusy(false);
                    }
                  }}
                  className="space-y-2.5"
                >
                  <div className="text-slate-600">
                    Start a new register shift before taking cash and mobile-money payments.
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">
                      Opening Cash Float ({settings.currencySymbol})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step={settings.currencyDecimals === 0 ? '1' : '0.01'}
                      value={openingFloatInput}
                      onChange={(e) => setOpeningFloatInput(e.target.value)}
                      className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={shiftBusy}
                    className="w-full h-8 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-md font-medium cursor-pointer"
                  >
                    {shiftBusy ? 'Opening...' : 'Open Register Shift'}
                  </button>
                </form>
              )}

              {shifts.filter((s) => s.status === 'closed').length > 0 && !lastZReport && (
                <div className="pt-2 border-t border-slate-200">
                  <div className="text-[11px] font-medium text-slate-500 mb-1">
                    Recent Closed Shifts
                  </div>
                  <div className="max-h-28 overflow-y-auto divide-y divide-slate-100 text-[11px] font-mono tabular-nums">
                    {shifts
                      .filter((s) => s.status === 'closed')
                      .slice(0, 4)
                      .map((s) => (
                        <div key={s.id} className="py-1 flex items-center justify-between">
                          <span className="text-slate-600">
                            {s.closedAt ? formatDateTime(s.closedAt) : formatDateTime(s.openedAt)}
                          </span>
                          <span>Sales {formatMoney(s.totalSalesCents, settings)}</span>
                          <span
                            className={s.varianceCents < 0 ? 'text-red-700' : 'text-emerald-700'}
                          >
                            Var {formatMoney(s.varianceCents, settings)}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Receipt Confirmation Modal */}
      {completedSale && (
        <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="w-4 h-4" />
                <span className="text-sm font-display font-semibold">Sale Completed</span>
              </div>
              <button
                type="button"
                onClick={() => setCompletedSale(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 text-xs">
              <div className="text-center border-b border-dashed border-slate-200 pb-2.5">
                {settings.logoUrl && settings.showLogo && (
                  <img
                    src={settings.logoUrl}
                    alt={settings.storeName}
                    referrerPolicy="no-referrer"
                    className="h-9 max-w-[140px] object-contain mx-auto mb-1"
                  />
                )}
                <div className="font-display font-bold text-sm text-slate-900">
                  {settings.storeName}
                </div>
                <div className="text-[11px] text-slate-500">
                  {settings.branchLocation} · {settings.storePhone}
                </div>
                {settings.taxId && (
                  <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                    Tax ID / PIN: {settings.taxId}
                  </div>
                )}
                <div className="text-slate-600 font-mono mt-1">
                  {completedSale.receiptNo} · {formatDateTime(completedSale.createdAt)}
                </div>
                <div className="text-slate-600 mt-0.5">
                  {completedSale.customerName} · {completedSale.paymentMethod}
                  {completedSale.paymentReference ? ` (${completedSale.paymentReference})` : ''}
                </div>
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {completedSale.items.map((line) => (
                  <div key={line.id}>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-700 truncate">
                        {line.qty}× {line.itemName}
                      </span>
                      <span className="font-mono tabular-nums text-slate-900 shrink-0">
                        {formatMoney(line.lineTotalCents, settings)}
                      </span>
                    </div>
                    {(line.serialNo || line.warrantyDays > 0) && (
                      <div className="text-[10px] text-slate-500 font-mono">
                        {line.serialNo ? `SN: ${line.serialNo}` : ''}
                        {line.serialNo && line.warrantyDays > 0 ? ' · ' : ''}
                        {line.warrantyDays > 0
                          ? `Warranty: ${formatWarrantyExpiry(completedSale.createdAt, line.warrantyDays)}`
                          : ''}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="border-t border-dashed border-slate-200 pt-2 space-y-1">
                <div className="flex justify-between text-slate-500">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(completedSale.subtotalCents, settings)}
                  </span>
                </div>
                {completedSale.discountCents > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums">
                      -{formatMoney(completedSale.discountCents, settings)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-slate-500">
                  <span>
                    {settings.taxLabel} ({settings.taxMode === 'inclusive' ? 'Incl.' : 'Excl.'})
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(completedSale.taxCents, settings)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-sm text-slate-900 pt-1">
                  <span>Total Paid</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(completedSale.totalCents, settings)}
                  </span>
                </div>
                {completedSale.paymentMethod === 'Split' && completedSale.paymentSplits && (
                  <div className="pt-1 text-[10px] font-mono text-slate-500">
                    {(
                      JSON.parse(completedSale.paymentSplits) as Array<{
                        method: string;
                        amountCents: number;
                      }>
                    ).map((sp, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span>{sp.method}</span>
                        <span>{formatMoney(sp.amountCents, settings)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {settings.receiptFooter && (
                <div className="text-center text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                  {settings.receiptFooter}
                </div>
              )}
            </div>
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onPrint({ kind: 'sale', sale: completedSale, defaultFormat: 'thermal' })}
                className="flex-1 h-8 px-2.5 border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 rounded-lg text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>80mm / A4</span>
              </button>
              <button
                type="button"
                disabled={generatingDn}
                onClick={async () => {
                  setGeneratingDn(true);
                  try {
                    const dn = await onGenerateDeliveryNoteFromSale(completedSale.id);
                    onPrint({ kind: 'document', document: dn });
                  } catch (err) {
                    setError(
                      err instanceof Error ? err.message : 'Failed to generate delivery note.',
                    );
                  } finally {
                    setGeneratingDn(false);
                  }
                }}
                className="h-8 px-2.5 border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 rounded-lg text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>{generatingDn ? '...' : 'Delivery Note'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCompletedSale(null)}
                className="h-8 px-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {scannerOpen && (
        <BarcodeScannerModal
          settings={barcodeSettings}
          continuous={barcodeSettings.continuousPosScan}
          title={mobile ? 'Phone Camera POS Scanner' : 'POS Barcode / QR Scanner'}
          subtitle="Scan product barcodes to add straight to the checkout cart"
          onScan={(code) => handleBarcodeLookup(code, true)}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
}
