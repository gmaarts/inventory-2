import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  ScanBarcode,
  Search,
  Smartphone,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { BarcodeFormat, CatalogItem, StoreSettings } from '../types';
import {
  BARCODE_FORMATS,
  PRODUCT_UNITS,
  compressProductImageFile,
  feedbackOnScan,
  generateBarcodeValue,
  isMobileDevice,
  parseBarcodeSettings,
} from '../lib/barcode';
import { downloadCsv, formatMoney } from '../utils/format';
import { BarcodeGraphic } from './BarcodeGraphic';
import { BarcodeScannerModal } from './BarcodeScannerModal';

export interface CatalogItemPayload {
  sku: string;
  name: string;
  category: string;
  itemType: string;
  unitCostCents: number;
  priceCents: number;
  stockQty: number;
  reorderLevel: number;
  barcode: string;
  barcodeFormat: string;
  brand: string;
  unit: string;
  supplier: string;
  locationBin: string;
  warrantyDays: number;
  description: string;
  imageUrl: string;
}

interface InventoryViewProps {
  catalog: CatalogItem[];
  settings: StoreSettings;
  pendingBarcodeToCreate?: string | null;
  onClearPendingBarcode?: () => void;
  onCreateItem: (payload: CatalogItemPayload) => Promise<void>;
  onUpdateItem: (id: number, payload: Partial<CatalogItemPayload>) => Promise<void>;
  onBulkImport: (
    items: Array<Partial<CatalogItemPayload> & { sku: string; name: string; priceCents: number }>,
  ) => Promise<{ createdCount: number; updatedCount: number; skippedCount: number }>;
  onArchiveItem: (id: number) => Promise<void>;
  onPrintLabels: (items: CatalogItem[]) => void;
}

const CATEGORIES = ['All', 'Computers', 'Printers', 'Accessories', 'Services'] as const;

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

