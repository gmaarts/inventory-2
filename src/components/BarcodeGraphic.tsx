import { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import type { BarcodeFormat } from '../types';
import { normalizeBarcodeForRender } from '../lib/barcode';

interface BarcodeGraphicProps {
  value: string;
  format?: BarcodeFormat | string;
  height?: number;
  width?: number;
  fontSize?: number;
  displayValue?: boolean;
  qrSizePx?: number;
  fontFamily?: string;
  margin?: number;
  className?: string;
}

export function BarcodeGraphic({
  value,
  format = 'CODE128',
  height = 42,
  width = 1.6,
  fontSize = 11,
  displayValue = true,
  qrSizePx,
  fontFamily = 'monospace',
  margin = 4,
  className = '',
}: BarcodeGraphicProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [renderError, setRenderError] = useState(false);

  const normalizedFormat = (String(format || 'CODE128').toUpperCase() as BarcodeFormat);
  const trimmed = value.trim();
  const resolvedQrSize = qrSizePx ?? Math.max(56, Math.round(height * 1.65));

  useEffect(() => {
    if (!trimmed) {
      setQrDataUrl('');
      setRenderError(false);
      return;
    }

    if (normalizedFormat === 'QR') {
      let active = true;
      QRCode.toDataURL(trimmed, {
        width: Math.max(112, resolvedQrSize * 3),
        margin: 1,
        errorCorrectionLevel: 'M',
      })
        .then((url) => {
          if (active) {
            setQrDataUrl(url);
            setRenderError(false);
          }
        })
        .catch(() => {
          if (active) setRenderError(true);
        });
      return () => {
        active = false;
      };
    }

    setQrDataUrl('');
    const svg = svgRef.current;
    if (!svg) return;
    try {
      const { value: finalVal, jsBarcodeFormat } = normalizeBarcodeForRender(
        trimmed,
        normalizedFormat,
      );
      JsBarcode(svg, finalVal, {
        format: jsBarcodeFormat,
        height,
        width,
        fontSize,
        displayValue,
        margin,
        textMargin: 1,
        background: '#ffffff',
        lineColor: '#0f172a',
        font: fontFamily,
      });
      setRenderError(false);
    } catch {
      try {
        JsBarcode(svg, trimmed, {
          format: 'CODE128',
          height,
          width,
          fontSize,
          displayValue,
          margin,
          textMargin: 1,
          background: '#ffffff',
          lineColor: '#0f172a',
          font: fontFamily,
        });
        setRenderError(false);
      } catch {
        setRenderError(true);
      }
    }
  }, [trimmed, normalizedFormat, height, width, fontSize, displayValue, resolvedQrSize, fontFamily, margin]);

  if (!trimmed) return null;

  if (renderError) {
    return (
      <div className={`text-[10px] font-mono text-red-600 px-2 py-1 border border-red-200 rounded bg-red-50 ${className}`}>
        Invalid barcode value
      </div>
    );
  }

  if (normalizedFormat === 'QR') {
    return qrDataUrl ? (
      <div className={`inline-flex flex-col items-center ${className}`}>
        <img
          src={qrDataUrl}
          alt={`QR ${trimmed}`}
          style={{ width: resolvedQrSize, height: resolvedQrSize }}
          className="object-contain bg-white"
        />
        {displayValue && (
          <span
            style={{ fontSize: `${Math.max(6, Math.min(14, fontSize))}px`, fontFamily }}
            className="mt-0.5 text-slate-700 leading-none truncate max-w-[140px]"
          >
            {trimmed}
          </span>
        )}
      </div>
    ) : null;
  }

  return (
    <svg
      ref={svgRef}
      aria-label={`Barcode ${trimmed}`}
      className={`max-w-full h-auto block ${className}`}
    />
  );
}
