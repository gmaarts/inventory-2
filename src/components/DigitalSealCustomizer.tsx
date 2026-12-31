import { useRef, useState } from 'react';
import { RotateCcw, Upload, Trash2, Stamp, Type, Image as ImageIcon } from 'lucide-react';
import {
  DEFAULT_DIGITAL_SEAL_SETTINGS,
  DIGITAL_SEAL_PRESETS,
  type DigitalSealBorderStyle,
  type DigitalSealDateMode,
  type DigitalSealFont,
  type DigitalSealSettings,
  type DigitalSealShape,
  INK_COLOR_SWATCHES,
} from '../lib/seal';

interface DigitalSealCustomizerProps {
  value: DigitalSealSettings;
  stampLabelFallback: string;
  hasStoreLogo: boolean;
  onChange: (next: DigitalSealSettings) => void;
}

type SealTab = 'design' | 'fields' | 'image';

async function compressStampImageToDataUrl(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Please upload a PNG, WebP, or JPEG image (SVG is disabled for security).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = objectUrl;
    });
    const maxDim = 520;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    // Preserve transparency for PNG/WebP rubber stamp scans
    const preferWebp = canvas.toDataURL('image/webp', 0.9);
    let dataUrl = preferWebp.startsWith('data:image/webp')
      ? preferWebp
      : canvas.toDataURL('image/png');
    if (dataUrl.length > 620_000) {
      dataUrl = canvas.toDataURL('image/webp', 0.72);
    }
    if (dataUrl.length > 620_000) {
      throw new Error('Image is too large after compression. Try a smaller stamp PNG.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const SHAPE_OPTIONS: Array<{ id: DigitalSealShape; label: string }> = [
  { id: 'rect', label: 'Rectangle' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'badge', label: 'Badge' },
  { id: 'circle', label: 'Circle' },
  { id: 'oval', label: 'Oval' },
];

const BORDER_OPTIONS: Array<{ id: DigitalSealBorderStyle; label: string }> = [
  { id: 'double', label: 'Double' },
  { id: 'solid', label: 'Solid' },
  { id: 'bold', label: 'Bold' },
  { id: 'dashed', label: 'Dashed' },
];

const FONT_OPTIONS: Array<{ id: DigitalSealFont; label: string }> = [
  { id: 'sans', label: 'Sans' },
  { id: 'serif', label: 'Serif' },
  { id: 'mono', label: 'Mono' },
];

const DATE_MODE_OPTIONS: Array<{ id: DigitalSealDateMode; label: string }> = [
  { id: 'auto_doc', label: 'Auto Doc Date' },
  { id: 'today', label: 'Today’s Date' },
  { id: 'blank', label: 'Blank Line' },
];

const TAX_LABEL_SUGGESTIONS = ['PIN:', 'TIN:', 'VAT:', 'EIN:', 'ABN:', 'GST:'] as const;

export function DigitalSealCustomizer({
  value,
  stampLabelFallback,
  hasStoreLogo,
  onChange,
}: DigitalSealCustomizerProps) {
  const [tab, setTab] = useState<SealTab>('design');
  const [uploadError, setUploadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const patch = (updates: Partial<DigitalSealSettings>) => onChange({ ...value, ...updates });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setUploadError('');
    try {
      const dataUrl = await compressStampImageToDataUrl(file);
      patch({ customImageUrl: dataUrl, useCustomImage: true });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="border border-blue-200 bg-blue-50/25 rounded-lg p-3 space-y-3 text-xs">
      {/* Header & Quick Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-blue-100">
        <div>
          <div className="font-display font-semibold text-slate-900 flex items-center gap-1.5">
            <Stamp className="w-3.5 h-3.5 text-blue-700" />
            <span>Pre-Printed Digital Seal Customizer</span>
          </div>
          <div className="text-[10px] text-slate-500">
            Configure shape, ink, fields, date stamping, or upload your scanned rubber stamp
          </div>
        </div>
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_DIGITAL_SEAL_SETTINGS })}
          className="h-6 px-2 bg-white border border-slate-200 hover:bg-slate-50 rounded text-[11px] font-medium text-slate-600 inline-flex items-center gap-1 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* 1-Click Presets */}
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-[10px] font-medium text-slate-500 mr-1">Presets:</span>
        {DIGITAL_SEAL_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            title={preset.description}
            onClick={() => patch(preset.patch)}
            className="h-6 px-2 bg-white border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 rounded text-[10px] font-medium text-slate-700 cursor-pointer transition-colors"
          >
            {preset.name}
          </button>
        ))}
      </div>

      {/* Tab Bar */}
      <div className="grid grid-cols-3 border border-slate-200 rounded-md overflow-hidden bg-white text-[11px]">
        {(
          [
            ['design', 'Design & Ink', Stamp],
            ['fields', 'Text & Fields', Type],
            ['image', 'Stamp Image', ImageIcon],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`h-7 px-2 font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              tab === id
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Icon className="w-3 h-3" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: DESIGN & INK */}
      {tab === 'design' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Seal Shape</label>
              <div className="grid grid-cols-5 border border-slate-200 rounded overflow-hidden bg-white text-[10px]">
                {SHAPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patch({ shape: opt.id, useCustomImage: false })}
                    className={`h-7 font-medium cursor-pointer transition-colors ${
                      value.shape === opt.id && !value.useCustomImage
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Border Style</label>
              <div className="grid grid-cols-4 border border-slate-200 rounded overflow-hidden bg-white text-[10px]">
                {BORDER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patch({ borderStyle: opt.id })}
                    className={`h-7 font-medium cursor-pointer transition-colors ${
                      value.borderStyle === opt.id
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Ink Color</label>
              <div className="flex items-center gap-1.5">
                {INK_COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw.value}
                    type="button"
                    title={sw.label}
                    aria-label={sw.label}
                    onClick={() => patch({ inkColor: sw.value })}
                    className={`w-6 h-6 rounded border cursor-pointer transition-transform ${
                      value.inkColor.toLowerCase() === sw.value
                        ? 'ring-2 ring-offset-1 ring-blue-600 scale-105'
                        : 'border-slate-300'
                    }`}
                    style={{ backgroundColor: sw.value }}
                  />
                ))}
                <label className="inline-flex items-center gap-1 ml-1 text-[10px] text-slate-600 cursor-pointer">
                  <input
                    type="color"
                    value={value.inkColor}
                    onChange={(e) => patch({ inkColor: e.target.value })}
                    className="w-6 h-6 p-0 border border-slate-200 rounded cursor-pointer bg-white"
                  />
                  <span className="font-mono uppercase">{value.inkColor}</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Typeface</label>
              <div className="grid grid-cols-3 border border-slate-200 rounded overflow-hidden bg-white text-[11px]">
                {FONT_OPTIONS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => patch({ fontFamily: f.id })}
                    className={`h-7 font-medium cursor-pointer ${
                      value.fontFamily === f.id
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 pt-0.5">
            <div>
              <div className="flex justify-between text-[10px] text-slate-600 mb-0.5">
                <span>Ink Opacity</span>
                <span className="font-mono">{Math.round(value.inkOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.45"
                max="1"
                step="0.02"
                value={value.inkOpacity}
                onChange={(e) => patch({ inkOpacity: Number(e.target.value) })}
                className="w-full accent-blue-700"
              />
            </div>
            <div>
              <div className="flex justify-between text-[10px] text-slate-600 mb-0.5">
                <span>Tilt Angle</span>
                <span className="font-mono">{value.rotationDeg}°</span>
              </div>
              <input
                type="range"
                min="-15"
                max="15"
                step="1"
                value={value.rotationDeg}
                onChange={(e) => patch({ rotationDeg: Number(e.target.value) })}
                className="w-full accent-blue-700"
              />
            </div>
            <div>
              <div className="flex justify-between text-[10px] text-slate-600 mb-0.5">
                <span>Seal Size</span>
                <span className="font-mono">{Math.round(value.scale * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.7"
                max="1.3"
                step="0.05"
                value={value.scale}
                onChange={(e) => patch({ scale: Number(e.target.value) })}
                className="w-full accent-blue-700"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-[11px] text-slate-700">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={value.distressEffect}
                onChange={(e) => patch({ distressEffect: e.target.checked })}
              />
              <span>Authentic worn-ink texture (A4 / PDF)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={value.thermalMonochrome}
                onChange={(e) => patch({ thermalMonochrome: e.target.checked })}
              />
              <span>Force crisp black ink on 80mm thermal</span>
            </label>
          </div>
        </div>
      )}

      {/* TAB 2: TEXT & FIELDS */}
      {tab === 'fields' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-slate-600 mb-0.5">
                Header Name Override (blank = Store Name)
              </label>
              <input
                type="text"
                value={value.headerText}
                onChange={(e) => patch({ headerText: e.target.value })}
                placeholder="Uses Business Store Name"
                className="w-full h-7 px-2 bg-white border border-slate-200 rounded"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-600 mb-0.5">
                Center Stamp Text (blank = Stamp Label)
              </label>
              <input
                type="text"
                value={value.centerText}
                onChange={(e) => patch({ centerText: e.target.value })}
                placeholder={stampLabelFallback || 'OFFICIAL STAMP'}
                className="w-full h-7 px-2 bg-white border border-slate-200 rounded"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-600 mb-0.5">
                Department / Sub-header (Rect/Rounded/Badge)
              </label>
              <input
                type="text"
                value={value.subHeaderText}
                onChange={(e) => patch({ subHeaderText: e.target.value })}
                placeholder="e.g. ACCOUNTS DEPT or DISPATCH"
                className="w-full h-7 px-2 bg-white border border-slate-200 rounded"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-600 mb-0.5">
                Custom Footer / Bottom Curve Text
              </label>
              <input
                type="text"
                value={value.customFooter}
                onChange={(e) => patch({ customFooter: e.target.value })}
                placeholder="e.g. THANK YOU or E. & O.E."
                className="w-full h-7 px-2 bg-white border border-slate-200 rounded"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-600 mb-0.5">Date Stamp Mode</label>
              <select
                value={value.dateMode}
                onChange={(e) => patch({ dateMode: e.target.value as DigitalSealDateMode })}
                className="w-full h-7 px-2 bg-white border border-slate-200 rounded"
              >
                {DATE_MODE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-slate-600 mb-0.5">Tax ID Prefix</label>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={value.taxIdLabel}
                  onChange={(e) => patch({ taxIdLabel: e.target.value })}
                  placeholder="PIN:"
                  className="w-20 h-7 px-2 bg-white border border-slate-200 rounded font-mono"
                />
                <div className="flex flex-wrap gap-1">
                  {TAX_LABEL_SUGGESTIONS.slice(0, 4).map((lbl) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => patch({ taxIdLabel: lbl })}
                      className="h-6 px-1.5 bg-white border border-slate-200 hover:bg-slate-50 rounded font-mono text-[9px] text-slate-600 cursor-pointer"
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-1 border-t border-blue-100">
            <div className="text-[10px] font-medium text-slate-500 mb-1.5">
              Fields Printed Inside Seal
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1.5 text-[11px] text-slate-700">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.showBranch}
                  onChange={(e) => patch({ showBranch: e.target.checked })}
                />
                <span>Branch / City</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.showStreetAddress}
                  onChange={(e) => patch({ showStreetAddress: e.target.checked })}
                />
                <span>Street Address</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.showPhone}
                  onChange={(e) => patch({ showPhone: e.target.checked })}
                />
                <span>Phone Number</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.showEmail}
                  onChange={(e) => patch({ showEmail: e.target.checked })}
                />
                <span>Store Email</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.showTaxId}
                  onChange={(e) => patch({ showTaxId: e.target.checked })}
                />
                <span>Tax ID / PIN</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.showRegNo}
                  onChange={(e) => patch({ showRegNo: e.target.checked })}
                />
                <span>Company Reg No</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.showVatNo}
                  onChange={(e) => patch({ showVatNo: e.target.checked })}
                />
                <span>VAT Number</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.showDate}
                  onChange={(e) => patch({ showDate: e.target.checked })}
                />
                <span>Date Line</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.showDocRef}
                  onChange={(e) => patch({ showDocRef: e.target.checked })}
                />
                <span>Document Ref #</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.showSignatureLine}
                  onChange={(e) => patch({ showSignatureLine: e.target.checked })}
                />
                <span>Sign Line Inside</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.showStars}
                  onChange={(e) => patch({ showStars: e.target.checked })}
                />
                <span>Stars (Circle/Oval)</span>
              </label>
              <label
                className={`inline-flex items-center gap-1.5 ${
                  hasStoreLogo ? 'cursor-pointer' : 'opacity-50'
                }`}
                title={hasStoreLogo ? 'Display uploaded store logo inside seal' : 'Upload a store logo first in Store Logo & Display'}
              >
                <input
                  type="checkbox"
                  disabled={!hasStoreLogo}
                  checked={value.showLogo && hasStoreLogo}
                  onChange={(e) => patch({ showLogo: e.target.checked })}
                />
                <span>Store Logo Inside</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: UPLOAD REAL STAMP IMAGE */}
      {tab === 'image' && (
        <div className="space-y-2.5">
          <div className="text-[11px] text-slate-600">
            Already have a scanned rubber stamp or transparent PNG company seal? Upload it here.
            Rotation, opacity, size, and thermal black-ink settings still apply.
          </div>

          {uploadError && (
            <div className="px-2.5 py-1.5 bg-red-50 border border-red-200 rounded text-red-700 text-[11px]">
              {uploadError}
            </div>
          )}

          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="h-7 px-3 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded text-[11px] font-medium text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'Processing...' : value.customImageUrl ? 'Replace Stamp Image' : 'Upload Stamp PNG / WebP'}</span>
            </button>

            {value.customImageUrl && (
              <>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={value.useCustomImage}
                    onChange={(e) => patch({ useCustomImage: e.target.checked })}
                  />
                  <span>Use uploaded image</span>
                </label>
                <button
                  type="button"
                  onClick={() => patch({ customImageUrl: '', useCustomImage: false })}
                  className="h-7 px-2.5 text-red-700 hover:bg-red-50 border border-red-200 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Remove</span>
                </button>
              </>
            )}
          </div>

          {value.customImageUrl && (
            <div className="p-2.5 bg-white border border-slate-200 rounded flex items-center gap-3">
              <div className="w-20 h-16 border border-dashed border-slate-200 rounded flex items-center justify-center bg-[repeating-conic-gradient(#f8fafc_0%_25%,#ffffff_0%_50%)] bg-[length:10px_10px]">
                <img
                  src={value.customImageUrl}
                  alt="Uploaded stamp"
                  className="max-w-full max-h-full object-contain"
                />
              </div>
              <div className="text-[11px] text-slate-600">
                <div className="font-medium text-slate-800">
                  {value.useCustomImage ? 'Active on all digital-seal printouts' : 'Saved (currently showing vector seal)'}
                </div>
                <div className="text-[10px] text-slate-400">
                  Transparency is preserved automatically for PNG &amp; WebP uploads.
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