export function InventoryView({
  catalog,
  settings,
  pendingBarcodeToCreate,
  onClearPendingBarcode,
  onCreateItem,
  onUpdateItem,
  onBulkImport,
  onArchiveItem,
  onPrintLabels,
}: InventoryViewProps) {
  const barcodeSettings = useMemo(
    () => parseBarcodeSettings(settings.barcodeSettingsJson),
    [settings.barcodeSettingsJson],
  );
  const mobile = isMobileDevice();

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [missingPhotoOnly, setMissingPhotoOnly] = useState(false);
  const [missingBarcodeOnly, setMissingBarcodeOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const [editingItem, setEditingItem] = useState<CatalogItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<'toolbar' | 'restock' | 'modal' | null>(null);
  const [scanToast, setScanToast] = useState<{ type: 'ok' | 'info' | 'err'; text: string } | null>(null);

  const imageFileRef = useRef<HTMLInputElement | null>(null);
  const cameraCaptureRef = useRef<HTMLInputElement | null>(null);
  const csvImportRef = useRef<HTMLInputElement | null>(null);
  const [importingCsv, setImportingCsv] = useState(false);

  // Form state
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [itemCat, setItemCat] = useState('Computers');
  const [itemType, setItemType] = useState('product');
  const [brand, setBrand] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [supplier, setSupplier] = useState('');
  const [locationBin, setLocationBin] = useState('');
  const [barcode, setBarcode] = useState('');
  const [barcodeFormat, setBarcodeFormat] = useState<BarcodeFormat>(barcodeSettings.defaultFormat);
  const [warrantyDays, setWarrantyDays] = useState(String(settings.defaultWarrantyDays ?? 90));
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [costInput, setCostInput] = useState('0');
  const [priceInput, setPriceInput] = useState('0');
  const [stockQty, setStockQty] = useState('5');
  const [reorderLevel, setReorderLevel] = useState(String(settings.defaultLowStockThreshold ?? 5));
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [error, setError] = useState('');

  const showToast = (type: 'ok' | 'info' | 'err', text: string) => {
    setScanToast({ type, text });
    window.setTimeout(() => {
      setScanToast((curr) => (curr?.text === text ? null : curr));
    }, 3500);
  };

  const missingPhotoCount = useMemo(
    () => catalog.filter((i) => i.itemType === 'product' && !i.imageUrl).length,
    [catalog],
  );
  const missingBarcodeCount = useMemo(
    () => catalog.filter((i) => i.itemType === 'product' && !i.barcode).length,
    [catalog],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (lowStockOnly && (item.itemType !== 'product' || item.stockQty > item.reorderLevel)) {
        return false;
      }
      if (missingPhotoOnly && (item.itemType !== 'product' || Boolean(item.imageUrl))) {
        return false;
      }
      if (missingBarcodeOnly && (item.itemType !== 'product' || Boolean(item.barcode))) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        (item.barcode || '').toLowerCase().includes(q) ||
        (item.brand || '').toLowerCase().includes(q) ||
        (item.supplier || '').toLowerCase().includes(q) ||
        (item.locationBin || '').toLowerCase().includes(q)
      );
    });
  }, [catalog, category, lowStockOnly, missingBarcodeOnly, missingPhotoOnly, search]);

  const openCreateModal = (prefillBarcode?: string) => {
    const nextSku = `${settings.skuPrefix}${Math.floor(1000 + Math.random() * 9000)}`;
    const fmt = barcodeSettings.defaultFormat;
    const autoCode =
      prefillBarcode ??
      (barcodeSettings.autoGenerateOnCreate
        ? generateBarcodeValue(fmt, { internalPrefix: barcodeSettings.internalPrefix, sku: nextSku })
        : '');
    setEditingItem(null);
    setSku(nextSku);
    setName('');
    setItemCat('Computers');
    setItemType('product');
    setBrand('');
    setUnit('pcs');
    setSupplier('');
    setLocationBin('');
    setBarcode(autoCode);
    setBarcodeFormat(fmt);
    setWarrantyDays(String(settings.defaultWarrantyDays ?? 90));
    setDescription('');
    setImageUrl('');
    setCostInput('0');
    setPriceInput('0');
    setStockQty('5');
    setReorderLevel(String(settings.defaultLowStockThreshold ?? 5));
    setError('');
    setModalOpen(true);
  };

  useEffect(() => {
    if (pendingBarcodeToCreate) {
      openCreateModal(pendingBarcodeToCreate);
      onClearPendingBarcode?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingBarcodeToCreate]);

  const openEditModal = (item: CatalogItem) => {
    setEditingItem(item);
    setSku(item.sku);
    setName(item.name);
    setItemCat(item.category);
    setItemType(item.itemType);
    setBrand(item.brand || '');
    setUnit(item.unit || 'pcs');
    setSupplier(item.supplier || '');
    setLocationBin(item.locationBin || '');
    setBarcode(item.barcode || '');
    setBarcodeFormat((item.barcodeFormat as BarcodeFormat) || barcodeSettings.defaultFormat);
    setWarrantyDays(String(item.warrantyDays ?? settings.defaultWarrantyDays ?? 90));
    setDescription(item.description || '');
    setImageUrl(item.imageUrl || '');
    const dec = settings.currencyDecimals;
    setCostInput((item.unitCostCents / 100).toFixed(dec));
    setPriceInput((item.priceCents / 100).toFixed(dec));
    setStockQty(String(item.stockQty));
    setReorderLevel(String(item.reorderLevel));
    setError('');
    setModalOpen(true);
  };

  const openDuplicateModal = (item: CatalogItem) => {
    const nextSku = `${settings.skuPrefix}${Math.floor(1000 + Math.random() * 9000)}`;
    setEditingItem(null);
    setSku(nextSku);
    setName(`${item.name} (Copy)`);
    setItemCat(item.category);
    setItemType(item.itemType);
    setBrand(item.brand || '');
    setUnit(item.unit || 'pcs');
    setSupplier(item.supplier || '');
    setLocationBin(item.locationBin || '');
    setBarcode(
      barcodeSettings.autoGenerateOnCreate
        ? generateBarcodeValue(barcodeSettings.defaultFormat, {
            internalPrefix: barcodeSettings.internalPrefix,
            sku: nextSku,
          })
        : '',
    );
    setBarcodeFormat((item.barcodeFormat as BarcodeFormat) || barcodeSettings.defaultFormat);
    setWarrantyDays(String(item.warrantyDays ?? settings.defaultWarrantyDays ?? 90));
    setDescription(item.description || '');
    setImageUrl(item.imageUrl || '');
    const dec = settings.currencyDecimals;
    setCostInput((item.unitCostCents / 100).toFixed(dec));
    setPriceInput((item.priceCents / 100).toFixed(dec));
    setStockQty(String(item.stockQty));
    setReorderLevel(String(item.reorderLevel));
    setError('');
    setModalOpen(true);
  };

  const findItemByCode = (raw: string) => {
    const q = raw.trim().toLowerCase();
    return catalog.find(
      (i) => (i.barcode && i.barcode.toLowerCase() === q) || i.sku.toLowerCase() === q,
    );
  };

  const handleToolbarScan = async (code: string) => {
    const found = findItemByCode(code);
    if (found) {
      feedbackOnScan(barcodeSettings);
      openEditModal(found);
      showToast('ok', `Found ${found.name} (${code})`);
    } else {
      openCreateModal(code);
      showToast('info', `New barcode ${code} — enter product details to add it`);
    }
  };

  const handleRestockScan = async (code: string) => {
    const found = findItemByCode(code);
    if (!found) {
      showToast('err', `Barcode ${code} not found in catalog.`);
      return;
    }
    if (found.itemType === 'service') {
      showToast('info', `${found.name} is a service (no stock tracked).`);
      return;
    }
    const nextQty = found.stockQty + 1;
    try {
      await onUpdateItem(found.id, { stockQty: nextQty });
      showToast('ok', `+1 stock for ${found.name} (now ${nextQty} ${found.unit || 'pcs'})`);
    } catch {
      showToast('err', `Failed to update stock for ${found.name}.`);
    }
  };

  // Global USB/Bluetooth HID Barcode Scanner listener on Inventory screen
  useEffect(() => {
    if (!barcodeSettings.scannerEnabled || modalOpen || scannerTarget) return;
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
          void handleToolbarScan(buffer.trim());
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
  }, [barcodeSettings.scannerEnabled, barcodeSettings.scannerDebounceMs, modalOpen, scannerTarget, catalog]);

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    setError('');
    try {
      const compressed = await compressProductImageFile(file);
      setImageUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process product photo.');
    } finally {
      setUploadingImg(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload: CatalogItemPayload = {
        sku: sku.trim(),
        name: name.trim(),
        category: itemCat,
        itemType,
        unitCostCents: Math.round((parseFloat(costInput) || 0) * 100),
        priceCents: Math.round((parseFloat(priceInput) || 0) * 100),
        stockQty: parseInt(stockQty, 10) || 0,
        reorderLevel: parseInt(reorderLevel, 10) || 0,
        barcode: barcode.trim(),
        barcodeFormat,
        brand: brand.trim(),
        unit: unit.trim() || 'pcs',
        supplier: supplier.trim(),
        locationBin: locationBin.trim(),
        warrantyDays: parseInt(warrantyDays, 10) || 0,
        description: description.trim(),
        imageUrl: imageUrl.trim(),
      };
      if (editingItem) {
        await onUpdateItem(editingItem.id, payload);
      } else {
        await onCreateItem(payload);
      }
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save item.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const dec = settings.currencyDecimals;
    const rows: Array<Array<string | number>> = [
      [
        'sku',
        'name',
        'category',
        'itemType',
        'cost',
        'price',
        'stockQty',
        'reorderLevel',
        'barcode',
        'barcodeFormat',
        'brand',
        'unit',
        'supplier',
        'locationBin',
        'warrantyDays',
        'description',
        'imageUrl',
      ],
      ...filtered.map((item) => [
        item.sku,
        item.name,
        item.category,
        item.itemType,
        (item.unitCostCents / 100).toFixed(dec),
        (item.priceCents / 100).toFixed(dec),
        item.stockQty,
        item.reorderLevel,
        item.barcode || '',
        item.barcodeFormat || 'CODE128',
        item.brand || '',
        item.unit || 'pcs',
        item.supplier || '',
        item.locationBin || '',
        item.warrantyDays ?? 90,
        item.description || '',
        // Skip very large base64 strings inside CSV exports
        item.imageUrl?.startsWith('data:') ? '' : item.imageUrl || '',
      ]),
    ];
    downloadCsv(`inventory-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    showToast('ok', `Exported ${filtered.length} catalog item(s) to CSV.`);
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingCsv(true);
    try {
      const text = await file.text();
      const parsed = parseCsvLines(text);
      if (parsed.length < 2) {
        throw new Error('CSV needs a header row and at least one product row.');
      }
      const headers = parsed[0].map((h) => h.trim().toLowerCase());
      const col = (row: string[], key: string) => {
        const idx = headers.indexOf(key.toLowerCase());
        return idx >= 0 ? (row[idx] ?? '').trim() : '';
      };
      const items = parsed.slice(1).map((row) => ({
        sku: col(row, 'sku'),
        name: col(row, 'name'),
        category: col(row, 'category') || 'Accessories',
        itemType: col(row, 'itemType') || 'product',
        unitCostCents: Math.round((parseFloat(col(row, 'cost')) || 0) * 100),
        priceCents: Math.round((parseFloat(col(row, 'price')) || 0) * 100),
        stockQty: parseInt(col(row, 'stockQty'), 10) || 0,
        reorderLevel: parseInt(col(row, 'reorderLevel'), 10) || 5,
        barcode: col(row, 'barcode'),
        barcodeFormat: col(row, 'barcodeFormat') || barcodeSettings.defaultFormat,
        brand: col(row, 'brand'),
        unit: col(row, 'unit') || 'pcs',
        supplier: col(row, 'supplier'),
        locationBin: col(row, 'locationBin'),
        warrantyDays: parseInt(col(row, 'warrantyDays'), 10) || settings.defaultWarrantyDays || 90,
        description: col(row, 'description'),
        imageUrl: col(row, 'imageUrl'),
      }));
      const res = await onBulkImport(items);
      showToast(
        'ok',
        `Imported: ${res.createdCount} added, ${res.updatedCount} updated${
          res.skippedCount ? `, ${res.skippedCount} skipped` : ''
        }.`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setImportingCsv(false);
      e.target.value = '';
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((i) => selectedIds.includes(i.id));

  const handleToggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((i) => i.id));
    }
  };

  const handlePrintSelectedLabels = () => {
    const chosen =
      selectedIds.length > 0
        ? catalog.filter((i) => selectedIds.includes(i.id))
        : filtered;
    if (chosen.length === 0) return;
    onPrintLabels(chosen);
  };

  const liveCost = parseFloat(costInput) || 0;
  const livePrice = parseFloat(priceInput) || 0;
  const liveProfit = livePrice - liveCost;
  const liveMarginPct = livePrice > 0 ? Math.round((liveProfit / livePrice) * 100) : 0;

  return (
    <div className="h-full flex flex-col gap-1.5 sm:gap-2 overflow-hidden">
      {/* Compact Toolbar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 sm:flex-1">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && search.trim()) {
                  const found = findItemByCode(search);
                  if (found) {
                    openEditModal(found);
                    setSearch('');
                  }
                }
              }}
              placeholder="Search SKU, barcode, name..."
              className="w-full h-7 sm:h-8 pl-7 pr-7 bg-white border border-slate-200 rounded-md text-xs text-slate-900 focus:outline-none focus:border-blue-600"
            />
            {barcodeSettings.enabled && (
              <button
                type="button"
                onClick={() => setScannerTarget('toolbar')}
                title={mobile ? 'Scan barcode with phone camera' : 'Scan barcode'}
                className="absolute right-0.5 top-1/2 -translate-y-1/2 h-6 w-6 rounded hover:bg-blue-50 text-blue-600 flex items-center justify-center cursor-pointer"
              >
                {mobile ? <Smartphone className="w-3.5 h-3.5" /> : <ScanBarcode className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="sm:hidden h-7 px-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar flex-nowrap sm:order-3 sm:w-full xl:w-auto xl:order-2 min-w-0">
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md shrink-0">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`px-2 py-0.5 sm:py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  category === c ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setLowStockOnly((v) => !v)}
            className={`h-7 sm:h-8 px-2 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              lowStockOnly
                ? 'bg-amber-50 border-amber-300 text-amber-800'
                : 'bg-white border-slate-200 text-slate-600'
            }`}
          >
            Low
          </button>
          <button
            type="button"
            onClick={() => setMissingPhotoOnly((v) => !v)}
            className={`h-7 sm:h-8 px-2 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1 shrink-0 ${
              missingPhotoOnly
                ? 'bg-rose-50 border-rose-300 text-rose-700'
                : 'bg-white border-slate-200 text-slate-600'
            }`}
          >
            <ImageIcon className="w-3 h-3" />
            <span>No Photo{missingPhotoCount > 0 ? ` (${missingPhotoCount})` : ''}</span>
          </button>
          <button
            type="button"
            onClick={() => setMissingBarcodeOnly((v) => !v)}
            className={`h-7 sm:h-8 px-2 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1 shrink-0 ${
              missingBarcodeOnly
                ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                : 'bg-white border-slate-200 text-slate-600'
            }`}
          >
            <ScanBarcode className="w-3 h-3" />
            <span>No Code{missingBarcodeCount > 0 ? ` (${missingBarcodeCount})` : ''}</span>
          </button>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0 sm:order-2 xl:order-3">
          {barcodeSettings.enabled && (
            <button
              type="button"
              onClick={() => setScannerTarget('restock')}
              title="Scan product barcodes to add +1 stock immediately"
              className="h-7 sm:h-8 px-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ScanBarcode className="w-3.5 h-3.5 text-emerald-600" />
              <span>Restock</span>
            </button>
          )}
          <button
            type="button"
            onClick={handlePrintSelectedLabels}
            disabled={filtered.length === 0}
            className="h-7 sm:h-8 px-2 bg-white hover:bg-slate-50 disabled:opacity-40 border border-slate-200 text-slate-700 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Tag className="w-3.5 h-3.5 text-blue-600" />
            <span>Labels{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
          </button>
          <input
            ref={csvImportRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportCsv}
            className="hidden"
          />
          <button
            type="button"
            disabled={importingCsv}
            onClick={() => csvImportRef.current?.click()}
            title="Import catalog CSV (SKU, Name, Price, Barcode, Image URL, Brand, Supplier)"
            className="h-7 sm:h-8 px-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-3 h-3" />
            <span>{importingCsv ? '...' : 'Import'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-7 sm:h-8 px-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3 h-3" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="hidden sm:flex h-8 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-medium items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Item</span>
          </button>
        </div>
      </div>

      {scanToast && (
        <div
          className={`px-3 py-1.5 rounded-md border text-xs flex items-center justify-between shrink-0 ${
            scanToast.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : scanToast.type === 'err'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-blue-50 border-blue-200 text-blue-800'
          }`}
        >
          <span>{scanToast.text}</span>
          <button
            type="button"
            onClick={() => setScanToast(null)}
            className="text-current opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Inventory Table */}
      <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-lg overflow-auto">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500 z-10">
            <tr>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2 w-7 sm:w-8">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={handleToggleSelectAll}
                  aria-label="Select all items"
                  className="rounded border-slate-300 text-blue-600"
                />
              </th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2">Item &amp; Photo</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2">SKU / Barcode</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2">Brand / Bin</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2 text-right">Cost</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2 text-right">Price</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2 text-right">Margin</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2 text-center">Stock</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2">Status</th>
              <th className="py-1 px-1.5 sm:py-1.5 sm:px-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-8 text-center text-slate-500">
                  No catalog entries match the active filters.
                </td>
              </tr>
            ) : (
              filtered.map((item) => {
                const margin =
                  item.priceCents > 0
                    ? Math.round(((item.priceCents - item.unitCostCents) / item.priceCents) * 100)
                    : 0;
                const isService = item.itemType === 'service';
                const isOut = !isService && item.stockQty <= 0;
                const isLow = !isService && !isOut && item.stockQty <= item.reorderLevel;
                const selected = selectedIds.includes(item.id);

                return (
                  <tr
                    key={item.id}
                    className={`hover:bg-slate-50/80 transition-colors ${
                      selected ? 'bg-blue-50/40' : ''
                    }`}
                  >
                    <td className="py-1 px-1.5 sm:py-1.5 sm:px-2">
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleSelect(item.id)}
                        aria-label={`Select ${item.name}`}
                        className="rounded border-slate-300 text-blue-600"
                      />
                    </td>
                    <td className="py-1 px-1.5 sm:py-1.5 sm:px-2">
                      <div className="flex items-center gap-1.5 sm:gap-2 min-w-[155px] sm:min-w-[200px] max-w-[250px]">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          title={item.imageUrl ? 'Edit item & photo' : 'Add product photo'}
                          className={`w-8 h-8 sm:w-9 sm:h-9 rounded border shrink-0 overflow-hidden flex items-center justify-center cursor-pointer ${
                            item.imageUrl
                              ? 'border-slate-200 bg-white'
                              : 'border-dashed border-slate-300 bg-slate-50 hover:border-blue-400 text-slate-400 hover:text-blue-500'
                          }`}
                        >
                          {item.imageUrl ? (
                            <img
                              src={item.imageUrl}
                              alt={item.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Camera className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 truncate">{item.name}</div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {item.category} · {isService ? 'Service' : item.unit || 'pcs'}
                            {item.supplier ? ` · ${item.supplier}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-1 px-1.5 sm:py-1.5 sm:px-2 font-mono text-[11px] whitespace-nowrap">
                      <div className="text-slate-700">{item.sku}</div>
                      <div className="text-[10px] text-slate-400 flex items-center gap-1">
                        {item.barcode ? (
                          <>
                            <ScanBarcode className="w-2.5 h-2.5 text-blue-500 shrink-0" />
                            <span className="truncate max-w-[120px]">{item.barcode}</span>
                          </>
                        ) : (
                          <span>No barcode</span>
                        )}
                      </div>
                    </td>
                    <td className="py-1.5 px-2 text-[11px] text-slate-600 whitespace-nowrap">
                      <div>{item.brand || '—'}</div>
                      {item.locationBin && (
                        <div className="text-[10px] font-mono text-slate-400">
                          Bin: {item.locationBin}
                        </div>
                      )}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatMoney(item.unitCostCents, settings)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatMoney(item.priceCents, settings)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-600">
                      {margin}%
                    </td>
                    <td className="py-1.5 px-2">
                      {isService ? (
                        <div className="text-center text-slate-400 font-mono">—</div>
                      ) : (
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateItem(item.id, { stockQty: Math.max(0, item.stockQty - 1) })
                            }
                            aria-label="Decrease stock"
                            className="w-5 h-5 rounded border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
                          >
                            <Minus className="w-2.5 h-2.5" />
                          </button>
                          <span className="w-7 text-center font-mono tabular-nums font-medium text-slate-900">
                            {item.stockQty}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateItem(item.id, { stockQty: item.stockQty + 1 })
                            }
                            aria-label="Increase stock"
                            className="w-5 h-5 rounded border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
                          >
                            <Plus className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap">
                      {isService ? (
                        <span className="text-blue-700 font-medium">Available</span>
                      ) : isOut ? (
                        <span className="text-red-700 font-medium">Out of Stock</span>
                      ) : isLow ? (
                        <span className="text-amber-700 font-medium">Low Stock</span>
                      ) : (
                        <span className="text-emerald-700 font-medium">In Stock</span>
                      )}
                    </td>
                    <td className="py-1.5 px-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onPrintLabels([item])}
                        title="Print barcode label"
                        aria-label="Print barcode label"
                        className="p-1 text-slate-400 hover:text-blue-600 cursor-pointer"
                      >
                        <Tag className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openDuplicateModal(item)}
                        title="Duplicate item"
                        aria-label="Duplicate item"
                        className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        title="Edit item"
                        aria-label="Edit item"
                        className="p-1 text-slate-500 hover:text-blue-600 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onArchiveItem(item.id)}
                        title="Archive item"
                        aria-label="Archive item"
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 bg-slate-950/50 z-50 flex items-center justify-center p-3 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                {editingItem ? 'Edit Product / Service' : 'Add Product or Service'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-4 text-xs">
              {error && (
                <div className="px-3 py-1.5 bg-red-50 border border-red-200 rounded text-red-700">
                  {error}
                </div>
              )}

              {/* Product Image Upload + Camera Capture */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="w-20 h-20 rounded-lg border border-slate-200 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt={name || 'Product preview'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center text-slate-400 p-1">
                      <ImageIcon className="w-5 h-5 mx-auto mb-0.5" />
                      <span className="text-[9px] block leading-tight">No Photo</span>
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0 w-full space-y-2">
                  <div className="text-[11px] font-medium text-slate-700">
                    Product Photo <span className="text-slate-400 font-normal">(auto-compressed for fast POS loading)</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      ref={imageFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handlePickImage}
                      className="hidden"
                    />
                    <input
                      ref={cameraCaptureRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handlePickImage}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingImg}
                      onClick={() => imageFileRef.current?.click()}
                      className="h-7 px-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>{uploadingImg ? 'Processing...' : 'Upload Image'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={uploadingImg}
                      onClick={() => cameraCaptureRef.current?.click()}
                      className="h-7 px-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Camera className="w-3 h-3" />
                      <span>{mobile ? 'Take Photo' : 'Camera Photo'}</span>
                    </button>
                    {imageUrl && (
                      <button
                        type="button"
                        onClick={() => setImageUrl('')}
                        className="h-7 px-2 border border-slate-200 bg-white hover:bg-red-50 hover:text-red-700 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={imageUrl.startsWith('data:image/') ? '' : imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder={
                      imageUrl.startsWith('data:image/')
                        ? 'Uploaded photo saved (paste URL to replace)'
                        : 'Or paste image URL (https://...)'
                    }
                    className="w-full h-7 px-2 bg-white border border-slate-200 rounded text-[11px] font-mono"
                  />
                </div>
              </div>

              {/* Core Identity */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="col-span-2 sm:col-span-3">
                  <label className="block text-slate-600 mb-1">Product / Service Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. HP LaserJet Pro M404dn Printer"
                    className="w-full h-8 px-2.5 border border-slate-200 rounded"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-slate-600 mb-1">Type</label>
                  <select
                    value={itemType}
                    onChange={(e) => {
                      setItemType(e.target.value);
                      if (e.target.value === 'service') {
                        setItemCat('Services');
                        setUnit('job');
                      }
                    }}
                    className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
                  >
                    <option value="product">Physical Product</option>
                    <option value="service">Service / Repair</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-600 mb-1">SKU *</label>
                  <input
                    type="text"
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Department</label>
                  <select
                    value={itemCat}
                    onChange={(e) => setItemCat(e.target.value)}
                    className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
                  >
                    <option value="Computers">Computers</option>
                    <option value="Printers">Printers</option>
                    <option value="Accessories">Accessories</option>
                    <option value="Services">Services</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Brand</label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="HP, Dell, Epson..."
                    className="w-full h-8 px-2.5 border border-slate-200 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Unit</label>
                  <select
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
                  >
                    {PRODUCT_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Barcode & Live Sticker Preview */}
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
                    <ScanBarcode className="w-3.5 h-3.5 text-blue-600" />
                    <span>Barcode / QR Code</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setScannerTarget('modal')}
                      className="h-7 px-2 bg-white hover:bg-blue-50 border border-slate-200 text-blue-700 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      {mobile ? <Smartphone className="w-3 h-3" /> : <Camera className="w-3 h-3" />}
                      <span>{mobile ? 'Scan w/ Phone' : 'Scan'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBarcode(
                          generateBarcodeValue(barcodeFormat, {
                            internalPrefix: barcodeSettings.internalPrefix,
                            sku,
                          }),
                        )
                      }
                      className="h-7 px-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Auto-Generate</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                  <div className="sm:col-span-5">
                    <input
                      type="text"
                      value={barcode}
                      onChange={(e) => setBarcode(e.target.value)}
                      placeholder="Scan or type EAN / UPC / Code 128"
                      className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded font-mono"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      value={barcodeFormat}
                      onChange={(e) => setBarcodeFormat(e.target.value as BarcodeFormat)}
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded"
                    >
                      {BARCODE_FORMATS.map((f) => (
                        <option key={f.value} value={f.value}>
                          {f.value}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-4 flex items-center justify-center bg-white border border-dashed border-slate-300 rounded min-h-[54px] p-1">
                    {barcode.trim() ? (
                      <BarcodeGraphic
                        value={barcode}
                        format={barcodeFormat}
                        height={30}
                        width={1.2}
                        fontSize={9}
                      />
                    ) : (
                      <span className="text-[10px] text-slate-400">Live barcode preview</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Pricing, Stock & Logistics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-slate-600 mb-1">
                    Unit Cost ({settings.currencySymbol})
                  </label>
                  <input
                    type="number"
                    step={settings.currencyDecimals === 0 ? '1' : '0.01'}
                    min="0"
                    value={costInput}
                    onChange={(e) => setCostInput(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">
                    Selling Price ({settings.currencySymbol}) *
                  </label>
                  <input
                    type="number"
                    step={settings.currencyDecimals === 0 ? '1' : '0.01'}
                    min="0"
                    required
                    value={priceInput}
                    onChange={(e) => setPriceInput(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono tabular-nums"
                  />
                </div>
                <div className="col-span-2 flex items-end pb-1">
                  <div className="w-full h-8 px-2.5 rounded border border-slate-200 bg-slate-50 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-slate-500 font-sans">Est. Profit / Margin:</span>
                    <span className={liveProfit >= 0 ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                      {formatMoney(Math.round(liveProfit * 100), settings)} ({liveMarginPct}%)
                    </span>
                  </div>
                </div>

                {itemType === 'product' && (
                  <>
                    <div>
                      <label className="block text-slate-600 mb-1">Stock Qty</label>
                      <input
                        type="number"
                        min="0"
                        value={stockQty}
                        onChange={(e) => setStockQty(e.target.value)}
                        className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">Reorder Alert At</label>
                      <input
                        type="number"
                        min="0"
                        value={reorderLevel}
                        onChange={(e) => setReorderLevel(e.target.value)}
                        className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono tabular-nums"
                      />
                    </div>
                  </>
                )}
                <div>
                  <label className="block text-slate-600 mb-1">Warranty (Days)</label>
                  <input
                    type="number"
                    min="0"
                    max="1825"
                    value={warrantyDays}
                    onChange={(e) => setWarrantyDays(e.target.value)}
                    className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Shelf / Bin</label>
                  <input
                    type="text"
                    value={locationBin}
                    onChange={(e) => setLocationBin(e.target.value)}
                    placeholder="A1-S2"
                    className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div className="col-span-2 sm:col-span-2">
                  <label className="block text-slate-600 mb-1">Supplier / Vendor</label>
                  <input
                    type="text"
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                    placeholder="e.g. Redington East Africa"
                    className="w-full h-8 px-2.5 border border-slate-200 rounded"
                  />
                </div>
                <div className="col-span-2 sm:col-span-4">
                  <label className="block text-slate-600 mb-1">Specs / Description</label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Model specs, compatibility, RAM/storage, or service scope..."
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded resize-none"
                  />
                </div>
              </div>
            </div>

            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
              <div>
                {editingItem && (
                  <button
                    type="button"
                    onClick={() => onPrintLabels([editingItem])}
                    className="h-8 px-2.5 border border-slate-200 bg-white hover:bg-slate-100 rounded-lg text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Tag className="w-3.5 h-3.5 text-blue-600" />
                    <span>Print Label</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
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
                  className="h-8 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving...' : 'Save Item'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Camera / Photo Barcode Scanner Modal */}
      {scannerTarget && (
        <BarcodeScannerModal
          settings={barcodeSettings}
          continuous={scannerTarget === 'restock'}
          title={
            scannerTarget === 'restock'
              ? 'Continuous Scan to Restock (+1 Qty)'
              : scannerTarget === 'modal'
                ? 'Scan Product Barcode'
                : 'Find or Add Item by Barcode'
          }
          subtitle={
            scannerTarget === 'restock'
              ? 'Each scanned barcode adds +1 unit to inventory immediately'
              : undefined
          }
          onScan={(code) => {
            if (scannerTarget === 'modal') {
              setBarcode(code);
              showToast('ok', `Barcode captured: ${code}`);
            } else if (scannerTarget === 'restock') {
              void handleRestockScan(code);
            } else {
              void handleToolbarScan(code);
            }
          }}
          onClose={() => setScannerTarget(null)}
        />
      )}
    </div>
  );
}
